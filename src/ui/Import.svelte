<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import type { ServerStatus } from '../lib/analysis'
  import { getSettings, putSettings, saveImport } from '../lib/db'
  import type { ImportMeta } from '../lib/db'
  import { parseInWorker } from '../lib/parse-client'
  import type { Progress } from '../lib/parse-files'
  import type { DoneMessage } from '../workers/messages'
  import Header from './Header.svelte'

  let {
    hasData = false,
    server = null,
    onimported,
    oncancel,
  }: {
    hasData?: boolean
    server?: ServerStatus | null
    onimported: () => void
    oncancel?: () => void
  } = $props()

  const ACCEPT =
    '.zip,.tgz,.tar,.gz,.json,.csv,.html,application/zip,application/gzip,application/x-gzip,application/x-tar,application/json,text/csv,text/html'

  const STAGES: Record<Progress['stage'], string> = {
    read: '파일 읽는 중',
    history: '시청 기록 분석 중',
    subscriptions: '구독 목록 분석 중',
    done: '통계 계산 중',
  }

  type Phase = 'idle' | 'working' | 'done' | 'error'
  let phase = $state<Phase>('idle')
  let includeMusic = $state(false)
  let dragging = $state(false)
  let progress = $state<Progress | null>(null)
  let elapsed = $state(0)
  let error = $state('')
  let result = $state<DoneMessage['parsed'] | null>(null)
  let lastFiles: File[] = []
  let timer: ReturnType<typeof setInterval> | undefined

  onMount(async () => {
    // Without stored data there is nothing to read; opening the DB would re-create it right
    // after "delete all data".
    if (hasData) includeMusic = (await getSettings()).includeMusic
  })
  onDestroy(() => clearInterval(timer))

  async function toggleMusic() {
    const s = await getSettings()
    await putSettings({ ...s, includeMusic })
  }

  const mb = (n: number) => (n / 1e6).toFixed(n >= 1e8 ? 0 : 1)

  async function run(files: File[]) {
    if (files.length === 0 || phase === 'working') return
    lastFiles = files
    phase = 'working'
    error = ''
    progress = null
    elapsed = 0
    const t0 = performance.now()
    clearInterval(timer)
    timer = setInterval(() => (elapsed = Math.floor((performance.now() - t0) / 1000)), 500)
    try {
      const done = await parseInWorker(files, { includeMusic }, (p) => (progress = p))
      progress = { stage: 'done', detail: '저장 중' }
      const { parsed, stats } = done
      const meta: ImportMeta = {
        importedAt: Date.now(),
        counts: parsed.counts,
        historyFormat: parsed.historyFormat,
        sources: parsed.sources,
        now: stats.now,
        firstAt: stats.firstAt,
        totalWatches365d: stats.totalWatches365d,
        subscriptionCount: parsed.subscriptionCount,
        eventCount: parsed.eventCount,
      }
      await saveImport(stats.channels, done.events, meta)
      result = parsed
      phase = 'done'
    } catch (e) {
      error = e instanceof Error ? e.message : String(e)
      phase = 'error'
    } finally {
      clearInterval(timer)
    }
  }

  function onpick(ev: Event & { currentTarget: HTMLInputElement }) {
    const files = Array.from(ev.currentTarget.files ?? [])
    ev.currentTarget.value = ''
    void run(files)
  }

  function ondrop(ev: DragEvent) {
    ev.preventDefault()
    dragging = false
    void run(Array.from(ev.dataTransfer?.files ?? []))
  }

  function reset() {
    phase = 'idle'
    error = ''
    result = null
  }

  const pct = $derived(progress?.percent)
</script>

<main class="screen">
  <Header subtitle="유튜브 구독을 스와이프로 정리" />

  <p class="privacy">
    {server ? '🔒 분석은 내 Mac 안에서만 합니다' : '🔒 파일은 이 기기 밖으로 나가지 않습니다'}
  </p>

  {#if server && (server.state === 'analyzing' || server.state === 'enriching' || server.state === 'error' || !server.analysis)}
    <div class="panel server" class:err={server.state === 'error'} aria-live="polite">
      {#if server.state === 'analyzing' || server.state === 'enriching'}
        <strong>{server.message ?? '분석 중…'}</strong>
        <div class="bar" class:indet={server.percent == null}>
          <div
            style:width={server.percent != null ? `${Math.min(100, server.percent)}%` : undefined}
          ></div>
        </div>
        {#if server.percent != null}<p class="muted small">{Math.round(server.percent)}%</p>{/if}
      {:else if server.state === 'error'}
        <strong>분석하지 못했습니다</strong>
        <p>{server.message ?? ''}</p>
      {:else if !server.inboxHasTakeout}
        <p>
          Mac의 <code>{server.inbox}</code> 폴더에 Takeout 파일(.zip/.tgz)을 넣으면 자동으로 분석합니다
        </p>
      {:else}
        <strong>분석을 기다리는 중…</strong>
      {/if}
    </div>
  {/if}

  {#if phase === 'idle' || phase === 'error'}
    {#if phase === 'error'}
      <div class="panel err" role="alert">
        <strong>불러오지 못했습니다</strong>
        <p>{error}</p>
        <button class="btn" onclick={() => run(lastFiles)}>다시 시도</button>
      </div>
    {/if}

    <label
      class="drop"
      class:dragging
      ondragover={(e) => {
        e.preventDefault()
        dragging = true
      }}
      ondragleave={() => (dragging = false)}
      {ondrop}
    >
      <input type="file" multiple accept={ACCEPT} onchange={onpick} />
      <span class="big">Takeout 파일을 끌어다 놓거나<br />눌러서 선택하세요</span>
      <span class="muted small">.zip · .tgz · .json · .html · .csv (여러 개 가능)</span>
    </label>

    <label class="check">
      <input type="checkbox" bind:checked={includeMusic} onchange={toggleMusic} />
      YouTube Music 시청 기록 포함
    </label>

    <details class="panel howto">
      <summary>Takeout 파일은 어떻게 받나요?</summary>
      <ol>
        <li>
          Google Takeout(takeout.google.com)에서 <b>YouTube 및 YouTube Music</b>만 선택합니다.
        </li>
        <li>
          "모든 YouTube 데이터 포함"에서 <b>시청 기록</b>과 <b>구독정보</b>만 고르고, 용량이 큰
          <b>동영상</b>은 제외하세요.
        </li>
        <li>기록 형식은 JSON, HTML 모두 괜찮습니다.</li>
        <li>내보내기가 끝나면 받은 zip 또는 tgz 파일을 여기에 올리면 됩니다.</li>
      </ol>
    </details>

    {#if hasData}
      <button class="btn" onclick={oncancel}>취소하고 요약으로</button>
    {/if}
  {:else if phase === 'working'}
    <div class="panel" aria-live="polite">
      <strong>{STAGES[progress?.stage ?? 'read']}…</strong>
      <div class="bar" class:indet={pct == null}>
        <div style:width={pct != null ? `${Math.min(100, pct)}%` : undefined}></div>
      </div>
      <div class="row muted small">
        <span>
          {#if pct != null}{pct.toFixed(0)}%{/if}
          {#if progress?.bytesRead != null && progress.totalBytes != null}
            · {mb(progress.bytesRead)} / {mb(progress.totalBytes)} MB
          {/if}
        </span>
        <span>{elapsed}초 경과</span>
      </div>
      {#if progress?.detail}<p class="muted small detail">{progress.detail}</p>{/if}
      <p class="muted small">큰 파일은 태블릿에서 1분 이상 걸릴 수 있습니다. 화면을 켜 두세요.</p>
    </div>
  {:else if result}
    <div class="panel">
      <h2>불러오기 완료</h2>
      <p>
        시청 {result.eventCount.toLocaleString()}건, 구독 {result.subscriptionCount.toLocaleString()}개
      </p>
      <p class="muted small">
        제외: Music {result.counts.music.toLocaleString()} · 광고 {result.counts.ads.toLocaleString()}
        · 시청 외 활동 {result.counts.nonWatch.toLocaleString()} · 채널 불명 {result.counts.unknownChannel.toLocaleString()}
      </p>
      {#each result.notes as note (note)}
        <p class="muted small">{note}</p>
      {/each}
    </div>
    <button class="btn btn-primary" onclick={onimported}>다음</button>
    <button class="btn" onclick={reset}>다른 파일 선택</button>
  {/if}
</main>

<style>
  .privacy {
    margin: 0;
    padding: 0.75rem 1rem;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--keep) 14%, transparent);
    font-weight: 600;
    text-align: center;
  }
  .drop {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    min-height: 12rem;
    padding: 1.5rem;
    text-align: center;
    border: 2px dashed var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    cursor: pointer;
  }
  .drop:hover,
  .drop.dragging,
  .drop:focus-within {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--surface));
  }
  .drop input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    width: 100%;
    height: 100%;
  }
  .big {
    font-size: 1.2rem;
    font-weight: 600;
  }
  .small {
    font-size: 0.85rem;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 48px;
  }
  .check input {
    width: 24px;
    height: 24px;
    accent-color: var(--accent);
  }
  .howto summary {
    cursor: pointer;
    min-height: 32px;
    font-weight: 600;
  }
  .howto ol {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
  }
  .server p {
    margin: 0;
  }
  .server code {
    overflow-wrap: anywhere;
  }
  .err {
    border-color: var(--unsub);
  }
  .err p {
    margin: 0.5rem 0 1rem;
  }
  .bar {
    height: 12px;
    margin: 0.75rem 0;
    border-radius: 6px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    background: var(--accent);
    transition: width 0.3s;
  }
  .bar.indet div {
    width: 35%;
    animation: slide 1.1s ease-in-out infinite alternate;
  }
  @keyframes slide {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(185%);
    }
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
  .detail {
    margin: 0.5rem 0 0;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0.5rem 0 0;
  }
</style>
