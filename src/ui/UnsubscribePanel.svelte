<script lang="ts">
  /* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw) */
  import { onDestroy, onMount, tick } from 'svelte'
  import { Alert, AlertDescription, AlertTitle } from '$ui/primitives/alert'
  import { Button } from '$ui/primitives/button'
  import Icon from './Icon.svelte'
  import { AuthError, loadGis, requestAccessToken, revoke } from '../lib/auth'
  import type { AccessToken } from '../lib/auth'
  import { getSettings } from '../lib/db'
  import type { UnsubQueueItem } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { normalizeUrl } from '../lib/export'
  import { count } from '../lib/format'
  import { errorText, t } from '../lib/i18n.svelte'
  import {
    getQueue,
    orderedIds,
    prepareQueue,
    quotaDay,
    quotaStopMessage,
    resetFailed,
    runQueue,
  } from '../lib/unsub-queue'
  import type { RunResult } from '../lib/unsub-queue'
  import {
    DAILY_QUOTA,
    DELETE_COST,
    estimateQuota,
    listMySubscriptions,
    YouTubeApiError,
  } from '../lib/youtube-oauth'

  let {
    deck,
    onstatus,
    manualDone = new Set<string>(),
    onmanual,
  }: {
    deck: DeckState
    onstatus?: (msg: string) => void
    /** Channels the user unsubscribed by hand on YouTube: left out of every run. */
    manualDone?: ReadonlySet<string>
    /** Shows the manual steps: the way out once the quota is gone or the API could not do some. */
    onmanual?: () => void
  } = $props()

  const PREVIEW = 10
  /** localStorage: when a run last hit quotaExceeded (Unix ms). Holds for that quota day only. */
  const QUOTA_KEY = 'subsift-quota-out'

  function readQuotaOut(): boolean {
    try {
      const at = Number(localStorage.getItem(QUOTA_KEY))
      return at > 0 && quotaDay(at) === quotaDay(Date.now())
    } catch {
      return false
    }
  }

  function setQuotaOut(on: boolean) {
    quotaOut = on
    try {
      if (on) localStorage.setItem(QUOTA_KEY, String(Date.now()))
      else localStorage.removeItem(QUOTA_KEY)
    } catch {
      // Private mode: the notice just won't survive a reload.
    }
  }

  type Phase = 'idle' | 'auth' | 'listing' | 'confirm' | 'running'

  let clientId = $state('')
  let loaded = $state(false)
  let phase = $state<Phase>('idle')
  let rows = $state.raw(new Map<string, UnsubQueueItem>())
  let message = $state('')
  let messageKind = $state<'info' | 'error'>('info')
  let working = $state<string | null>(null)
  let lastRun = $state.raw<RunResult | null>(null)
  /** The run being confirmed / executed. */
  let plan = $state.raw<{ ids: string[]; retry: boolean; subsCount: number } | null>(null)
  let progress = $state({ index: 0, total: 0 })
  let cancelling = $state(false)
  let quotaOut = $state(readQuotaOut())

  let dialog: HTMLDialogElement | undefined = $state()
  let confirmBtn: HTMLElement | null = $state(null)
  let answer: ((ok: boolean) => void) | null = null
  let controller: AbortController | null = null
  /** In memory only; revoked after every run. */
  let token: AccessToken | null = null

  const byId = $derived(new Map(deck.channels.map((c) => [c.channelId, c])))
  const unsubIds = $derived(
    deck.unsubscribed.map((c) => c.channelId).filter((id) => !manualDone.has(id)),
  )
  const unsubSet = $derived(new Set(unsubIds))
  /** Unsub decisions not yet done or failed: what the main button would run. */
  const targets = $derived(
    unsubIds.filter((id) => {
      const s = rows.get(id)?.status
      return s !== 'done' && s !== 'failed'
    }),
  )
  const failedIds = $derived(
    orderedIds(rows.values(), unsubIds, 'failed').filter((id) => unsubSet.has(id)),
  )
  const pendingIds = $derived(orderedIds(rows.values(), unsubIds).filter((id) => unsubSet.has(id)))
  const doneRows = $derived([...rows.values()].filter((r) => r.status === 'done'))
  const failedRows = $derived(failedIds.map((id) => rows.get(id)).filter((r) => r !== undefined))
  const resuming = $derived(pendingIds.length > 0)
  const busy = $derived(phase !== 'idle')
  const mainLabel = $derived(
    resuming ? t('unsubPanel.resume', { n: targets.length }) : t('unsubPanel.start'),
  )

  const titleOf = (id: string) => byId.get(id)?.title ?? id
  const channelUrl = (id: string) => {
    const u = byId.get(id)?.url
    const n = u ? normalizeUrl(u) : ''
    return /^https:\/\//i.test(n) ? n : `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  }

  async function refresh() {
    rows = new Map((await getQueue()).map((r) => [r.channelId, r]))
  }

  onMount(() => {
    void (async () => {
      const [s] = await Promise.all([getSettings(), refresh()])
      clientId = s.oauthClientId.trim()
      loaded = true
    })()
  })

  onDestroy(() => {
    controller?.abort()
    answer?.(false)
    void dropToken()
  })

  function say(msg: string, kind: 'info' | 'error' = 'info') {
    message = msg
    messageKind = kind
    if (msg) onstatus?.(msg)
  }

  async function dropToken() {
    const tok = token
    token = null
    if (tok) await revoke(tok.token)
  }

  /** Starts loading GIS a little before the click lands, to stay inside the user gesture. */
  function preload() {
    if (clientId) void loadGis().catch(() => undefined)
  }

  function ask(): Promise<boolean> {
    return new Promise((resolve) => {
      answer = resolve
      dialog?.showModal()
      void tick().then(() => confirmBtn?.focus())
    })
  }

  function close(ok: boolean) {
    const a = answer
    answer = null
    if (dialog?.open) dialog.close()
    a?.(ok)
  }

  function describe(err: unknown): string {
    if (err instanceof AuthError) return errorText(err)
    if (err instanceof YouTubeApiError) {
      if (err.reason === 'quotaExceeded') {
        setQuotaOut(true)
        return quotaStopMessage(plan?.ids.length ?? targets.length)
      }
      if (err.reason === 'authError') return t('unsubPanel.expired')
      if (err.status === 403) return t('unsubPanel.forbidden')
      return t('unsubPanel.listFailed', { error: err.message })
    }
    return errorText(err)
  }

  /** Click handler: login → subscription list → confirm → run (only on 확인). */
  async function start(retry: boolean) {
    if (busy) return
    say('')
    lastRun = null
    // No await before requestAccessToken other than GIS loading: the popup needs the click's
    // user activation. (clientId was read on mount; Settings is a separate screen.)
    if (!clientId) {
      say(t('auth.noClientId'), 'error')
      return
    }
    try {
      phase = 'auth'
      if (!token || token.expiresAt < Date.now() + 120_000) {
        void dropToken()
        token = await requestAccessToken(clientId)
      }
      phase = 'listing'
      const subs = await listMySubscriptions(token.token)
      const ids = retry ? [...failedIds] : [...targets]
      if (ids.length === 0) {
        phase = 'idle'
        await dropToken()
        say(t('unsubPanel.nothing'))
        return
      }
      plan = { ids, retry, subsCount: subs.size }
      phase = 'confirm'
      const ok = await ask()
      if (!ok) {
        phase = 'idle'
        plan = null
        await dropToken()
        say(t('unsubPanel.cancelled'))
        return
      }
      await run(ids, retry, subs)
    } catch (err) {
      phase = 'idle'
      await dropToken()
      say(describe(err), 'error')
    }
  }

  async function run(ids: string[], retry: boolean, subs: Map<string, string>) {
    const tok = token
    if (!tok) return
    phase = 'running'
    await prepareQueue(unsubIds)
    if (retry) await resetFailed(ids)
    await refresh()
    progress = { index: 0, total: ids.length }
    controller = new AbortController()
    cancelling = false
    let result: RunResult
    try {
      result = await runQueue({
        token: tok.token,
        subsMap: subs,
        ids,
        signal: controller.signal,
        onProgress: (row, ph) => {
          if (ph === 'working') {
            working = row.channelId
            return
          }
          rows = new Map(rows).set(row.channelId, row)
          if (row.status === 'done') deck.markUnsubscribed(row.channelId)
          progress = { index: progress.index + 1, total: ids.length }
        },
      })
    } catch (err) {
      result = {
        outcome: 'aborted',
        done: 0,
        failed: 0,
        remaining: 0,
        message: t('unsubPanel.crashed', { error: errorText(err) }),
      }
    } finally {
      controller = null
      working = null
      await dropToken()
      await refresh()
      phase = 'idle'
      plan = null
    }
    lastRun = result
    if (result.outcome === 'quota') setQuotaOut(true)
    else if (result.outcome === 'completed') setQuotaOut(false)
    say(result.message, result.outcome === 'completed' && result.failed === 0 ? 'info' : 'error')
  }

  function cancelRun() {
    cancelling = true
    controller?.abort()
    say(t('unsubPanel.stopping'))
  }

  const previewIds = $derived(plan ? plan.ids.slice(0, PREVIEW) : [])
  const quota = $derived(plan ? estimateQuota(plan.subsCount, plan.ids.length) : 0)
  /** ≈190: 10,000 / 50, minus headroom for the list calls. */
  const perDay = Math.floor(DAILY_QUOTA / DELETE_COST) - 10
  const pct = $derived(progress.total ? Math.round((progress.index / progress.total) * 100) : 0)
</script>

<section class="section unsub-panel" aria-labelledby="unsub-panel-title">
  <h2 id="unsub-panel-title" class="section-title">{t('unsubPanel.title')}</h2>
  <p class="muted small">{t('unsubPanel.intro')}</p>

  <div class="flex flex-wrap gap-2">
    <Button
      onpointerdown={preload}
      onclick={() => void start(false)}
      disabled={!loaded || !clientId || busy || targets.length === 0}
      aria-busy={phase === 'auth' || phase === 'listing'}
    >
      {mainLabel}
    </Button>
    {#if phase === 'running'}
      <Button variant="danger" onclick={cancelRun} disabled={cancelling}>
        {t('unsubPanel.stop')}
      </Button>
    {/if}
  </div>
  {#if resuming && phase === 'idle'}
    <p class="muted small">{t('unsubPanel.pendingNote')}</p>
  {/if}

  <div class="status" role="status" aria-live="polite">
    {#if phase === 'auth'}
      <p>{t('unsubPanel.authorizing')}</p>
    {:else if phase === 'listing'}
      <p>{t('unsubPanel.listing')}</p>
    {:else if phase === 'running'}
      <p>
        {t('unsubPanel.running', { done: progress.index, total: progress.total })}
        {#if working}<span class="muted">— {titleOf(working)}</span>{/if}
      </p>
    {:else if message}
      <p class={messageKind === 'error' ? 'err' : ''}>{message}</p>
    {/if}
  </div>

  {#if phase === 'running' || lastRun}
    <progress
      max={progress.total || 1}
      value={progress.index}
      aria-label={t('unsubPanel.progress', { pct })}
    ></progress>
  {/if}

  {#if lastRun}
    <p class="summary">
      {t('unsubPanel.lastRun', {
        done: lastRun.done,
        failed: lastRun.failed,
        remaining: lastRun.remaining,
      })}
    </p>
  {/if}

  {#if quotaOut && phase === 'idle' && targets.length + failedRows.length > 0}
    <Alert role={undefined}>
      <Icon name="alert" size={16} />
      <div class="flex flex-col gap-2">
        <AlertTitle>{t('unsubPanel.quotaOutTitle')}</AlertTitle>
        <AlertDescription>
          {t('unsubPanel.quotaOutBody', { n: targets.length + failedRows.length })}
        </AlertDescription>
        {#if onmanual}
          <div class="flex flex-wrap gap-2">
            <Button variant="outline" onclick={onmanual}>{t('unsubPanel.manual')}</Button>
          </div>
        {/if}
      </div>
    </Alert>
  {/if}

  {#if failedRows.length > 0}
    <div class="flex flex-col gap-2">
      <h3 class="section-title">{t('unsubPanel.failedTitle', { n: count(failedRows.length) })}</h3>
      <ul class="list">
        {#each failedRows as r (r.channelId)}
          <li data-status="failed">
            <span class="name">{titleOf(r.channelId)}</span>
            <span class="small text-unsub">{r.error ?? t('unsubPanel.failed')}</span>
          </li>
        {/each}
      </ul>
      <div class="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onpointerdown={preload}
          onclick={() => void start(true)}
          disabled={busy || !clientId}
        >
          {t('unsubPanel.retry', { n: failedRows.length })}
        </Button>
        {#if onmanual}
          <Button variant="ghost" onclick={onmanual} disabled={busy}>
            {t('unsubPanel.manual')}
          </Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if pendingIds.length > 0}
    <details class="group flex flex-col gap-2">
      <summary>{t('unsubPanel.pendingTitle', { n: count(pendingIds.length) })}</summary>
      <ul class="list">
        {#each pendingIds as id (id)}
          <li data-status="pending" class:working={working === id}>
            <span class="name">{titleOf(id)}</span>
            <span class="muted small">
              {working === id ? t('unsubPanel.working') : t('unsubPanel.waiting')}
            </span>
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if doneRows.length > 0}
    <div class="flex flex-col gap-2">
      <h3 class="section-title">{t('unsubPanel.doneTitle', { n: count(doneRows.length) })}</h3>
      <ul class="list">
        {#each doneRows as r (r.channelId)}
          <li data-status="done">
            <span class="name">{titleOf(r.channelId)}</span>
            {#if r.error}<span class="muted small">{r.error}</span>{/if}
            <Button
              variant="secondary"
              class="ml-auto px-3 text-md"
              href={channelUrl(r.channelId)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('result.openToResubscribe')}
            </Button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}
</section>

<dialog
  bind:this={dialog}
  aria-labelledby="unsub-confirm-title"
  oncancel={(e) => {
    e.preventDefault()
    close(false)
  }}
>
  {#if plan}
    <h2 id="unsub-confirm-title">{t('unsubPanel.confirmTitle', { n: plan.ids.length })}</h2>
    <ul class="preview">
      {#each previewIds as id (id)}
        <li>{titleOf(id)}</li>
      {/each}
    </ul>
    {#if plan.ids.length > PREVIEW}
      <p class="muted">{t('unsubPanel.more', { n: plan.ids.length - PREVIEW })}</p>
    {/if}
    <p class="muted small">
      {t('unsubPanel.quota', {
        quota,
        list: Math.ceil(plan.subsCount / 50) || 1,
        deletes: plan.ids.length,
        cost: DELETE_COST,
        daily: DAILY_QUOTA,
        perDay,
      })}
    </p>
    <p class="small">{t('unsubPanel.irreversible')}</p>
    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="outline" onclick={() => close(false)}>{t('common.cancel')}</Button>
      <Button variant="destructive" bind:ref={confirmBtn} onclick={() => close(true)}>
        {t('common.ok')}
      </Button>
    </div>
  {/if}
</dialog>

<style>
  .unsub-panel {
    gap: var(--space-3);
  }
  .unsub-panel p,
  dialog p {
    margin: 0;
  }
  .small {
    font-size: var(--text-sm);
  }
  .status:empty {
    display: none;
  }
  progress {
    width: 100%;
    height: 0.5rem;
    accent-color: var(--primary);
  }
  .summary {
    font-weight: 600;
  }
  details.group summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
    padding: 0 var(--space-1);
  }
  .list > li {
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
  }
  .list > li.working {
    font-weight: 650;
  }
  .name {
    overflow-wrap: anywhere;
    flex: 1 1 10rem;
  }
  dialog {
    width: min(32rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    margin: auto;
    padding: var(--space-5);
    color: var(--fg);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    animation: surface-in var(--dur) var(--ease-out);
  }
  dialog::backdrop {
    background: var(--scrim);
  }
  dialog h2 {
    font-size: var(--text-lg);
  }
  .preview {
    margin: 0;
    list-style: disc;
    padding-left: var(--space-5);
    overflow-wrap: anywhere;
    overflow-y: auto;
  }
  @media (prefers-reduced-motion: reduce) {
    dialog[open] {
      animation: none;
    }
  }
</style>
