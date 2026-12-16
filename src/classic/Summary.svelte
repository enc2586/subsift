<script lang="ts">
  import AdSlot from '../ui/AdSlot.svelte'
  import type { DeckState } from '../lib/deck.svelte'
  import Icon from '../ui/Icon.svelte'
  import { l, t, tm } from '../lib/i18n.svelte'
  import Header from '../ui/Header.svelte'
  import { Button } from '$ui/primitives/button'
  import { cloudSync } from '../lib/cloud-sync.svelte'
  import { pauseWhenHidden } from '../ui/onboarding/motion.svelte'

  let {
    deck,
    onstart,
    onreimport,
    onresult,
    onsettings,
    oninsights,
    onprivacy,
  }: {
    deck: DeckState
    onstart: () => void
    onreimport: () => void
    onresult: () => void
    onsettings: () => void
    oninsights?: () => void
    onprivacy?: () => void
  } = $props()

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
      ? t('classic.summary.progress', { done: counts.decided, total: counts.total })
      : t('classic.summary.siftReady', { n: counts.total })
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

  /** The cell watched most: the heatmap's ring lands on it once the cells have filled in. */
  const HEAT_PEAK = HEAT_ART.reduce((a, b) => (b.v > a.v ? b : a))

  /**
   * 다른 사람과 비교: other people drop in one by one and stack into a bell curve, then "me" lands
   * a little right of the average. Lower layers fall first (in a scrambled column order) so every
   * stack grows from the floor.
   */
  const DROP_COUNTS = [1, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 1]
  const DROP_AVG_COL = 6
  const DROP_ME_COL = 9
  /** Milliseconds between two drops. */
  const DROP_STEP = 30
  const DROP_ART = DROP_COUNTS.flatMap((n, c) =>
    Array.from({ length: n }, (_, k) => ({ c, k, order: k + ((c * 7 + k * 3) % 5) * 0.32 })),
  )
    .sort((a, b) => a.order - b.order)
    .map((b, i) => ({ c: b.c, k: b.k, d: i * DROP_STEP }))
  const DROP_ME = {
    c: DROP_ME_COL,
    k: DROP_COUNTS[DROP_ME_COL],
    d: DROP_ART.length * DROP_STEP + 350,
  }
</script>

<main class="screen">
  <Header title="Subsift" />

  <div class="bento" {@attach pauseWhenHidden}>
    <section class="bento-tile tappable tile-sift area-sift" aria-labelledby="tile-sift">
      <h2 class="tile-title lead" id="tile-sift">{t('summary.sift')}</h2>
      <p class="tile-desc muted small">{t('classic.summary.siftDesc')}</p>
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
      <span class="tile-desc muted small" id="tile-insights-desc">
        {t('classic.summary.insightsDesc')}
      </span>
      <span class="heat-art" aria-hidden="true">
        {#each HEAT_ART as h, i (i)}
          <i style:--v={h.v} style:--r={h.r} style:--c={h.c}></i>
        {/each}
        <b class="heat-pulse" style:--r={HEAT_PEAK.r} style:--c={HEAT_PEAK.c}></b>
        <b class="heat-ring" style:--r={HEAT_PEAK.r} style:--c={HEAT_PEAK.c}></b>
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
      <span class="tile-desc muted small" id="tile-compare-desc">
        {t('classic.summary.compareDesc')}
      </span>
      <span class="drop-art" aria-hidden="true" style:--cols={DROP_COUNTS.length}>
        <span class="drop-floor"></span>
        <span class="drop-field">
          <span class="drop-avg" style:--c={DROP_AVG_COL}></span>
          {#each DROP_ART as b, i (i)}
            <i class="drop" style:--c={b.c} style:--k={b.k} style:--d="{b.d}ms"></i>
          {/each}
          <span
            class="drop-ripple"
            style:--c={DROP_ME.c}
            style:--k={DROP_ME.k}
            style:--d="{DROP_ME.d}ms"
          ></span>
          <i class="drop me" style:--c={DROP_ME.c} style:--k={DROP_ME.k} style:--d="{DROP_ME.d}ms"
          ></i>
        </span>
      </span>
    </button>
  </div>

  {#if cloudSync.running || cloudSync.status}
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
        {t('summary.importOther')}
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

  /* ---- 내 시청 통계: the cells tally up column by column, then a ring lands on the peak ---- */
  .heat-art {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: var(--space-1);
    margin-top: auto;
    padding-top: var(--space-3);
  }
  .heat-art > * {
    /* Placed explicitly so the ring and pulse share the peak cell instead of taking new ones. */
    grid-row: calc(var(--r) + 1);
    grid-column: calc(var(--c) + 1);
    border-radius: var(--radius-2xs);
  }
  .heat-art i {
    aspect-ratio: 1;
    background: color-mix(in oklab, var(--tile-ink) calc(8% + var(--v) * 85%), var(--surface));
    opacity: 0.18;
    transform: scale(0.55);
    animation: heat-tally 7s var(--ease-out) infinite;
    /* Time runs left to right: one column after another. */
    animation-delay: calc(var(--c) * 70ms + var(--r) * 25ms);
  }
  @keyframes heat-tally {
    0% {
      opacity: 0.18;
      transform: scale(0.55);
    }
    8%,
    82% {
      opacity: 1;
      transform: none;
      animation-timing-function: var(--ease-in-out);
    }
    92%,
    100% {
      opacity: 0.18;
      transform: scale(0.55);
    }
  }
  .heat-ring {
    box-shadow: 0 0 0 2px var(--tile-ink);
    opacity: 0;
    animation: heat-ring 7s var(--ease-out) infinite;
  }
  @keyframes heat-ring {
    0%,
    20% {
      opacity: 0;
      transform: scale(1.8);
    }
    26%,
    78% {
      opacity: 1;
      transform: none;
      animation-timing-function: var(--ease-in-out);
    }
    84%,
    100% {
      opacity: 0;
      transform: none;
    }
  }
  .heat-pulse {
    background: var(--tile-ink);
    opacity: 0;
    animation: heat-pulse 7s var(--ease-out) infinite;
  }
  @keyframes heat-pulse {
    0%,
    25% {
      opacity: 0;
      transform: none;
    }
    26% {
      opacity: 0.45;
      transform: none;
    }
    40%,
    100% {
      opacity: 0;
      transform: scale(2.6);
    }
  }

  /* ---- 다른 사람과 비교: everyone drops into a distribution, then I land ---- */
  .drop-art {
    position: relative;
    height: 4rem;
    margin-top: auto;
    padding-top: var(--space-3);
    box-sizing: content-box;
  }
  .drop-floor,
  .drop-field {
    position: absolute;
    inset: var(--space-3) 0 0;
  }
  .drop-floor {
    top: auto;
    height: 1px;
    background: color-mix(in srgb, var(--tile-ink) 22%, var(--border));
  }
  /* The whole set fades out together; each ball resets above its column while it is hidden. One
     loop is 8s: drops over the first ~1.8s, hold, fade 6.1–6.5s, empty until the loop restarts.
     The last ball's delay (~1.4s) has to fit in that empty stretch. */
  .drop-field {
    animation: drop-field 8s var(--ease-out) infinite;
  }
  @keyframes drop-field {
    0%,
    76% {
      opacity: 1;
    }
    81%,
    100% {
      opacity: 0;
    }
  }
  .drop,
  .drop-ripple {
    position: absolute;
    left: calc((var(--c) + 0.5) / var(--cols) * 100%);
    bottom: calc(var(--k) * 0.625rem + 2px);
    width: 0.5rem;
    aspect-ratio: 1;
    margin-left: calc(var(--space-1) * -1);
    border-radius: 50%;
  }
  .drop {
    background: color-mix(in srgb, var(--tile-ink) 30%, var(--border-strong));
    opacity: 0;
    animation: drop-fall 8s infinite;
    animation-delay: var(--d);
  }
  .drop.me {
    background: var(--tile-ink);
    box-shadow: 0 0 0 2px var(--tile-bg);
  }
  /* Falling speeds up (gravity: easeInQuad), lands with a small bounce. */
  @keyframes drop-fall {
    0% {
      opacity: 0;
      transform: translateY(-2.25rem);
      animation-timing-function: cubic-bezier(0.11, 0, 0.5, 0);
    }
    2.5% {
      opacity: 1;
    }
    5% {
      transform: none;
      animation-timing-function: var(--ease-out);
    }
    6.5% {
      transform: translateY(calc(var(--space-half) * -1));
      animation-timing-function: var(--ease-out);
    }
    8%,
    81.5% {
      opacity: 1;
      transform: none;
    }
    81.6%,
    100% {
      opacity: 0;
      transform: translateY(-2.25rem);
    }
  }
  .drop-ripple {
    background: var(--tile-ink);
    opacity: 0;
    animation: drop-ripple 8s var(--ease-out) infinite;
    animation-delay: var(--d);
  }
  @keyframes drop-ripple {
    0%,
    4.9% {
      opacity: 0;
      transform: none;
    }
    5% {
      opacity: 0.45;
      transform: none;
    }
    20%,
    100% {
      opacity: 0;
      transform: scale(3.4);
    }
  }
  /* The average: a dashed line that rises once most people have landed. */
  .drop-avg {
    position: absolute;
    top: calc(var(--space-1) * -1);
    bottom: 0;
    left: calc((var(--c) + 0.5) / var(--cols) * 100%);
    border-left: 1.5px dashed color-mix(in srgb, var(--tile-ink) 45%, var(--border-strong));
    transform-origin: 50% 100%;
    opacity: 0;
    animation: drop-avg 8s var(--ease-out) infinite;
  }
  @keyframes drop-avg {
    0%,
    16% {
      opacity: 0;
      transform: scaleY(0);
    }
    22%,
    100% {
      opacity: 1;
      transform: none;
    }
  }

  .bento:global([data-paused]) :is(.mini, .mini-mark, .heat-art > *, .drop-field, .drop-field > *) {
    animation-play-state: paused;
  }
  @media (prefers-reduced-motion: reduce) {
    /* A still stack and still charts: the heatmap filled with its peak ringed, everyone landed. */
    .mini,
    .mini-mark,
    .heat-art > *,
    .drop-field,
    .drop-field > *,
    .meter span {
      animation: none;
    }
    .mini {
      transform: translateY(calc((3 - var(--lag)) * 7%)) scale(calc(1 - (3 - var(--lag)) * 0.07));
      z-index: calc(var(--lag) + 1);
    }
    .heat-art i,
    .heat-ring,
    .drop,
    .drop-avg {
      opacity: 1;
      transform: none;
    }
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
