<script lang="ts">
  import type { ImportMeta } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ServerStatus } from '../lib/analysis'
  import { ymd } from '../lib/format'
  import type { Suggestion } from '../lib/types'
  import Header from './Header.svelte'

  let {
    deck,
    meta,
    onstart,
    onreimport,
    onresult,
    onsettings,
    server = null,
    loadingNew = false,
    onloadnew,
  }: {
    deck: DeckState
    meta: ImportMeta
    onstart: () => void
    onreimport: () => void
    onresult: () => void
    onsettings: () => void
    server?: ServerStatus | null
    loadingNew?: boolean
    onloadnew?: () => void
  } = $props()

  const LABELS: [Suggestion, string][] = [
    ['never', '본 적 없음'],
    ['stale', '오래 안 봄'],
    ['inactive', '채널 활동 중단'],
    ['rare', '뜸함'],
    ['neutral', '보통'],
    ['frequent', '자주 봄'],
  ]

  const isServer = $derived(meta.origin === 'server')
  const newAnalysis = $derived(
    server?.analysis != null && server.analysis.id !== meta.analysisId && onloadnew !== undefined,
  )
  const enr = $derived(meta.enrichment)

  const rows = $derived.by(() => {
    const n: Record<Suggestion, number> = {
      never: 0,
      stale: 0,
      inactive: 0,
      rare: 0,
      neutral: 0,
      frequent: 0,
    }
    for (const c of deck.channels) n[c.suggestion]++
    const max = Math.max(1, ...Object.values(n))
    return LABELS.filter(([key]) => key !== 'inactive' || n.inactive > 0 || isServer).map(
      ([key, label]) => ({ key, label, n: n[key], w: (n[key] / max) * 100 }),
    )
  })
  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const day = (ms: number | null) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
</script>

<main class="screen">
  <Header subtitle="요약" />

  {#if newAnalysis}
    <div class="panel banner" role="status">
      <strong>새 분석 결과가 있습니다</strong>
      <button class="btn" onclick={onloadnew} disabled={loadingNew}>
        {loadingNew ? '불러오는 중…' : '불러오기'}
      </button>
    </div>
  {/if}

  <section class="panel">
    <h2>구독 {meta.subscriptionCount.toLocaleString()}개</h2>
    <p class="muted period">
      시청 {meta.eventCount.toLocaleString()}건
      {#if meta.firstAt != null}· {day(meta.firstAt)} ~ {day(meta.now)}{/if}
    </p>
    <ul>
      {#each rows as r (r.key)}
        <li>
          <span class="label">{r.label}</span>
          <span class="track"><span class="fill {r.key}" style:width="{r.w}%"></span></span>
          <span class="num">{r.n}</span>
        </li>
      {/each}
    </ul>
  </section>

  {#if isServer}
    <section class="panel source">
      <p>
        Mac에서 분석: {meta.analysisSource ?? ''}{#if meta.analysisGeneratedAt != null}, {ymd(
            meta.analysisGeneratedAt,
          )}{/if}
      </p>
      {#if enr}
        {#if enr.error}
          <p class="warn">{enr.error}</p>
        {:else if !enr.enabled}
          <p class="muted">API 키가 없어 영상 길이와 채널 활동은 분석하지 않았습니다.</p>
        {:else if enr.complete}
          <p class="muted">영상 길이·채널 활동 분석 완료</p>
        {:else}
          <p class="muted">
            영상 길이 {enr.pendingVideos.toLocaleString()}개·채널 {enr.pendingChannels.toLocaleString()}개는
            할당량 때문에 아직 못 받았습니다. 자동으로 이어서 받습니다.
          </p>
        {/if}
      {/if}
    </section>
  {/if}

  {#if started && !deck.done}
    <p class="muted progress">{counts.decided} / {counts.total} 완료</p>
  {/if}
  <button class="btn btn-primary" onclick={onstart} disabled={counts.total === 0}>
    {started ? '이어하기' : '시작하기'}
  </button>
  <button class="btn" onclick={onreimport}>
    {isServer ? '파일 직접 불러오기' : '다른 파일 불러오기'}
  </button>
  <button class="btn" onclick={onresult} disabled={!started}>결과 보기</button>
  <button class="btn" onclick={onsettings}>설정</button>
</main>

<style>
  h2 {
    font-size: 1.3rem;
  }
  .period {
    margin: 0.25rem 0 1rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  li {
    display: grid;
    grid-template-columns: 6.5rem 1fr 3rem;
    align-items: center;
    gap: 0.75rem;
    min-height: 32px;
  }
  .track {
    height: 14px;
    border-radius: 7px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: 7px;
    background: var(--accent);
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    border-color: var(--accent);
  }
  .source p {
    margin: 0;
  }
  .source p + p {
    margin-top: 0.4rem;
  }
  .warn {
    color: var(--unsub);
  }
  .fill.never,
  .fill.inactive,
  .fill.stale {
    background: var(--unsub);
  }
  .fill.rare {
    background: var(--skip);
  }
  .fill.frequent {
    background: var(--keep);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
  .progress {
    margin: 0;
    text-align: center;
  }
</style>
