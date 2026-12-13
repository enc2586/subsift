<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import type { ImportMeta } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ServerStatus } from '../lib/analysis'
  import Icon from './Icon.svelte'
  import { t, tm } from '../lib/i18n.svelte'
  import Header from './Header.svelte'
  import { Button } from '$ui/primitives/button'
  import { Badge } from '$ui/primitives/badge'
  import { cloudSync } from '../lib/cloud-sync.svelte'
  import { pauseWhenHidden } from './onboarding/motion.svelte'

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
    onprivacy,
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
    onprivacy?: () => void
  } = $props()

  const isServer = $derived(meta.origin === 'server')
  const newAnalysis = $derived(
    server?.analysis != null && server.analysis.id !== meta.analysisId && onloadnew !== undefined,
  )
  const enr = $derived(meta.enrichment)

  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const progress = $derived(counts.total ? counts.decided / counts.total : 0)

  /*
   * The tiles' illustrations are made up, not the user's data: the home screen shouldn't have to
   * load every watch event. All of them are aria-hidden.
   */

  /** 구독 정리: four mini cards swiped in turn, keep (1) and unsubscribe (-1). */
  const SIFT_ART = [1, -1, 1, -1] as const
  /** Each mini card's monthly bars: busy channels for keeps, a fading one for unsubscribes. */
  const MINI_BARS = [
    [0.5, 0.7, 0.4, 0.8, 0.6, 0.9, 0.7, 1],
    [0.9, 0.6, 0.3, 0.15, 0.1, 0.1, 0.1, 0.1],
    [0.4, 0.5, 0.6, 0.5, 0.7, 0.6, 0.8, 0.7],
    [0.5, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
  ]

  /** 내 시청 통계: a 4 × 12 heatmap with an evening peak. */
  const HEAT_ART = Array.from({ length: 48 }, (_, i) => {
    const r = Math.floor(i / 12)
    const c = i % 12
    const evening = Math.exp(-((c - 9) ** 2) / 6)
    const morning = 0.35 * Math.exp(-((c - 3) ** 2) / 3)
    const v = Math.min(0.9, 0.06 + (evening + morning) * (0.55 + 0.15 * ((r * 7 + c) % 3)))
    return { r, c, v }
  })

  /** 다른 사람과 비교: my columns sway between two heights; the average stays put. */
  const COMPARE_ART = [
    { me: 0.55, me2: 0.7, avg: 0.65 },
    { me: 0.85, me2: 0.7, avg: 0.5 },
    { me: 0.4, me2: 0.5, avg: 0.55 },
    { me: 0.7, me2: 0.85, avg: 0.45 },
    { me: 0.6, me2: 0.45, avg: 0.7 },
  ]

  const day = (ms: number | null) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
</script>

<main class="screen">
  <Header title="Subsift" />

  {#if newAnalysis}
    <div class="banner" role="status">
      <strong>{t('summary.newAnalysis')}</strong>
      <Button variant="secondary" onclick={onloadnew} disabled={loadingNew}>
        {loadingNew ? t('app.loading') : t('summary.load')}
      </Button>
    </div>
  {/if}

  <div class="bento" {@attach pauseWhenHidden}>
    <section class="bento-tile tappable tile-sift area-sift" aria-labelledby="tile-sift">
      <p class="kicker small" id="tile-sift">{t('summary.sift')}</p>
      <h2>{t('summary.subscriptions', { n: meta.subscriptionCount })}</h2>
      <p class="muted small period tnum">
        {t('summary.events', { n: meta.eventCount })}
        {#if meta.firstAt != null}
          · <span class="nowrap-range">{day(meta.firstAt)} ~</span>
          <span class="nowrap-range">{day(meta.now)}</span>
        {/if}
      </p>
      <div class="sift-art" aria-hidden="true">
        <div class="stack">
          {#each SIFT_ART as dir, i (i)}
            <span class="mini" style:--lag={(4 - i) % 4} style:--dir={dir}>
              <span class="mini-head">
                <i class="mini-avatar"></i>
                <span class="mini-lines">
                  <i class="mini-line"></i>
                  <i class="mini-line short"></i>
                </span>
              </span>
              <span class="mini-bars">
                {#each MINI_BARS[i] as h, k (k)}<i style:--h={h}></i>{/each}
              </span>
              <span class="mini-mark {dir > 0 ? 'keep' : 'unsub'}">
                <Icon name={dir > 0 ? 'check' : 'x'} size={20} />
              </span>
            </span>
          {/each}
        </div>
      </div>
      {#if started}
        <div class="sift-progress">
          <span class="tnum">
            {t('summary.progress', { done: counts.decided, total: counts.total })}
          </span>
          <span class="meter" aria-hidden="true">
            <span style:transform="scaleX({progress})"></span>
          </span>
        </div>
      {/if}
      <!-- The whole tile is this button: its hit area stretches over the tile (::after). -->
      <button class="tile-action" onclick={onstart} disabled={counts.total === 0}>
        {started ? t('summary.continue') : t('summary.start')}
        <Icon name="chevron-right" size={16} />
      </button>
    </section>

    <button
      class="bento-tile tappable tile-insights area-insights"
      onclick={oninsights}
      disabled={!oninsights}
      aria-labelledby="tile-insights"
      aria-describedby="tile-insights-desc"
    >
      <span class="tile-head">
        <span class="tile-title" id="tile-insights">{t('nav.insights')}</span>
        <Icon name="chevron-right" size={16} class="chevron" />
      </span>
      <span class="muted small" id="tile-insights-desc">{t('summary.insightsDesc')}</span>
      <span class="heat-art" aria-hidden="true">
        {#each HEAT_ART as h, i (i)}
          <i style:--v={h.v} style:--r={h.r} style:--c={h.c}></i>
        {/each}
      </span>
    </button>

    <!-- Reserved for the opt-in comparison with other people (docs/PATTERNS.md). -->
    <div class="bento-tile tile-compare area-compare">
      <span class="tile-head wrap">
        <span class="tile-title">{t('summary.compare')}</span>
        <Badge variant="outline">{t('summary.soon')}</Badge>
      </span>
      <span class="muted small">{t('summary.compareDesc')}</span>
      <span class="compare-art" aria-hidden="true">
        {#each COMPARE_ART as g, i (i)}
          <span class="pair" style:--i={i}>
            <i class="me" style:--h={g.me} style:--h2={g.me2}></i>
            <i class="avg" style:--h={g.avg}></i>
          </span>
        {/each}
      </span>
    </div>
  </div>

  {#if isServer && enr && (enr.error || enr.enabled)}
    <section class="source small">
      {#if enr.error}
        <p class="warn">{tm(enr.error)}</p>
      {:else if enr.complete}
        <p class="muted">{t('summary.enrichDone')}</p>
      {:else}
        <p class="muted">
          {t('summary.enrichPending', {
            videos: enr.pendingVideos,
            channels: enr.pendingChannels,
          })}
        </p>
      {/if}
    </section>
  {/if}

  {#if !isServer && (cloudSync.running || cloudSync.status)}
    <section class="source small" aria-live="polite">
      {#if cloudSync.running}
        <p class="muted tnum">
          {t('summary.cloudLoading')}{cloudSync.percent != null ? ` · ${cloudSync.percent}%` : ''}
        </p>
      {:else}
        <p class="warn">{tm(cloudSync.status)}</p>
      {/if}
    </section>
  {/if}

  <ul class="list nav">
    <li>
      <button class="row-action" onclick={onreimport}>
        <Icon name="upload" class="lead" />
        {isServer ? t('summary.importFile') : t('summary.importOther')}
        {@render chev()}
      </button>
    </li>
    {#if started}
      <li>
        <button class="row-action" onclick={onresult}>
          <Icon name="list" class="lead" />
          {t('nav.result')}
          {@render chev()}
        </button>
      </li>
    {/if}
    <li>
      <button class="row-action" onclick={onsettings}>
        <Icon name="sliders" class="lead" />
        {t('nav.settings')}
        {@render chev()}
      </button>
    </li>
    {#if onprivacy}
      <li>
        <button class="row-action" onclick={onprivacy}>
          <Icon name="lock" class="lead" />
          {t('nav.privacy')}
          {@render chev()}
        </button>
      </li>
    {/if}
  </ul>
  <AdSlot placement="summary" />
</main>

{#snippet chev()}
  <Icon name="chevron-right" size={16} class="chevron" />
{/snippet}

<style>
  /* Home bento: tiles of different sizes, one per feature, each with its own tint and a small
     looping illustration of what it does (docs/DESIGN.md "홈 bento"). */
  .bento {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
  .area-sift {
    grid-column: 1 / -1;
  }
  @media (min-width: 40rem) {
    .bento {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .area-sift {
      grid-column: span 2;
      grid-row: span 2;
    }
    .area-insights,
    .area-compare {
      grid-column: span 2;
    }
  }
  .bento-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: 10rem;
    padding: var(--space-4);
    border: 1px solid color-mix(in srgb, var(--tile-ink) 16%, var(--border));
    border-radius: var(--radius-lg);
    background: var(--tile-bg);
    box-shadow: var(--shadow-xs);
    color: inherit;
    font: inherit;
    text-align: left;
    /* Thrown mini cards leave through the tile's edge, not across the page. */
    overflow: clip;
  }
  .tile-sift {
    --tile-bg: var(--tile-sift);
    --tile-ink: var(--tile-sift-ink);
    gap: 0;
    padding: var(--space-5);
  }
  .tile-insights {
    --tile-bg: var(--tile-insights);
    --tile-ink: var(--tile-insights-ink);
  }
  .tile-compare {
    --tile-bg: var(--tile-compare);
    --tile-ink: var(--tile-compare-ink);
  }
  /* Tiles that open something: the tile itself is the button. Pressing darkens it and sinks it a
     little at once; letting go eases back (Emil Kowalski's button press: 160ms ease-out). */
  .tappable {
    cursor: pointer;
    transition:
      transform 160ms var(--ease-out),
      background-color 160ms var(--ease-out);
  }
  .tappable:is(:active, :has(.tile-action:active)):not(:disabled, :has(.tile-action:disabled)) {
    background: color-mix(in srgb, var(--tile-ink) 14%, var(--tile-bg));
    transform: scale(0.98);
    transition: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .tappable:is(:hover, :has(.tile-action:hover)):not(:disabled, :has(.tile-action:disabled)) {
      background: color-mix(in srgb, var(--tile-ink) 7%, var(--tile-bg));
    }
  }
  .tappable:is(:disabled, :has(.tile-action:disabled)) {
    opacity: 0.45;
    cursor: default;
  }
  .tappable:is(:focus-visible, :has(.tile-action:focus-visible)) {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }
  .tile-action {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 48px;
    margin: 0 calc(var(--space-1) * -1) calc(var(--space-2) * -1);
    padding: 0 var(--space-1);
    font-size: var(--text-lg);
    font-weight: 600;
    color: inherit;
    background: none;
    border: 0;
    outline: none;
    cursor: inherit;
  }
  .tile-action::after {
    content: '';
    position: absolute;
    inset: 0;
    /* Above the animated mini cards (z-index up to 4). */
    z-index: 5;
  }
  .tile-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .tile-head :global(.chevron) {
    margin-top: var(--space-1);
  }
  /* The badge goes under a long title instead of squeezing it. */
  .tile-head.wrap {
    flex-wrap: wrap;
    align-items: center;
  }
  .tile-title {
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: var(--leading-snug);
  }
  .kicker {
    margin: 0 0 var(--space-1);
    color: var(--tile-ink);
    font-weight: 600;
  }

  /* ---- 구독 정리: a mini deck, swiped in turn ---- */
  .sift-art {
    position: relative;
    flex: 1;
    min-height: 11rem;
    margin: var(--space-4) 0 var(--space-2);
  }
  .stack {
    /* One phase: hold, lift, throw. Four phases make the loop. */
    --phase: 2.4s;
    position: absolute;
    inset: 0.25rem 0 1.25rem;
    width: min(100%, 15rem);
    margin-inline: auto;
  }
  .mini {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    background: var(--surface);
    box-shadow: var(--shadow-lg);
    transform-origin: 50% 100%;
    animation: sift-deal calc(var(--phase) * 4) linear infinite;
    /* Card i starts (4 - i) phases into its loop, so card 0 is on top first. */
    animation-delay: calc(var(--phase) * var(--lag) * -1);
  }
  .mini-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .mini-avatar {
    flex: none;
    width: 2rem;
    aspect-ratio: 1;
    border-radius: 50%;
    background: color-mix(in srgb, var(--tile-ink) 40%, var(--surface));
  }
  .mini-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .mini-line {
    height: 6px;
    width: 70%;
    border-radius: var(--radius-2xs);
    background: var(--surface-2);
  }
  .mini-line.short {
    width: 40%;
  }
  .mini-bars {
    display: flex;
    align-items: flex-end;
    gap: var(--space-1);
    height: 2.5rem;
  }
  .mini-bars i {
    flex: 1;
    height: 100%;
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--tile-ink) 30%, var(--surface-2));
    transform: scaleY(var(--h));
    transform-origin: 50% 100%;
  }
  .mini-mark {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    display: flex;
    opacity: 0;
    animation: sift-mark calc(var(--phase) * 4) linear infinite;
    animation-delay: inherit;
  }
  .mini-mark.keep {
    color: var(--keep);
  }
  .mini-mark.unsub {
    color: var(--unsub);
  }
  @keyframes sift-deal {
    0% {
      transform: none;
      opacity: 1;
      z-index: 4;
    }
    16% {
      transform: none;
      opacity: 1;
      animation-timing-function: var(--ease-in-out);
    }
    20% {
      transform: translateX(calc(var(--dir) * 8%)) rotate(calc(var(--dir) * 3deg));
      opacity: 1;
      animation-timing-function: var(--ease-out);
    }
    24.9% {
      transform: translateX(calc(var(--dir) * 150%)) rotate(calc(var(--dir) * 16deg));
      opacity: 0;
      z-index: 4;
    }
    25%,
    45% {
      transform: translateY(14%) scale(0.86);
      opacity: 0;
      z-index: 1;
      animation-timing-function: var(--ease-out);
    }
    50%,
    70% {
      transform: translateY(14%) scale(0.86);
      opacity: 1;
      z-index: 2;
      animation-timing-function: var(--ease-out);
    }
    75%,
    95% {
      transform: translateY(7%) scale(0.93);
      opacity: 1;
      z-index: 3;
      animation-timing-function: var(--ease-out);
    }
    100% {
      transform: none;
      opacity: 1;
      z-index: 4;
    }
  }
  @keyframes sift-mark {
    0%,
    16% {
      opacity: 0;
    }
    20%,
    24.9% {
      opacity: 1;
    }
    25%,
    100% {
      opacity: 0;
    }
  }
  .sift-progress {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
    font-size: var(--text-base);
    font-weight: 600;
  }
  .meter {
    width: 100%;
    height: 4px;
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--tile-ink) 22%, transparent);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--tile-ink);
    transform-origin: 0 50%;
  }

  /* ---- 내 시청 통계: a heatmap with a light sweeping across ---- */
  .heat-art {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: var(--space-1);
    margin-top: auto;
    padding-top: var(--space-3);
  }
  .heat-art i {
    aspect-ratio: 1;
    border-radius: var(--radius-2xs);
    background: color-mix(in oklab, var(--tile-ink) calc(8% + var(--v) * 85%), var(--surface));
    opacity: 0.7;
    animation: heat-sweep 5s var(--ease-in-out) infinite;
    animation-delay: calc(var(--c) * 90ms + var(--r) * 45ms);
  }
  @keyframes heat-sweep {
    0%,
    40%,
    100% {
      opacity: 0.7;
    }
    18% {
      opacity: 1;
    }
  }

  /* ---- 다른 사람과 비교: my columns move, the average holds ---- */
  .compare-art {
    display: flex;
    align-items: flex-end;
    gap: var(--space-2);
    height: 3.5rem;
    margin-top: auto;
    padding-top: var(--space-3);
    box-sizing: content-box;
  }
  .pair {
    flex: 1;
    display: flex;
    align-items: flex-end;
    gap: var(--space-half);
    height: 100%;
  }
  .pair i {
    flex: 1;
    height: 100%;
    border-radius: var(--radius-2xs) var(--radius-2xs) 0 0;
    transform: scaleY(var(--h));
    transform-origin: 50% 100%;
  }
  .pair .me {
    background: var(--tile-ink);
    animation: compare-sway 6s var(--ease-in-out) infinite;
    animation-delay: calc(var(--i) * 150ms);
  }
  .pair .avg {
    background: color-mix(in srgb, var(--tile-ink) 25%, var(--border-strong));
  }
  @keyframes compare-sway {
    0%,
    20%,
    100% {
      transform: scaleY(var(--h));
    }
    50%,
    70% {
      transform: scaleY(var(--h2));
    }
  }

  .bento:global([data-paused]) .mini,
  .bento:global([data-paused]) .mini-mark,
  .bento:global([data-paused]) .heat-art i,
  .bento:global([data-paused]) .pair .me {
    animation-play-state: paused;
  }
  @media (prefers-reduced-motion: reduce) {
    /* A still stack and still charts. */
    .mini,
    .mini-mark,
    .heat-art i,
    .pair .me {
      animation: none;
    }
    .mini {
      transform: translateY(calc((3 - var(--lag)) * 7%)) scale(calc(1 - (3 - var(--lag)) * 0.07));
      z-index: calc(var(--lag) + 1);
    }
  }
  .nowrap-range {
    white-space: nowrap;
  }
  .period {
    margin: var(--space-1) 0 0;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .source {
    padding: 0 var(--space-1);
  }
  .source p {
    margin: 0;
  }
  .warn {
    color: var(--unsub);
  }
  .row-action :global(.lead) {
    color: var(--muted);
    flex: none;
  }
</style>
