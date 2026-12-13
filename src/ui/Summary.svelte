<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import type { ImportMeta } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ServerStatus } from '../lib/analysis'
  import Icon from './Icon.svelte'
  import { l, t, tm } from '../lib/i18n.svelte'
  import Header from './Header.svelte'
  import { Button } from '$ui/primitives/button'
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

  /** The "coming soon" dialog behind the 다른 사람과 비교 tile. */
  let soonOpen = $state(false)

  function modal(node: HTMLDialogElement) {
    if (!node.open) node.showModal()
    return () => {
      if (node.open) node.close()
    }
  }

  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const progress = $derived(counts.total ? counts.decided / counts.total : 0)

  /**
   * The footer's status, split so its number can be set large (like a widget's figure) while the
   * catalog keeps whole sentences. The number is the first one in the text.
   */
  const status = $derived.by(() => {
    const value = started ? counts.decided : counts.total
    const text = started
      ? t('summary.progress', { done: counts.decided, total: counts.total })
      : t('summary.siftReady', { n: counts.total })
    const figure = l().num(value)
    const i = text.indexOf(figure)
    if (i < 0) return { before: text, figure: '', after: '' }
    return { before: text.slice(0, i), figure, after: text.slice(i + figure.length) }
  })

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
      <h2 class="tile-title lead" id="tile-sift">{t('summary.sift')}</h2>
      <p class="tile-desc muted small">{t('summary.siftDesc')}</p>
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
      <div class="sift-foot">
        <div class="flex items-baseline justify-between gap-3">
          <!-- No whitespace between the parts: the text must read "40개", not "40 개". -->
          <span class="sift-status tnum">
            <span class="muted">{status.before}</span><span class="sift-figure">
              {status.figure}
            </span><span class="muted">{status.after}</span>
          </span>
          <!-- The whole tile is this button: its hit area stretches over the tile (::after). -->
          <button class="tile-action" onclick={onstart} disabled={counts.total === 0}>
            {started ? t('summary.continue') : t('summary.start')}
            <Icon name="chevron-right" size={16} />
          </button>
        </div>
        <!-- Shown before the first decision too, empty: the same footer in both states. -->
        <span class="meter" aria-hidden="true">
          <span style:--p={progress}></span>
        </span>
      </div>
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
      <span class="tile-desc muted small" id="tile-insights-desc">{t('summary.insightsDesc')}</span>
      <span class="heat-art" aria-hidden="true">
        {#each HEAT_ART as h, i (i)}
          <i style:--v={h.v} style:--r={h.r} style:--c={h.c}></i>
        {/each}
      </span>
    </button>

    <!-- Reserved for the opt-in comparison with other people (docs/PATTERNS.md). Not built yet:
         tapping it says so in a dialog. -->
    <button
      class="bento-tile tappable tile-compare area-compare"
      onclick={() => (soonOpen = true)}
      aria-labelledby="tile-compare"
      aria-describedby="tile-compare-desc"
      aria-haspopup="dialog"
    >
      <span class="tile-head">
        <span class="tile-title" id="tile-compare">{t('summary.compare')}</span>
        <Icon name="chevron-right" size={16} class="chevron" />
      </span>
      <span class="tile-desc muted small" id="tile-compare-desc">{t('summary.compareDesc')}</span>
      <span class="compare-art" aria-hidden="true">
        {#each COMPARE_ART as g, i (i)}
          <span class="pair" style:--i={i}>
            <i class="me" style:--h={g.me} style:--h2={g.me2}></i>
            <i class="avg" style:--h={g.avg}></i>
          </span>
        {/each}
      </span>
    </button>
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

{#if soonOpen}
  <dialog
    class="modal-surface modal-dialog"
    aria-labelledby="soon-title"
    aria-describedby="soon-note"
    {@attach modal}
    onclose={() => (soonOpen = false)}
    onclick={(e) => {
      if (e.target === e.currentTarget) soonOpen = false
    }}
  >
    <div class="modal-inner">
      <h2 id="soon-title" class="text-xl leading-tight">{t('summary.soonTitle')}</h2>
      <p id="soon-note" class="mt-2 text-md text-muted-foreground">{t('summary.soonNote')}</p>
      <div class="modal-actions">
        <Button onclick={() => (soonOpen = false)}>{t('common.ok')}</Button>
      </div>
    </div>
  </dialog>
{/if}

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
    gap: 0;
    min-height: 10rem;
    /* One padding for every tile so their titles line up (16px on phones, 20px wider). */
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
  @media (min-width: 40rem) {
    .bento-tile {
      padding: var(--space-5);
    }
  }
  .tile-sift {
    --tile-bg: var(--tile-sift);
    --tile-ink: var(--tile-sift-ink);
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
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 48px;
    margin: calc(var(--space-3) * -1) calc(var(--space-2) * -1);
    padding: 0 var(--space-2);
    font-size: var(--text-base);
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
    flex: none;
    margin-top: var(--space-half);
  }
  /* The badge goes under a long title instead of squeezing it. */
  /* One type set for every tile: title, then a muted one- or two-line description. Only the main
     tile's title is a step larger; its size already says it matters most. */
  .tile-title,
  .tile-desc {
    /* Korean wraps between words, not inside them. */
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  .tile-title {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 650;
    line-height: var(--leading-snug);
    letter-spacing: var(--tracking-snug);
  }
  .tile-title.lead {
    font-size: var(--text-xl);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }
  .tile-desc {
    margin: var(--space-1) 0 0;
    line-height: var(--leading-snug);
  }

  /* ---- 구독 정리: a mini deck, swiped in turn ---- */
  .sift-art {
    position: relative;
    flex: 1;
    min-height: 11rem;
    margin: var(--space-4) 0;
  }
  .stack {
    /* One phase: hold, lift, throw. Four phases make the loop. */
    --phase: 2.4s;
    position: absolute;
    /* The cards behind hang below the stack (up to 14% of its height, 21% when still): the
       bottom inset grows with the tile so they stay clear of the footer. */
    inset: 0.25rem 0 18%;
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
    top: var(--space-3);
    right: var(--space-3);
    display: flex;
    padding: var(--space-1);
    border-radius: 50%;
    background: color-mix(in srgb, currentColor 14%, var(--surface));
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
  /* One card's loop. Hold, then lean and lift toward where it is going (the hint), then fly off
     at the speed it was let go (linear: a thrown card does not slow down while leaving), fading
     in its last stretch. Meanwhile the card below rises into place. */
  @keyframes sift-deal {
    0% {
      transform: none;
      opacity: 1;
      z-index: 4;
    }
    14% {
      transform: none;
      opacity: 1;
      animation-timing-function: var(--ease-in-out);
    }
    19% {
      transform: translateX(calc(var(--dir) * 6%)) rotate(calc(var(--dir) * 3deg)) scale(1.03);
      opacity: 1;
      animation-timing-function: linear;
    }
    22.5% {
      transform: translateX(calc(var(--dir) * 85%)) rotate(calc(var(--dir) * 12deg)) scale(1.03);
      opacity: 1;
      animation-timing-function: linear;
    }
    24.9% {
      transform: translateX(calc(var(--dir) * 140%)) rotate(calc(var(--dir) * 18deg)) scale(1.03);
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
  /* The keep / unsubscribe mark pops in as the card leans, so the direction reads first. */
  @keyframes sift-mark {
    0%,
    14% {
      opacity: 0;
      transform: scale(0.5);
      animation-timing-function: var(--ease-out);
    }
    18%,
    24.9% {
      opacity: 1;
      transform: none;
    }
    25%,
    100% {
      opacity: 0;
      transform: scale(0.5);
    }
  }
  .sift-foot {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  /* A widget-style figure: the number large and tight, the words beside it small and muted. */
  .sift-status {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-1);
    min-width: 0;
    font-size: var(--text-md);
    font-weight: 500;
  }
  .sift-figure {
    /* Proportional digits: a lone large number looks loose in tabular widths ("1 3"). */
    font-variant-numeric: proportional-nums;
    font-size: var(--text-3xl);
    font-weight: 700;
    line-height: var(--leading-none);
    letter-spacing: var(--tracking-tight);
  }
  .meter {
    width: 100%;
    height: 6px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--tile-ink) 18%, transparent);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--tile-ink);
    /* Clipped rather than scaled, so the rounded end keeps its shape at any length. */
    clip-path: inset(0 calc((1 - var(--p)) * 100%) 0 0 round var(--radius-full));
    /* Fills from empty when the home opens: progress you can see (once, not looping). */
    animation: meter-fill 900ms var(--ease-out) 150ms backwards;
  }
  @keyframes meter-fill {
    from {
      clip-path: inset(0 100% 0 0 round var(--radius-full));
    }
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
    .pair .me,
    .meter span {
      animation: none;
    }
    .mini {
      transform: translateY(calc((3 - var(--lag)) * 7%)) scale(calc(1 - (3 - var(--lag)) * 0.07));
      z-index: calc(var(--lag) + 1);
    }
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
