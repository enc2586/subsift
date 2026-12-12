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
    oninsights,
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
    oninsights?: () => void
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

  const ic = {
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.75,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  } as const

  const day = (ms: number | null) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
</script>

<main class="screen">
  <Header title="Subsift" subtitle="요약" />

  {#if newAnalysis}
    <div class="banner" role="status">
      <strong>새 분석 결과가 있습니다</strong>
      <button class="btn btn-secondary" onclick={onloadnew} disabled={loadingNew}>
        {loadingNew ? '불러오는 중…' : '불러오기'}
      </button>
    </div>
  {/if}

  <section class="panel">
    <h2>구독 {meta.subscriptionCount.toLocaleString()}개</h2>
    <p class="muted small period tnum">
      시청 {meta.eventCount.toLocaleString()}건
      {#if meta.firstAt != null}· {day(meta.firstAt)} ~ {day(meta.now)}{/if}
    </p>
    <ul>
      {#each rows as r (r.key)}
        <li>
          <span class="label">{r.label}</span>
          <span class="track"><span class="fill {r.key}" style:width="{r.w}%"></span></span>
          <span class="num tnum">{r.n}</span>
        </li>
      {/each}
    </ul>
  </section>

  {#if isServer}
    <section class="source small">
      <p class="muted">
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

  <div class="actions">
    {#if started && !deck.done}
      <p class="muted small progress tnum">{counts.decided} / {counts.total} 완료</p>
    {/if}
    <button class="btn btn-primary btn-block" onclick={onstart} disabled={counts.total === 0}>
      {started ? '이어하기' : '시작하기'}
    </button>
  </div>

  <ul class="list nav">
    <li>
      <button class="row-action" onclick={onreimport}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="lead">
          <path
            d="M10 13V3.5M6.5 7 10 3.5 13.5 7M4 12v3.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V12"
            {...ic}
          />
        </svg>
        {isServer ? '파일 직접 불러오기' : '다른 파일 불러오기'}
        {@render chev()}
      </button>
    </li>
    {#if oninsights}
      <li>
        <button class="row-action" onclick={oninsights}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="lead">
            <path d="M4 16.5V10M10 16.5V4M16 16.5v-4.5" {...ic} />
          </svg>
          내 시청 통계
          {@render chev()}
        </button>
      </li>
    {/if}
    <li>
      <button class="row-action" onclick={onresult} disabled={!started}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="lead">
          <path d="M5 4.5h10M5 10h10M5 15.5h6" {...ic} />
        </svg>
        결과 보기
        {@render chev()}
      </button>
    </li>
    <li>
      <button class="row-action" onclick={onsettings}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" class="lead">
          <path d="M3.5 6h8M15 6h1.5M3.5 14h1.5M8.5 14h8" {...ic} />
          <circle cx="13" cy="6" r="1.75" {...ic} />
          <circle cx="6.75" cy="14" r="1.75" {...ic} />
        </svg>
        설정
        {@render chev()}
      </button>
    </li>
  </ul>
</main>

{#snippet chev()}
  <svg class="chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
    <path d="m6 3.5 4.5 4.5L6 12.5" {...ic} />
  </svg>
{/snippet}

<style>
  .period {
    margin: 0.25rem 0 1rem;
  }
  .panel ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .panel li {
    display: grid;
    grid-template-columns: 6.5rem 1fr 2.5rem;
    align-items: center;
    gap: 0.75rem;
    min-height: 32px;
    font-size: 0.9375rem;
  }
  .label {
    color: var(--muted);
  }
  .track {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--border-strong);
  }
  /* Only the groups that lead to a decision carry a muted decision colour. */
  .fill.never,
  .fill.inactive,
  .fill.stale {
    background: color-mix(in srgb, var(--unsub) 70%, var(--surface));
  }
  .fill.frequent {
    background: color-mix(in srgb, var(--keep) 70%, var(--surface));
  }
  .num {
    text-align: right;
    font-weight: 600;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .source {
    padding: 0 0.25rem;
  }
  .source p {
    margin: 0;
  }
  .source p + p {
    margin-top: 0.25rem;
  }
  .warn {
    color: var(--unsub);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .progress {
    margin: 0;
    padding: 0 0.25rem;
  }
  .lead {
    color: var(--muted);
    flex: none;
  }
</style>
