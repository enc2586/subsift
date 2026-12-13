<script lang="ts">
  import { t } from '../lib/i18n.svelte'

  interface Props {
    /** Monthly counts, oldest first; the last element is the current month. */
    values: number[]
    /** Number of trailing bars to emphasise (default 3 ≈ the last 90 days). */
    highlight?: number
  }

  let { values, highlight = 3 }: Props = $props()

  const H = 32
  const GAP = 0.25

  const max = $derived(Math.max(0, ...values))
  const total = $derived(values.reduce((a, b) => a + b, 0))
  const active = $derived(values.filter((v) => v > 0).length)
  const label = $derived(
    total === 0
      ? t('spark.empty', { n: values.length })
      : t('spark.label', {
          n: values.length,
          total,
          active,
          max,
          current: values.at(-1) ?? 0,
        }),
  )
  const bars = $derived(
    values.map((v, i) => {
      const h = max > 0 && v > 0 ? Math.max(2, (v / max) * H) : 0
      return { x: i + GAP / 2, h, recent: i >= values.length - highlight }
    }),
  )
</script>

<figure class="spark">
  <svg viewBox="0 0 {values.length} {H}" preserveAspectRatio="none" role="img" aria-label={label}>
    <line class="base" x1="0" x2={values.length} y1={H - 0.5} y2={H - 0.5} />
    {#each bars as b, i (i)}
      {#if b.h > 0}
        <rect class:recent={b.recent} x={b.x} y={H - b.h} width={1 - GAP} height={b.h} rx="0.12" />
      {/if}
    {/each}
  </svg>
  <figcaption aria-hidden="true">
    <span>{t('time.monthsAgo', { n: values.length })}</span>
    {#if max > 0}<span>{t('spark.max', { n: max })}</span>{/if}
    <span>{t('spark.thisMonth')}</span>
  </figcaption>
</figure>

<style>
  .spark {
    margin: 0;
    color: var(--accent, currentColor);
  }
  svg {
    display: block;
    width: 100%;
    height: var(--spark-height, 2.5rem);
    overflow: visible;
  }
  rect {
    fill: currentColor;
    opacity: 0.35;
  }
  rect.recent {
    opacity: 1;
  }
  .base {
    stroke: var(--border, currentColor);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  figcaption {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-1);
    font-size: var(--text-2xs);
    color: var(--muted, currentColor);
    font-variant-numeric: tabular-nums;
  }
</style>
