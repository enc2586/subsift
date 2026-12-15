<script lang="ts">
  /*
   * Bulk unsubscribe through the YouTube API, the first way out on the result screen.
   *
   * Inline: the channels picked for unsubscribing (grid or list, tap to keep instead), an account
   * hint and the start button. The run itself happens in a modal: Google sign-in → the account
   * check (is this the Takeout's account?) → confirm → progress → an ending. When channels are
   * left (quota, errors, expired sign-in) the ending apologises and hands them to the manual
   * steps (`onmanual`). subscriptions.delete is called only after 확인 in that modal.
   */
  /* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw) */
  import { onDestroy, onMount, tick } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { Alert, AlertDescription, AlertTitle } from '$ui/primitives/alert'
  import { Button } from '$ui/primitives/button'
  import Icon from './Icon.svelte'
  import Segmented from './plan/Segmented.svelte'
  import Avatar from './unsub/Avatar.svelte'
  import Picks from './unsub/Picks.svelte'
  import RunRail from './unsub/RunRail.svelte'
  import UnsubArt from './unsub/UnsubArt.svelte'
  import { AuthError, loadGis, requestAccessToken, revoke } from '../lib/auth'
  import type { AccessToken } from '../lib/auth'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { getSettings } from '../lib/db'
  import type { UnsubQueueItem } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { normalizeUrl } from '../lib/export'
  import { count } from '../lib/format'
  import { errorText, t } from '../lib/i18n.svelte'
  import { checkAccount, endingOf } from '../lib/unsub-flow'
  import type { AccountCheck, EndingView } from '../lib/unsub-flow'
  import {
    getQueue,
    orderedIds,
    prepareQueue,
    quotaDay,
    resetFailed,
    runQueue,
  } from '../lib/unsub-queue'
  import type { RunResult } from '../lib/unsub-queue'
  import {
    DAILY_QUOTA,
    DELETE_COST,
    estimateQuota,
    getMyChannel,
    listMySubscriptions,
    YouTubeApiError,
  } from '../lib/youtube-oauth'
  import type { MyChannel } from '../lib/youtube-oauth'

  let {
    deck,
    onmanual,
    handedOver = false,
  }: {
    deck: DeckState
    /** Hands the rest to the manual steps (quota gone, or channels the API could not do). */
    onmanual?: () => void
    /** The manual steps are showing: hide the review, keep retry and the done list. */
    handedOver?: boolean
  } = $props()

  const PREVIEW = 8
  /** localStorage: when a run last hit quotaExceeded (Unix ms). Holds for that quota day only. */
  const QUOTA_KEY = 'subsift-quota-out'
  const VIEW_KEY = 'subsift-picks-view'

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

  function readView(): 'grid' | 'list' {
    try {
      return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'
    } catch {
      return 'grid'
    }
  }

  function setView(v: 'grid' | 'list') {
    view = v
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Not remembered; fine.
    }
  }

  type Phase = 'idle' | 'auth' | 'listing' | 'confirm' | 'running' | 'end' | 'error'

  let clientId = $state('')
  let loaded = $state(false)
  let phase = $state<Phase>('idle')
  let rows = $state.raw(new Map<string, UnsubQueueItem>())
  let message = $state('')
  let working = $state<string | null>(null)
  /** The run being confirmed / executed. */
  let plan = $state.raw<{ ids: string[]; retry: boolean; subsCount: number } | null>(null)
  let progress = $state({ index: 0, total: 0 })
  let cancelling = $state(false)
  let quotaOut = $state(readQuotaOut())
  let view = $state<'grid' | 'list'>(readView())
  let me = $state.raw<MyChannel | null>(null)
  let check = $state.raw<AccountCheck | null>(null)
  let ending = $state.raw<EndingView | null>(null)
  let failure = $state('')
  /** What "다시 시도" on the error page repeats. */
  let lastRetry = false

  /** Flipped to 유지 here: they stay in the review so they can be flipped back. */
  const flipped = new SvelteSet<string>()

  let dialog: HTMLDialogElement | undefined = $state()
  let controller: AbortController | null = null
  /** In memory only; revoked after every run. */
  let token: AccessToken | null = null
  let subs: Map<string, string> | null = null

  const byId = $derived(new Map(deck.channels.map((c) => [c.channelId, c])))
  /** Channels opened by hand from the manual list stay in: a run checks them for free. */
  const unsubIds = $derived(deck.unsubscribed.map((c) => c.channelId))
  const unsubSet = $derived(new Set(unsubIds))
  /** Unsub decisions not yet done or failed: what the main button runs. */
  const targets = $derived(
    unsubIds.filter((id) => {
      const s = rows.get(id)?.status
      return s !== 'done' && s !== 'failed'
    }),
  )
  const failedIds = $derived(
    orderedIds(rows.values(), unsubIds, 'failed').filter((id) => unsubSet.has(id)),
  )
  const doneRows = $derived([...rows.values()].filter((r) => r.status === 'done'))
  const failedRows = $derived(failedIds.map((id) => rows.get(id)).filter((r) => r !== undefined))
  const resuming = $derived(orderedIds(rows.values(), unsubIds).some((id) => unsubSet.has(id)))
  const busy = $derived(phase !== 'idle')

  /** The review: open unsub decisions, plus the ones flipped to 유지 here (in deck order). */
  const picks = $derived(
    deck.channels.filter((c) => {
      const id = c.channelId
      if (deck.isUnsubscribed(id)) return false
      if (rows.get(id)?.status === 'failed') return false
      return unsubSet.has(id) || flipped.has(id)
    }),
  )

  const openCount = $derived(picks.filter((c) => unsubSet.has(c.channelId)).length)

  const titleOf = (id: string) => byId.get(id)?.title ?? id
  const thumbOf = (id: string) => channelInfo.get(id)?.thumbnailUrl
  const channelUrl = (id: string) => {
    const u = byId.get(id)?.url
    const n = u ? normalizeUrl(u) : ''
    return /^https:\/\//i.test(n) ? n : `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  }
  const statusOf = (id: string) =>
    working === id ? ('working' as const) : (rows.get(id)?.status ?? 'pending')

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
    void dropToken()
  })

  // The modal is open for every phase but idle.
  $effect(() => {
    if (!dialog) return
    if (phase === 'idle') {
      if (dialog.open) dialog.close()
    } else if (!dialog.open) {
      dialog.showModal()
    }
  })

  async function dropToken() {
    const tok = token
    token = null
    subs = null
    if (tok) await revoke(tok.token)
  }

  /** Starts loading GIS a little before the click lands, to stay inside the user gesture. */
  function preload() {
    if (clientId) void loadGis().catch(() => undefined)
  }

  function toggle(id: string) {
    if (busy) return
    if (unsubSet.has(id)) {
      flipped.add(id)
      void deck.setDecision(id, 'keep')
    } else {
      void deck.setDecision(id, 'unsub')
    }
  }

  function closeFlow() {
    phase = 'idle'
    plan = null
    check = null
    ending = null
    failure = ''
    void dropToken()
  }

  function handOver() {
    closeFlow()
    onmanual?.()
  }

  /** Errors before anything was unsubscribed. */
  function fail(err: unknown) {
    void dropToken()
    if (err instanceof AuthError) {
      // The user closed or refused the Google window, or can fix it themselves: say so inline.
      if (err.reason !== 'load_failed' && err.reason !== 'failed') {
        phase = 'idle'
        message = errorText(err)
        return
      }
    }
    if (err instanceof YouTubeApiError && err.reason === 'quotaExceeded') {
      setQuotaOut(true)
      const n = plan?.ids.length ?? targets.length
      ending = { ending: 'sorry', done: 0, left: n, reason: 'quota' }
      phase = 'end'
      return
    }
    failure =
      err instanceof YouTubeApiError
        ? err.reason === 'authError'
          ? t('unsubPanel.expired')
          : err.status === 403
            ? t('unsubPanel.forbidden')
            : t('unsubPanel.listFailed', { error: err.message })
        : errorText(err)
    phase = 'error'
  }

  /**
   * Click handler: sign in (always with Google's account chooser) → list subscriptions → confirm.
   * No await before requestAccessToken other than GIS loading: the popup needs the click.
   */
  async function start(retry: boolean) {
    if (phase !== 'idle' && phase !== 'confirm' && phase !== 'end' && phase !== 'error') return
    message = ''
    ending = null
    failure = ''
    check = null
    me = null
    lastRetry = retry
    if (!clientId) {
      message = t('auth.noClientId')
      return
    }
    void dropToken()
    try {
      phase = 'auth'
      token = await requestAccessToken(clientId, { prompt: 'select_account' })
      phase = 'listing'
      const ids = retry ? [...failedIds] : [...targets]
      const [list, mine] = await Promise.all([
        listMySubscriptions(token.token),
        getMyChannel(token.token).catch(() => null),
      ])
      if (ids.length === 0) {
        closeFlow()
        message = t('unsubPanel.nothing')
        return
      }
      subs = list
      me = mine
      check = checkAccount(
        deck.channels.map((c) => c.channelId),
        list,
        ids,
      )
      plan = { ids, retry, subsCount: list.size }
      phase = 'confirm'
    } catch (err) {
      fail(err)
    }
  }

  async function confirmRun() {
    if (phase !== 'confirm' || !plan || !subs || check?.verdict !== 'match') return
    await run(plan.ids, plan.retry, subs)
  }

  async function run(ids: string[], retry: boolean, subsMap: Map<string, string>) {
    const tok = token
    if (!tok) return
    phase = 'running'
    working = null
    await prepareQueue(unsubIds)
    if (retry) await resetFailed(ids)
    await refresh()
    progress = { index: 0, total: ids.length }
    controller = new AbortController()
    cancelling = false
    let result: RunResult | null = null
    try {
      result = await runQueue({
        token: tok.token,
        subsMap,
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
      failure = t('unsubPanel.crashed', { error: errorText(err) })
    } finally {
      controller = null
      working = null
      await dropToken()
      await refresh()
    }
    if (!result) {
      phase = 'error'
      return
    }
    if (result.outcome === 'quota') setQuotaOut(true)
    else if (result.outcome === 'completed') setQuotaOut(false)
    ending = endingOf(result)
    phase = 'end'
  }

  function cancelRun() {
    cancelling = true
    controller?.abort()
  }

  /** Esc: closes the modal except mid-run (stop is a deliberate button there). */
  function oncancel(e: Event) {
    e.preventDefault()
    if (phase === 'running' || phase === 'auth' || phase === 'listing') return
    closeFlow()
  }

  const previewIds = $derived(plan ? plan.ids.slice(0, PREVIEW) : [])
  const quota = $derived(plan ? estimateQuota(plan.subsCount, plan.ids.length) : 0)
  /** ≈190: 10,000 / 50, minus headroom for the list calls. */
  const perDay = Math.floor(DAILY_QUOTA / DELETE_COST) - 10
  const pct = $derived(progress.total ? Math.round((progress.index / progress.total) * 100) : 0)
  /** The rail's middle: the channel being worked on, or the last one finished. */
  const railAt = $derived(
    plan
      ? Math.min(
          plan.ids.length - 1,
          working ? plan.ids.indexOf(working) : Math.max(0, progress.index - 1),
        )
      : 0,
  )
  const reasonKey = {
    quota: 'flow.reasonQuota',
    auth: 'flow.reasonAuth',
    errors: 'flow.reasonErrors',
  } as const

  let focusTarget: HTMLElement | null = $state(null)
  $effect(() => {
    // Each step moves focus to its main button so keyboard and screen-reader users follow along.
    void phase
    void tick().then(() => focusTarget?.focus())
  })
</script>

<section class="section unsub-panel" aria-labelledby="unsub-panel-title">
  {#if !handedOver}
    {#if picks.length > 0}
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="unsub-panel-title" class="section-title">
          {t('picks.title', { n: openCount })}
        </h2>
        <Segmented
          small
          label={t('picks.view')}
          value={view}
          onchange={setView}
          options={[
            { value: 'grid', label: t('picks.grid') },
            { value: 'list', label: t('picks.list') },
          ]}
        />
      </div>
      <p class="muted small pad">{t('picks.hint')}</p>
      <Picks
        channels={picks}
        isUnsub={(id) => unsubSet.has(id)}
        ontoggle={toggle}
        {view}
        disabled={busy}
      />
    {:else if failedRows.length === 0 && doneRows.length === 0}
      <h2 id="unsub-panel-title" class="section-title">{t('picks.title', { n: 0 })}</h2>
      <p class="muted pad">{t('result.empty')}</p>
    {/if}

    {#if quotaOut && targets.length + failedRows.length > 0}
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
    {:else if targets.length > 0}
      <p class="hint small">
        <Icon name="info" size={16} />
        <span>{t('picks.accountHint')}</span>
      </p>
      <Button
        block
        size="lg"
        onpointerdown={preload}
        onclick={() => void start(false)}
        disabled={!loaded || !clientId || busy}
      >
        {resuming
          ? t('unsubPanel.resume', { n: targets.length })
          : t('picks.start', { n: targets.length })}
      </Button>
    {/if}
    {#if message}
      <p class="err small pad" role="status">{message}</p>
    {/if}
  {/if}

  {#if failedRows.length > 0}
    <div class="flex flex-col gap-2">
      <h3 class="section-title">{t('unsubPanel.failedTitle', { n: count(failedRows.length) })}</h3>
      <ul class="list">
        {#each failedRows as r (r.channelId)}
          <li>
            <Avatar id={r.channelId} title={titleOf(r.channelId)} src={thumbOf(r.channelId)} />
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
          disabled={busy || !clientId || quotaOut}
        >
          {t('unsubPanel.retry', { n: failedRows.length })}
        </Button>
        {#if onmanual && !handedOver}
          <Button variant="ghost" onclick={onmanual} disabled={busy}>
            {t('unsubPanel.manual')}
          </Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if doneRows.length > 0}
    <details class="done-group">
      <summary>
        {t('unsubPanel.doneTitle', { n: count(doneRows.length) })}
        <Icon name="chevron-down" class="chevron done-chevron" />
      </summary>
      <ul class="list">
        {#each doneRows as r (r.channelId)}
          <li>
            <Avatar id={r.channelId} title={titleOf(r.channelId)} src={thumbOf(r.channelId)} />
            <span class="name done-name">
              {titleOf(r.channelId)}
              {#if r.error}<span class="muted small block">{r.error}</span>{/if}
            </span>
            <Button
              variant="secondary"
              class="shrink-0 px-3 text-md"
              href={channelUrl(r.channelId)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t('result.openToResubscribeLabel', { name: titleOf(r.channelId) })}
            >
              {t('result.openToResubscribe')}
              <Icon name="external" size={16} />
            </Button>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<dialog
  bind:this={dialog}
  class="flow modal-dialog modal-surface"
  aria-label={t('flow.label')}
  {oncancel}
>
  <div class="flow-inner" data-phase={phase}>
    {#if phase === 'auth' || phase === 'listing'}
      <div class="flow-center" role="status" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <h2>{phase === 'auth' ? t('flow.authTitle') : t('unsubPanel.listing')}</h2>
        {#if phase === 'auth'}<p class="muted">{t('flow.authBody')}</p>{/if}
      </div>
      <div class="modal-actions">
        <Button variant="outline" onclick={closeFlow}>{t('flow.back')}</Button>
      </div>
    {:else if phase === 'confirm' && plan && check}
      <h2>{t('unsubPanel.confirmTitle', { n: plan.ids.length })}</h2>
      <div class="account">
        <Avatar
          id={me?.id ?? 'me'}
          title={me?.title || '?'}
          src={me?.thumbnailUrl}
          size="2.75rem"
        />
        <div class="min-w-0">
          <p class="muted small">{t('flow.signedInAs')}</p>
          <p class="name strong">{me?.title || t('flow.noChannel')}</p>
        </div>
      </div>
      {#if check.verdict === 'match'}
        <p class="ok small">
          <Icon name="check" size={16} />
          <span>{t('flow.match', { overlap: check.overlap, takeout: check.takeout })}</span>
        </p>
      {:else}
        <Alert variant="destructive">
          <Icon name="alert" size={16} />
          <div class="flex flex-col gap-1">
            <AlertTitle>
              {check.verdict === 'empty' ? t('flow.emptyTitle') : t('flow.mismatchTitle')}
            </AlertTitle>
            <AlertDescription>
              {check.verdict === 'empty'
                ? t('flow.emptyBody')
                : t('flow.mismatchBody', { overlap: check.overlap, takeout: check.takeout })}
            </AlertDescription>
          </div>
        </Alert>
      {/if}
      <div class="preview">
        {#each previewIds as id (id)}
          <Avatar {id} title={titleOf(id)} src={thumbOf(id)} size="2rem" />
        {/each}
        {#if plan.ids.length > PREVIEW}
          <span class="muted small">{t('unsubPanel.more', { n: plan.ids.length - PREVIEW })}</span>
        {/if}
      </div>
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
      <div class="modal-actions split">
        <Button
          variant="ghost"
          onpointerdown={preload}
          onclick={() => void start(plan?.retry ?? false)}
        >
          {t('flow.switchAccount')}
        </Button>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" onclick={closeFlow}>{t('flow.back')}</Button>
          {#if check.verdict === 'match'}
            <Button variant="destructive" bind:ref={focusTarget} onclick={() => void confirmRun()}>
              {t('flow.confirm', { n: plan.ids.length })}
            </Button>
          {/if}
        </div>
      </div>
    {:else if phase === 'running'}
      <h2>{t('flow.runningTitle')}</h2>
      {#if plan}
        <RunRail ids={plan.ids} at={railAt} {statusOf} {titleOf} {thumbOf} />
      {/if}
      <div class="flow-center" role="status" aria-live="polite">
        <p
          class="count tnum"
          aria-label={t('unsubPanel.running', { done: progress.index, total: progress.total })}
        >
          {progress.index}<span class="muted">&nbsp;/ {progress.total}</span>
        </p>
        <p class="muted current">{working ? titleOf(working) : ''}</p>
      </div>
      <div
        class="bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.total || 1}
        aria-valuenow={progress.index}
        aria-label={t('unsubPanel.progress', { pct })}
      >
        <span class="bar-fill" style:width="{pct}%"></span>
      </div>
      <p class="muted small">{cancelling ? t('unsubPanel.stopping') : t('flow.keepOpen')}</p>
      <div class="modal-actions">
        <Button variant="danger" onclick={cancelRun} disabled={cancelling}>
          {t('unsubPanel.stop')}
        </Button>
      </div>
    {:else if phase === 'end' && ending}
      <div class="flow-center">
        {#if ending.ending === 'success'}
          <UnsubArt pose="success" />
          <h2>{t('flow.successTitle')}</h2>
          <p class="muted">{t('flow.successBody', { n: ending.done })}</p>
        {:else if ending.ending === 'sorry'}
          <UnsubArt pose="sorry" />
          <h2>{t('flow.sorryTitle', { n: ending.left })}</h2>
          <p class="muted">
            {#if ending.done > 0}{t('flow.sorryDone', { n: ending.done })}{/if}
            {ending.reason ? t(reasonKey[ending.reason]) : ''}
          </p>
        {:else}
          <h2>{t('flow.stoppedTitle')}</h2>
          <p class="muted">{t('flow.stoppedBody', { done: ending.done, left: ending.left })}</p>
        {/if}
      </div>
      <div class="modal-actions">
        {#if ending.ending === 'sorry'}
          <Button variant="ghost" onclick={closeFlow}>{t('common.close')}</Button>
          {#if ending.reason !== 'quota'}
            <Button
              variant="outline"
              onpointerdown={preload}
              onclick={() => void start(ending?.reason === 'errors')}
            >
              {t('common.retry')}
            </Button>
          {/if}
          <Button bind:ref={focusTarget} onclick={handOver}>
            {t('flow.continueManual', { n: ending.left })}
          </Button>
        {:else}
          <Button bind:ref={focusTarget} onclick={closeFlow}>{t('common.ok')}</Button>
        {/if}
      </div>
    {:else if phase === 'error'}
      <div class="flow-center">
        <UnsubArt pose="error" />
        <h2>{t('flow.errorTitle')}</h2>
        <p class="muted">{failure}</p>
        <p class="muted small">{t('flow.errorHint')}</p>
      </div>
      <div class="modal-actions">
        <Button variant="ghost" onclick={closeFlow}>{t('common.close')}</Button>
        {#if onmanual}
          <Button variant="outline" onclick={handOver}>{t('unsubPanel.manual')}</Button>
        {/if}
        <Button
          bind:ref={focusTarget}
          onpointerdown={preload}
          onclick={() => void start(lastRetry)}
        >
          {t('common.retry')}
        </Button>
      </div>
    {/if}
  </div>
</dialog>

<style>
  .unsub-panel {
    gap: var(--space-3);
  }
  .unsub-panel p,
  .flow p {
    margin: 0;
  }
  .small {
    font-size: var(--text-sm);
  }
  .pad {
    padding: 0 var(--space-1);
  }
  .hint,
  .ok {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    color: var(--muted);
    line-height: var(--leading-normal);
    padding: 0 var(--space-1);
  }
  .hint :global(svg),
  .ok :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }
  .ok {
    color: var(--keep);
    padding: 0;
  }
  .err {
    color: var(--unsub);
  }
  .name {
    overflow-wrap: anywhere;
    flex: 1 1 10rem;
    min-width: 0;
  }
  /* Keep '다시 구독' on the name's row on phones; long names wrap instead. */
  .done-name {
    flex-basis: 0;
  }
  .strong {
    font-weight: 600;
  }
  .block {
    display: block;
  }
  .done-group summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
    padding: 0 var(--space-1);
  }
  .done-group[open] summary {
    margin-bottom: var(--space-2);
  }
  .done-group :global(.done-chevron) {
    transition: transform var(--dur) var(--ease-out);
  }
  .done-group[open] :global(.done-chevron) {
    transform: rotate(180deg);
  }
  .done-group summary::-webkit-details-marker {
    display: none;
  }
  .done-group summary {
    list-style: none;
    gap: var(--space-2);
  }
  .list > li {
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
  }

  .flow {
    width: min(30rem, calc(100vw - 2rem));
  }
  .flow-inner {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-6);
  }
  .flow h2 {
    font-size: var(--text-xl);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }
  .flow-center {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    text-align: center;
  }
  .flow .modal-actions {
    margin-top: var(--space-2);
  }
  .modal-actions.split {
    justify-content: space-between;
  }
  .account {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .preview {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }
  .count {
    font-size: var(--text-4xl);
    font-weight: 700;
    line-height: var(--leading-none);
    letter-spacing: var(--tracking-tight);
  }
  .current {
    min-height: 1.5em;
    overflow-wrap: anywhere;
  }
  .bar {
    height: 0.375rem;
    border-radius: var(--radius-full);
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar-fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-full);
    background: var(--fg);
    transition: width 480ms var(--ease-out);
  }
  .spinner {
    width: 2rem;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 3px solid var(--border);
    border-top-color: var(--fg);
    animation: spin 900ms linear infinite;
    margin-bottom: var(--space-2);
  }
  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation-duration: 3s;
    }
  }
</style>
