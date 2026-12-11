<script lang="ts">
  import type { ImportMeta } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { Suggestion } from '../lib/types'
  import Header from './Header.svelte'

  let {
    deck,
    meta,
    onstart,
    onreimport,
    onresult,
    onsettings,
  }: {
    deck: DeckState
    meta: ImportMeta
    onstart: () => void
    onreimport: () => void
    onresult: () => void
    onsettings: () => void
  } = $props()

  const LABELS: [Suggestion, string][] = [
    ['never', '본 적 없음'],
    ['stale', '오래 안 봄'],
    ['rare', '뜸함'],
    ['neutral', '보통'],
    ['frequent', '자주 봄'],
  ]

  const rows = $derived.by(() => {
    const n: Record<Suggestion, number> = { never: 0, stale: 0, rare: 0, neutral: 0, frequent: 0 }
    for (const c of deck.channels) n[c.suggestion]++
    const max = Math.max(1, ...Object.values(n))
    return LABELS.map(([key, label]) => ({ key, label, n: n[key], w: (n[key] / max) * 100 }))
  })
  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const ymd = (ms: number | null) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
</script>

<main class="screen">
  <Header subtitle="요약" />

  <section class="panel">
    <h2>구독 {meta.subscriptionCount.toLocaleString()}개</h2>
    <p class="muted period">
      시청 {meta.eventCount.toLocaleString()}건
      {#if meta.firstAt != null}· {ymd(meta.firstAt)} ~ {ymd(meta.now)}{/if}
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

  {#if started && !deck.done}
    <p class="muted progress">{counts.decided} / {counts.total} 완료</p>
  {/if}
  <button class="btn btn-primary" onclick={onstart} disabled={counts.total === 0}>
    {started ? '이어하기' : '시작하기'}
  </button>
  <button class="btn" onclick={onreimport}>다른 파일 불러오기</button>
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
  .fill.never,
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
