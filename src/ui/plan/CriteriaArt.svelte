<script lang="ts">
  /**
   * A schematic timeline for one suggestion group: watches as dots on a line that ends at "now",
   * the window the rule looks at shaded, and its edge labelled with the current threshold. Not to
   * scale; it shows the shape of the rule. Dots and the window draw in once on open.
   */
  import { t } from '../../lib/i18n.svelte'
  import { INACTIVE_DAYS } from '../../lib/stats'
  import type { Thresholds } from '../../lib/stats'
  import type { Suggestion } from '../../lib/types'

  let { group, thresholds }: { group: Suggestion; thresholds: Thresholds } = $props()

  const W = 320
  const L = 16
  const R = 304
  const AXIS = 72

  interface Art {
    /** x of the window's left edge (the threshold), or null. */
    edge: number | null
    edgeLabel: string
    /** Shaded window: highlight (the rule counts these) or empty (the rule needs none here). */
    window: 'hi' | 'empty' | null
    dots: number[]
    hot: number[]
    note: string
    /** Upload ticks for 'inactive'. */
    uploads?: number[]
  }

  const year = $derived(t('crit.daysAgo', { n: 365 }))

  const art = $derived.by((): Art => {
    switch (group) {
      case 'never':
        return { edge: null, edgeLabel: '', window: null, dots: [], hot: [], note: t('crit.zero') }
      case 'stale':
        return {
          edge: 196,
          edgeLabel: t('crit.daysAgo', { n: thresholds.staleDays }),
          window: 'empty',
          dots: [36, 54, 70, 98, 120, 150, 172],
          hot: [],
          note: t('crit.noWatch'),
        }
      case 'inactive':
        return {
          edge: 196,
          edgeLabel: t('crit.daysAgo', { n: INACTIVE_DAYS }),
          window: 'empty',
          dots: [92, 160, 252],
          hot: [],
          note: '',
          uploads: [76, 92, 108, 124, 140, 156, 172],
        }
      case 'rare':
        return {
          edge: 160,
          edgeLabel: year,
          window: 'hi',
          dots: [40, 80, 116],
          hot: [212, 268],
          note: t('crit.atMost', { n: thresholds.rareMax }),
        }
      case 'neutral':
        return {
          edge: 160,
          edgeLabel: year,
          window: 'hi',
          dots: [52, 104],
          hot: [176, 198, 224, 246, 270, 292],
          note: '',
        }
      case 'frequent':
        return {
          edge: 232,
          edgeLabel: t('crit.daysAgo', { n: 90 }),
          window: 'hi',
          dots: [48, 96, 140, 176, 208],
          hot: [240, 248, 256, 264, 272, 280, 288, 296],
          note: '',
        }
    }
  })
  const lane = $derived(art.uploads ? AXIS - 8 : AXIS - 10)
</script>

<svg class="art" viewBox="0 0 {W} 100" role="presentation" aria-hidden="true">
  {#if art.edge !== null && art.window}
    <rect
      class={['window', art.window]}
      x={art.edge}
      y="22"
      width={R - art.edge}
      height={AXIS - 22}
      rx="6"
    />
  {/if}

  <line class={['axis', group === 'never' && 'dashed']} x1={L} y1={AXIS} x2={R} y2={AXIS} />
  <text class="label" x={R} y={AXIS + 18} text-anchor="end">{t('crit.now')}</text>

  {#if art.edge !== null}
    <line class="edge" x1={art.edge} y1="16" x2={art.edge} y2={AXIS + 4} />
    <text class="label strong" x={art.edge} y="11" text-anchor="middle">{art.edgeLabel}</text>
  {/if}

  {#if art.uploads}
    <text class="label" x={L} y="40">{t('crit.uploads')}</text>
    {#each art.uploads as x, i (x)}
      <line class="tick" style:--i={i} x1={x} y1="30" x2={x} y2="42" />
    {/each}
    <text class="label" x={L} y={lane + 4}>{t('crit.watches')}</text>
  {/if}

  {#each art.dots as x, i (x)}
    <circle class="dot" style:--i={i} cx={x} cy={lane} r="4" />
  {/each}
  {#each art.hot as x, i (x)}
    <circle class="dot hot" style:--i={art.dots.length + i} cx={x} cy={lane} r="4" />
  {/each}

  {#if art.note}
    <text
      class="note"
      x={art.edge === null ? W / 2 : (art.edge + R) / 2}
      y={art.edge === null ? AXIS - 14 : 44}
      text-anchor="middle"
    >
      {art.note}
    </text>
  {/if}
</svg>

<style>
  .art {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
    font-family: inherit;
  }
  .axis {
    stroke: var(--line);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .axis.dashed {
    stroke-dasharray: 2 6;
  }
  .edge {
    stroke: var(--ink-3);
    stroke-width: 1.5;
    stroke-dasharray: 3 3;
  }
  .window {
    transform-box: fill-box;
    transform-origin: right;
    animation: open 520ms var(--ease-out) both;
  }
  .window.hi {
    fill: var(--blue-soft);
  }
  .window.empty {
    fill: var(--tint);
  }
  .label {
    fill: var(--ink-3);
    font-size: var(--text-2xs);
    letter-spacing: var(--tracking-wide);
  }
  .label.strong {
    fill: var(--ink);
    font-weight: 700;
  }
  .note {
    fill: var(--ink-2);
    font-size: var(--text-xs);
    font-weight: 600;
    animation: fade 400ms 280ms ease-out both;
  }
  .dot {
    fill: var(--ink-3);
    transform-box: fill-box;
    transform-origin: center;
    animation: pop 420ms calc(120ms + var(--i) * 45ms) var(--ease-out) both;
  }
  .dot.hot {
    fill: var(--blue);
  }
  .tick {
    stroke: var(--ink-3);
    stroke-width: 2;
    stroke-linecap: round;
    animation: fade 300ms calc(80ms + var(--i) * 40ms) ease-out both;
  }
  @keyframes open {
    from {
      transform: scaleX(0.6);
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      transform: scale(0.5);
      opacity: 0;
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .window,
    .dot,
    .tick,
    .note {
      animation: fade 200ms ease-out both;
    }
  }

  /* Classic design */
  :global([data-design='classic']) .axis {
    stroke: var(--border-strong);
  }
  :global([data-design='classic']) .window.hi {
    fill: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  :global([data-design='classic']) .label.strong {
    font-weight: 600;
  }
  @media (prefers-reduced-motion: no-preference) {
    :global([data-design='classic']) .window {
      animation-name: open-classic;
    }
    :global([data-design='classic']) .dot {
      animation-name: pop-classic;
    }
  }
  @keyframes open-classic {
    from {
      transform: scaleX(0.75);
      opacity: 0;
    }
  }
  @keyframes pop-classic {
    from {
      transform: scale(0.8);
      opacity: 0;
    }
  }
</style>
