<script lang="ts">
  /* eslint-disable svelte/prefer-svelte-reactivity -- Maps are replaced wholesale ($state.raw) */
  import { onDestroy, onMount, tick } from 'svelte'
  import { AuthError, loadGis, requestAccessToken, revoke } from '../lib/auth'
  import type { AccessToken } from '../lib/auth'
  import { getSettings } from '../lib/db'
  import type { UnsubQueueItem } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { normalizeUrl } from '../lib/export'
  import { count } from '../lib/format'
  import {
    countQueue,
    getQueue,
    orderedIds,
    prepareQueue,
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

  let { deck, onstatus }: { deck: DeckState; onstatus?: (msg: string) => void } = $props()

  const GUIDE_URL = 'https://github.com/enc2586/subsift/blob/main/docs/OAUTH.md'
  const PREVIEW = 10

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

  let dialog: HTMLDialogElement | undefined = $state()
  let confirmBtn: HTMLButtonElement | undefined = $state()
  let answer: ((ok: boolean) => void) | null = null
  let controller: AbortController | null = null
  /** In memory only; revoked after every run. */
  let token: AccessToken | null = null

  const byId = $derived(new Map(deck.channels.map((c) => [c.channelId, c])))
  const unsubIds = $derived(deck.unsubscribed.map((c) => c.channelId))
  const counts = $derived(countQueue(rows.values()))
  /** Unsub decisions not yet done or failed: what the main button would run. */
  const targets = $derived(
    unsubIds.filter((id) => {
      const s = rows.get(id)?.status
      return s !== 'done' && s !== 'failed'
    }),
  )
  const failedIds = $derived(orderedIds(rows.values(), unsubIds, 'failed'))
  const doneRows = $derived([...rows.values()].filter((r) => r.status === 'done'))
  const failedRows = $derived(failedIds.map((id) => rows.get(id)).filter((r) => r !== undefined))
  const resuming = $derived(counts.pending > 0)
  const busy = $derived(phase !== 'idle')
  const mainLabel = $derived(
    resuming ? `남은 ${count(targets.length)}개 이어서 취소하기` : 'YouTube에서 취소하기',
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
    const t = token
    token = null
    if (t) await revoke(t.token)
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
    if (err instanceof AuthError) return err.message
    if (err instanceof YouTubeApiError) {
      if (err.reason === 'quotaExceeded')
        return quotaStopMessage(plan?.ids.length ?? targets.length)
      if (err.reason === 'authError') return '로그인이 만료되었습니다. 다시 눌러 로그인해 주세요.'
      if (err.status === 403)
        return 'YouTube 권한이 없습니다. OAuth 설정(범위·테스트 사용자)을 확인해 주세요.'
      return `구독 목록을 받지 못했습니다: ${err.message}`
    }
    return err instanceof Error ? err.message : String(err)
  }

  /** Click handler: login → subscription list → confirm → run (only on 확인). */
  async function start(retry: boolean) {
    if (busy) return
    say('')
    lastRun = null
    // No await before requestAccessToken other than GIS loading: the popup needs the click's
    // user activation. (clientId was read on mount; Settings is a separate screen.)
    if (!clientId) {
      say('설정에서 OAuth 클라이언트 ID를 먼저 입력해 주세요.', 'error')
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
        say('취소할 채널이 없습니다.')
        return
      }
      plan = { ids, retry, subsCount: subs.size }
      phase = 'confirm'
      const ok = await ask()
      if (!ok) {
        phase = 'idle'
        plan = null
        await dropToken()
        say('취소했습니다. 아무 채널도 구독 취소하지 않았습니다.')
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
    const t = token
    if (!t) return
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
        token: t.token,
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
        message: `오류로 중단했습니다: ${err instanceof Error ? err.message : String(err)}`,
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
    say(result.message, result.outcome === 'completed' && result.failed === 0 ? 'info' : 'error')
  }

  function cancelRun() {
    cancelling = true
    controller?.abort()
    say('현재 요청이 끝나면 멈춥니다…')
  }

  const previewIds = $derived(plan ? plan.ids.slice(0, PREVIEW) : [])
  const quota = $derived(plan ? estimateQuota(plan.subsCount, plan.ids.length) : 0)
  /** ≈190: 10,000 / 50, minus headroom for the list calls. */
  const perDay = Math.floor(DAILY_QUOTA / DELETE_COST) - 10
  const pct = $derived(progress.total ? Math.round((progress.index / progress.total) * 100) : 0)
</script>

<section class="panel unsub-panel" aria-labelledby="unsub-panel-title">
  <h2 id="unsub-panel-title">YouTube에서 바로 취소하기</h2>
  <p class="muted">
    내 Google 계정으로 로그인해 고른 채널의 구독을 한 번에 취소합니다. 로그인 토큰은 이 화면의
    메모리에만 두고, 끝나면 바로 철회합니다. 보내는 정보는 채널·구독 ID뿐입니다.
  </p>

  {#if loaded && !clientId}
    <p class="hint">
      설정에서 본인 GCP 프로젝트의 OAuth 클라이언트 ID를 입력해야 쓸 수 있습니다. 만드는 법:
      <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer">docs/OAUTH.md</a>
    </p>
  {/if}

  <div class="row">
    <button
      class="btn btn-primary"
      onpointerdown={preload}
      onclick={() => void start(false)}
      disabled={!loaded || !clientId || busy || targets.length === 0}
      aria-busy={phase === 'auth' || phase === 'listing'}
    >
      {mainLabel}
    </button>
    {#if phase === 'running'}
      <button class="btn btn-danger" onclick={cancelRun} disabled={cancelling}> 중단 </button>
    {/if}
  </div>
  {#if resuming && phase === 'idle'}
    <p class="muted small">
      대기 중인 채널이 있습니다. 할당량이 남아 있으면 이어서 취소할 수 있습니다.
    </p>
  {/if}

  <div class="status" role="status" aria-live="polite">
    {#if phase === 'auth'}
      <p>Google 로그인 창에서 권한을 허용해 주세요…</p>
    {:else if phase === 'listing'}
      <p>내 구독 목록을 확인하는 중…</p>
    {:else if phase === 'running'}
      <p>
        구독 취소 중 {count(progress.index)} / {count(progress.total)}
        {#if working}<span class="muted">— {titleOf(working)}</span>{/if}
      </p>
    {:else if message}
      <p class={messageKind === 'error' ? 'err' : ''}>{message}</p>
    {/if}
  </div>

  {#if phase === 'running' || lastRun}
    <progress max={progress.total || 1} value={progress.index} aria-label="구독 취소 진행률 {pct}%"
    ></progress>
  {/if}

  {#if lastRun}
    <p class="summary">
      이번 실행: 취소 {count(lastRun.done)}개 · 실패 {count(lastRun.failed)}개 · 남음 {count(
        lastRun.remaining,
      )}개
    </p>
  {/if}

  {#if failedRows.length > 0}
    <div class="group">
      <h3>실패 ({count(failedRows.length)})</h3>
      <ul class="list">
        {#each failedRows as r (r.channelId)}
          <li data-status="failed">
            <span class="name">{titleOf(r.channelId)}</span>
            <span class="err small">{r.error ?? '실패'}</span>
          </li>
        {/each}
      </ul>
      <div class="row">
        <button
          class="btn"
          onpointerdown={preload}
          onclick={() => void start(true)}
          disabled={busy || !clientId}
        >
          실패한 {count(failedRows.length)}개 다시 시도
        </button>
      </div>
    </div>
  {/if}

  {#if counts.pending > 0}
    <details class="group">
      <summary>대기 중 ({count(counts.pending)})</summary>
      <ul class="list">
        {#each orderedIds(rows.values(), unsubIds) as id (id)}
          <li data-status="pending" class:working={working === id}>
            <span class="name">{titleOf(id)}</span>
            <span class="muted small">{working === id ? '처리 중' : '대기'}</span>
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if doneRows.length > 0}
    <div class="group">
      <h3>취소 완료 ({count(doneRows.length)})</h3>
      <ul class="list">
        {#each doneRows as r (r.channelId)}
          <li data-status="done">
            <span class="name">{titleOf(r.channelId)}</span>
            {#if r.error}<span class="muted small">{r.error}</span>{/if}
            <a
              class="btn link"
              href={channelUrl(r.channelId)}
              target="_blank"
              rel="noopener noreferrer"
            >
              다시 구독하려면 채널 열기
            </a>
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
    <h2 id="unsub-confirm-title">{count(plan.ids.length)}개 채널 구독을 취소합니다</h2>
    <ul class="preview">
      {#each previewIds as id (id)}
        <li>{titleOf(id)}</li>
      {/each}
    </ul>
    {#if plan.ids.length > PREVIEW}
      <p class="muted">외 {count(plan.ids.length - PREVIEW)}개</p>
    {/if}
    <p class="muted small">
      예상 할당량: 약 {count(quota)} units (목록 조회 {count(Math.ceil(plan.subsCount / 50) || 1)}
      + 취소 {count(plan.ids.length)}건 × {DELETE_COST}). 기본 할당량은 하루 {count(DAILY_QUOTA)}
      units로 약 {count(perDay)}건까지 취소할 수 있고, 넘으면 남은 채널은 다음 날 이어서 합니다.
    </p>
    <p class="small">YouTube에서 실제로 취소되며, 이 앱에서 되돌릴 수 없습니다.</p>
    <div class="row end">
      <button class="btn" onclick={() => close(false)}>취소</button>
      <button class="btn btn-danger-solid" bind:this={confirmBtn} onclick={() => close(true)}>
        확인
      </button>
    </div>
  {/if}
</dialog>

<style>
  .unsub-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .unsub-panel p,
  dialog p {
    margin: 0;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .row.end {
    justify-content: flex-end;
  }
  .btn {
    text-decoration: none;
    color: inherit;
  }
  .btn-primary {
    color: var(--accent-fg);
  }
  .btn-danger {
    color: var(--unsub);
  }
  .btn-danger-solid {
    background: var(--unsub);
    border-color: var(--unsub);
    color: #fff;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn.link {
    min-height: 48px;
    padding: 0 1rem;
    font-size: 0.875rem;
    margin-left: auto;
  }
  .hint {
    background: var(--surface-2);
    border-radius: 12px;
    padding: 0.75rem;
  }
  .small {
    font-size: 0.8125rem;
  }
  .err {
    color: var(--unsub);
  }
  .status:empty {
    display: none;
  }
  progress {
    width: 100%;
    height: 0.75rem;
    accent-color: var(--accent);
  }
  .summary {
    font-weight: 600;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  details.group summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    cursor: pointer;
    font-weight: 600;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.75rem;
    padding: 0.5rem 0;
    border-top: 1px solid var(--border);
    min-height: 48px;
  }
  .list li:first-child {
    border-top: 0;
  }
  .list li.working {
    font-weight: 700;
  }
  .name {
    overflow-wrap: anywhere;
    flex: 1 1 10rem;
  }
  dialog {
    width: min(32rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--fg);
    box-shadow: var(--shadow);
    padding: 1.25rem;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.5);
  }
  dialog h2 {
    font-size: 1.2rem;
  }
  .preview {
    margin: 0;
    padding-left: 1.25rem;
    overflow-wrap: anywhere;
    overflow-y: auto;
  }
</style>
