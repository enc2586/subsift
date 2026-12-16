<script lang="ts">
  import { scaleBand } from 'd3-scale'
  import { Bar, Chart, Layer, Rule } from 'layerchart/svg'
  import { CLASSIC } from '../lib/design'
  import { t } from '../lib/i18n.svelte'

  interface Props {
    /** Monthly counts, oldest first; the last element is the current month. */
    values: number[]
    /** Number of trailing bars to emphasise (default 3 ≈ the last 90 days). */
    highlight?: number
  }

  let { values, highlight = 3 }: Props = $props()

  /** Shortest visible bar, in pixels, so a quiet month still shows up next to a busy one. */
  const MIN_BAR = 2
  /** A month with no watches is a small dot this tall, in pixels. */
  const DOT = 4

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
  const rows = $derived(values.map((v, i) => ({ i, v, recent: i >= values.length - highlight })))
</script>

<figure class="spark">
  <div class="spark-plot">
    <Chart
      data={rows}
      x="i"
      y="v"
      xScale={scaleBand().paddingInner(0.25).paddingOuter(0.125)}
      xDomain={rows.map((r) => r.i)}
      yDomain={[0, Math.max(1, max)]}
      padding={0}
      position="absolute"
    >
      {#snippet children({ context })}
        {@const floor = (max * MIN_BAR) / Math.max(1, context.height)}
        {@const dot = (max * DOT) / Math.max(1, context.height)}
        <Layer role="img" aria-label={label}>
          <Rule y="$bottom" class="spark-base" />
          {#each rows as r (r.i)}
            {#if r.v > 0}
              <Bar
                data={r}
                y={(d: (typeof rows)[number]) => Math.max(d.v, floor)}
                radius={CLASSIC ? 0 : 3}
                rounded={CLASSIC ? 'all' : 'top'}
                class={r.recent ? 'spark-bar spark-recent' : 'spark-bar'}
              />
            {:else if !CLASSIC && max > 0}
              <Bar data={r} y={() => dot} radius={DOT / 2} rounded="all" class="spark-zero" />
            {/if}
          {/each}
        </Layer>
      {/snippet}
    </Chart>
  </div>
  <figcaption aria-hidden="true">
    <span>{t('time.monthsAgo', { n: values.length })}</span>
    {#if max > 0}<span>{t('spark.max', { n: max })}</span>{/if}
    <span>{t('spark.thisMonth')}</span>
  </figcaption>
</figure>

<style>
  .spark {
    margin: 0;
    color: var(--blue);
  }
  .spark-plot {
    position: relative;
    height: var(--spark-height, 2.5rem);
  }
  .spark :global(.spark-bar) {
    fill: currentColor;
    opacity: 0.35;
  }
  .spark :global(.spark-recent) {
    opacity: 1;
  }
  .spark :global(.spark-zero) {
    fill: var(--line);
  }
  .spark :global(.spark-base) {
    stroke: var(--line);
    stroke-width: 2px;
  }
  figcaption {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-1);
    font-size: var(--text-2xs);
    font-weight: 600;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  /* Classic design: thinner base line, regular caption, no dots for empty months */
  :global([data-design='classic']) .spark :global(.spark-base) {
    stroke-width: 1px;
  }
  :global([data-design='classic']) figcaption {
    font-weight: inherit;
  }
</style>
