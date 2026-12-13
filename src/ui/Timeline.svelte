<script lang="ts">
  import { scaleBand } from 'd3-scale'
  import type { ScaleBand } from 'd3-scale'
  import { Html } from 'layerchart/html'
  import { Axis, Bar, Chart, Layer, Rule } from 'layerchart/svg'
  import { PASSION_MIN } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import { l, t } from '../lib/i18n.svelte'
  import type { MonthlyHistory } from '../lib/types'

  interface Props {
    /** Monthly watches (and watch time, with video lengths); the last month is the current one. */
    history: MonthlyHistory
    peak: Assessment['peak']
    passion: Assessment['passion']
    /** Show the caption with the peak and the last passionate month. */
    caption?: boolean
  }

  let { history, peak, passion, caption = true }: Props = $props()

  const GAP = 0.2
  /** Shortest visible bar, in pixels, so a quiet month still shows up next to a busy one. */
  const MIN_BAR = 2

  const n = $derived(history.counts.length)
  const max = $derived(Math.max(0, ...history.counts))

  /*
   * With video lengths (server analysis) the bars show watch time per month, stacked as
   * long-form (bottom) and Shorts (top). Without them, watch counts as before.
   */
  const time = $derived.by(() => {
    const sec = history.sec
    const shortSec = history.shortSec
    if (!sec || !shortSec || sec.length !== n || shortSec.length !== n) return null
    const top = Math.max(0, ...sec)
    if (top <= 0) return null
    let peakI = 0
    for (let i = 1; i < n; i++) if (sec[i] > sec[peakI]) peakI = i
    const short = shortSec.reduce((a, b) => a + b, 0)
    const total = sec.reduce((a, b) => a + b, 0)
    return {
      top,
      peak: { month: history.start + peakI, sec: sec[peakI] },
      short,
      long: total - short,
    }
  })

  interface Row {
    i: number
    /** Bar height: watch time in seconds with `time`, else watches. */
    v: number
    /** Watch time only: the Shorts part of `v`, stacked on top. */
    short: number
    hot: boolean
    peak: boolean
  }
  const rows = $derived<Row[]>(
    history.counts.map((count, i) => {
      if (time) {
        const v = history.sec![i]
        return { i, v, short: Math.min(v, history.shortSec![i]), hot: false, peak: false }
      }
      return {
        i,
        v: count,
        short: 0,
        hot: count >= PASSION_MIN,
        peak: peak !== null && history.start + i === peak.month,
      }
    }),
  )
  const top = $derived(time ? time.top : max)
  /*
   * Vertical scale: the tallest bar's value, plus a one-hour guide when the bars are watch time
   * and the guide sits clear of both the top label and the baseline.
   */
  const scale = $derived.by(() => {
    if (time) {
      const r = 3600 / time.top
      return {
        top: l().duration(time.top),
        guide: r <= 0.78 && r >= 0.1 ? { frac: r, label: t('time.hours', { n: 1 }) } : null,
      }
    }
    if (max > 0) return { top: t('unit.watches', { n: max }), guide: null }
    return null
  })
  /** Januaries, labelled with the year (every other year when the span is long). */
  const years = $derived.by(() => {
    const out: { i: number; label: string }[] = []
    const step = n > 96 ? 2 : 1
    for (let i = 0; i < n; i++) {
      const k = history.start + i
      if (k % 12 !== 0 || i === 0) continue
      const y = Math.floor(k / 12)
      if (y % step === 0) out.push({ i, label: `'${String(y).slice(2)}` })
    }
    return out
  })
  const label = $derived.by(() => {
    const { month, duration } = l()
    const from = month(history.start)
    if (time)
      return t('timeline.timeLabel', {
        from,
        short: duration(time.short),
        long: duration(time.long),
        peak: month(time.peak.month),
        peakTime: duration(time.peak.sec),
      })
    if (max === 0) return t('timeline.empty', { from })
    const head = t('timeline.countLabel', {
      from,
      peak: peak
        ? t('timeline.peakValue', { month: month(peak.month), n: peak.count })
        : t('tile.never'),
    })
    const tail = passion
      ? t('timeline.passionLabel', {
          min: PASSION_MIN,
          n: passion.months,
          month: month(passion.to),
        })
      : t('timeline.noPassionLabel', { min: PASSION_MIN })
    return `${head} ${tail}`
  })
</script>

<figure class="timeline">
  <div class="timeline-plot">
    <Chart
      data={rows}
      x="i"
      y="v"
      xScale={scaleBand()
        .paddingInner(GAP)
        .paddingOuter(GAP / 2)}
      xDomain={rows.map((r) => r.i)}
      yDomain={[0, Math.max(1, top)]}
      padding={{ bottom: 'auto' }}
      position="absolute"
    >
      {#snippet children({ context })}
        {@const floor = (top * MIN_BAR) / Math.max(1, context.height)}
        {@const lift = (v: number) => (v > 0 ? Math.max(v, floor) : 0)}
        {@const step = (context.xScale as ScaleBand<number>).step()}
        <Layer role="img" aria-label={label}>
          {#each years as y (y.i)}
            <!-- At the start of January: back off half the gap in front of the bar. -->
            <Rule x={y.i} xOffset={(-step * GAP) / 2} class="tl-tick" />
          {/each}
          {#if scale?.guide}
            <Rule y={3600} class="tl-guide" />
          {/if}
          <Rule y="$bottom" class="tl-base" />
          {#each rows as r (r.i)}
            {#if r.v > 0}
              {#if time}
                {@const h = lift(r.v)}
                {@const hs = (r.short / r.v) * h}
                {#if h - hs > 0}
                  <Bar data={r} y={() => h - hs} class="tl-long" />
                {/if}
                {#if hs > 0}
                  <Bar data={r} y={[() => h - hs, () => h]} class="tl-short" />
                {/if}
              {:else}
                <Bar
                  data={r}
                  y={() => lift(r.v)}
                  class={r.peak ? 'tl-bar tl-peak' : r.hot ? 'tl-bar tl-hot' : 'tl-bar'}
                />
              {/if}
            {/if}
          {/each}
          {#if years.length > 0}
            <Axis
              placement="bottom"
              ticks={years.map((y) => y.i)}
              format={(i: number) => years.find((y) => y.i === i)?.label ?? ''}
              tickMarks={false}
              tickLabelProps={{ class: 'tl-year' }}
            />
          {/if}
        </Layer>
        {#if scale}
          <Html class="tl-scale" pointerEvents={false} aria-hidden="true">
            <span class="top">{scale.top}</span>
            {#if scale.guide}
              <span class="mark" style:top="{(1 - scale.guide.frac) * 100}%">
                {scale.guide.label}
              </span>
            {/if}
          </Html>
        {/if}
      {/snippet}
    </Chart>
  </div>
  {#if caption}
    <figcaption>
      {#if time}
        <!-- The passion line counts watches, so it stays out of the watch-time chart. -->
        <span><i class="key short"></i>{t('common.shorts')}</span>
        <span><i class="key long"></i>{t('common.longForm')}</span>
        <span>
          {t('timeline.best', {
            month: l().month(time.peak.month),
            value: l().shortDuration(time.peak.sec),
          })}
        </span>
      {:else}
        {#if peak}
          <span>
            <i class="key peak"></i>{t('timeline.best', {
              month: l().month(peak.month),
              value: t('unit.watches', { n: peak.count }),
            })}
          </span>
        {/if}
        {#if passion}
          <span>
            <i class="key hot"></i>{t('timeline.passionKey', {
              min: PASSION_MIN,
              month: l().month(passion.to),
            })}
          </span>
        {:else if max > 0}
          <span>{t('timeline.noPassion', { min: PASSION_MIN })}</span>
        {/if}
      {/if}
    </figcaption>
  {/if}
</figure>

<style>
  .timeline {
    margin: 0;
  }
  /* The plot keeps its height; the year labels get the room under it. */
  .timeline-plot {
    position: relative;
    height: calc(var(--timeline-height, 3rem) + var(--space-4));
  }
  .timeline :global(.tl-bar) {
    fill: var(--muted, GrayText);
    opacity: 0.35;
  }
  .timeline :global(.tl-hot) {
    fill: var(--accent, currentColor);
    opacity: 0.55;
  }
  .timeline :global(.tl-peak) {
    fill: var(--accent, currentColor);
    opacity: 1;
  }
  .timeline :global(.tl-short) {
    fill: var(--short, currentColor);
  }
  .timeline :global(.tl-long) {
    fill: var(--long, currentColor);
  }
  .timeline :global(.tl-tick) {
    stroke: var(--border, rgb(128 128 128 / 0.3));
    stroke-width: 1px;
    opacity: 0.6;
  }
  .timeline :global(.tl-base) {
    stroke: var(--border, rgb(128 128 128 / 0.4));
    stroke-width: 1px;
  }
  .timeline :global(.tl-guide) {
    stroke: var(--muted, GrayText);
    stroke-width: 1px;
    stroke-dasharray: 3 3;
    opacity: 0.7;
  }
  .timeline :global(.tl-year) {
    font-size: var(--text-2xs);
    fill: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }
  .timeline :global(.tl-scale) {
    font-size: var(--text-2xs);
    line-height: var(--leading-none);
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }
  .timeline :global(.tl-scale span) {
    position: absolute;
    left: 0;
    white-space: nowrap;
    padding: 0 var(--space-1);
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--surface, Canvas) 80%, transparent);
  }
  .timeline :global(.tl-scale .top) {
    top: 0;
  }
  .timeline :global(.tl-scale .mark) {
    transform: translateY(-100%);
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-half) var(--space-4);
    margin-top: var(--space-half);
    font-size: var(--text-xs);
    color: var(--muted, GrayText);
  }
  figcaption span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .key {
    display: inline-block;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: var(--radius-2xs);
    background: var(--accent, currentColor);
  }
  .key.hot {
    opacity: 0.55;
  }
  .key.short {
    background: var(--short, currentColor);
  }
  .key.long {
    background: var(--long, currentColor);
  }
</style>
