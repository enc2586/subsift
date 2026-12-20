<script lang="ts">
  import { scaleBand } from 'd3-scale'
  import type { ScaleBand } from 'd3-scale'
  import { Html } from 'layerchart/html'
  import { Axis, Bar, Chart, Layer, Rule } from 'layerchart/svg'
  import { Badge } from '$ui/primitives/badge'
  import Icon from './Icon.svelte'
  import { PASSION_MIN } from '../lib/assess'
  import { CLASSIC } from '../lib/design'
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
    /**
     * Detail view: the busiest month gets a gold chip with its value above the bar and the month
     * written inside the bar; the caption keeps only the colour key.
     */
    callout?: boolean
  }

  let { history, peak, passion, caption = true, callout = false }: Props = $props()

  const GAP = 0.2
  /** Shortest visible bar, in pixels, so a quiet month still shows up next to a busy one. */
  const MIN_BAR = 2
  /** A month with no watches is a small dot this tall, in pixels. */
  const DOT = 4
  /** Rounded bar tops: --radius-2xs, as docs/DESIGN.md "차트" asks. */
  const RADIUS = 3
  /*
   * Room under the plot for the year labels (--space-4). A fixed number, not 'auto': measuring
   * the labels inside the detail dialog never settles and the chart is never drawn.
   */
  const AXIS_ROOM = 16
  /** Room above the plot for the busiest month's chip (--space-8). */
  const CHIP_ROOM = 32

  const n = $derived(history.counts.length)
  const max = $derived(Math.max(0, ...history.counts))

  /*
   * With video lengths (hosted lookups) the bars show watch time per month, stacked as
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
  /** The busiest month, for the chip and the month inside its bar. */
  const mark = $derived.by(() => {
    if (!callout) return null
    const m = time ? time.peak.month : peak?.month
    if (m === undefined) return null
    const i = m - history.start
    if (!rows[i] || rows[i].v <= 0) return null
    return {
      i,
      value: time ? l().shortDuration(time.peak.sec) : t('unit.watches', { n: peak?.count ?? 0 }),
      month: l().monthName(m),
    }
  })
  /*
   * The chip is centred on the bar and only slides sideways when it would stick out further
   * than the padding around the plot (1rem), which only happens at the very ends.
   */
  const SLACK = 16
  let chipW = $state(0)
  function chipLeft(centre: number, width: number): number {
    return Math.min(Math.max(centre - chipW / 2, -SLACK), width - chipW + SLACK)
  }
  /*
   * The month inside the bar runs across when it fits the bar's width and up the bar when it
   * does not. It turns with a transform, so the measured size stays the horizontal one.
   */
  let monthW = $state(0)
  let monthH = $state(0)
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
    return callout ? head : `${head} ${tail}`
  })
</script>

<figure class="timeline">
  <div class="timeline-plot" class:callout={!!mark}>
    <Chart
      data={rows}
      x="i"
      y="v"
      xScale={scaleBand()
        .paddingInner(GAP)
        .paddingOuter(GAP / 2)}
      xDomain={rows.map((r) => r.i)}
      yDomain={[0, Math.max(1, top)]}
      padding={{ bottom: years.length > 0 ? AXIS_ROOM : 0, top: mark ? CHIP_ROOM : 0 }}
      position="absolute"
    >
      {#snippet children({ context })}
        {@const floor = (top * MIN_BAR) / Math.max(1, context.height)}
        {@const lift = (v: number) => (v > 0 ? Math.max(v, floor) : 0)}
        {@const dot = (top * DOT) / Math.max(1, context.height)}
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
            {#if r.v <= 0}
              {#if !CLASSIC && top > 0}
                <Bar data={r} y={() => dot} radius={DOT / 2} rounded="all" class="tl-zero" />
              {/if}
            {:else}
              {#if time}
                {@const h = lift(r.v)}
                {@const hs = (r.short / r.v) * h}
                {#if h - hs > 0}
                  <Bar
                    data={r}
                    y={() => h - hs}
                    radius={RADIUS}
                    rounded={hs > 0 ? 'none' : 'top'}
                    class="tl-long"
                  />
                {/if}
                {#if hs > 0}
                  <!-- The top segment carries the rounding, no deeper than it is tall. -->
                  {@const px = (hs / top) * context.height}
                  <Bar
                    data={r}
                    y={[() => h - hs, () => h]}
                    radius={Math.min(RADIUS, px)}
                    rounded="top"
                    class="tl-short"
                  />
                {/if}
              {:else}
                <Bar
                  data={r}
                  y={() => lift(r.v)}
                  radius={RADIUS}
                  rounded="top"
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
        {#if mark}
          {@const bw = (context.xScale as ScaleBand<number>).bandwidth()}
          {@const centre = ((context.xScale as ScaleBand<number>)(mark.i) ?? 0) + bw / 2}
          {@const barTop = context.yScale(lift(rows[mark.i].v)) as number}
          {@const upright = monthW > bw - 4}
          {@const fits = context.height - barTop >= (upright ? monthW : monthH) + 8}
          <Html class="tl-mark" pointerEvents={false} aria-hidden="true">
            <span
              class="tl-chip"
              bind:clientWidth={chipW}
              style:left="{chipLeft(centre, context.width)}px"
              style:top="{barTop - 4}px"
            >
              <Badge variant="gold"><Icon name="crown" size={12} />{mark.value}</Badge>
            </span>
            <span
              class="tl-month"
              class:hidden={!fits}
              bind:clientWidth={monthW}
              bind:clientHeight={monthH}
              style:left="{centre}px"
              style:top="{barTop + 4}px"
              style:transform={upright
                ? `translateX(-50%) translateY(${(monthW - monthH) / 2}px) rotate(-90deg)`
                : null}
            >
              {mark.month}
            </span>
          </Html>
        {/if}
        {#if scale}
          <Html class="tl-scale" pointerEvents={false} aria-hidden="true">
            <!-- With the chip the top value would say the same number twice. -->
            {#if !mark}<span class="top">{scale.top}</span>{/if}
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
  {#if caption && (time || !callout)}
    <figcaption>
      {#if time}
        <!-- The passion line counts watches, so it stays out of the watch-time chart. -->
        <span><i class="key short"></i>{t('common.shorts')}</span>
        <span><i class="key long"></i>{t('common.longForm')}</span>
        {#if !callout}
          <span>
            {t('timeline.best', {
              month: l().month(time.peak.month),
              value: l().shortDuration(time.peak.sec),
            })}
          </span>
        {/if}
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
  .timeline-plot.callout {
    height: calc(var(--timeline-height, 3rem) + var(--space-4) + var(--space-8));
  }
  .timeline :global(.tl-chip) {
    position: absolute;
    display: flex;
    transform: translateY(-100%);
    font-variant-numeric: tabular-nums;
  }
  /* Hangs from the top of the busiest bar, inside it. */
  .timeline :global(.tl-month) {
    position: absolute;
    transform: translateX(-50%);
    font-size: var(--text-2xs);
    line-height: var(--leading-none);
    font-weight: 800;
    white-space: nowrap;
    color: var(--on-color);
  }
  .timeline :global(.tl-month.hidden) {
    visibility: hidden;
  }
  .timeline :global(.tl-bar) {
    fill: var(--blue);
    opacity: 0.45;
  }
  .timeline :global(.tl-hot) {
    fill: var(--blue);
    opacity: 0.75;
  }
  .timeline :global(.tl-peak) {
    fill: var(--blue);
    opacity: 1;
  }
  .timeline :global(.tl-zero) {
    fill: var(--line);
  }
  .timeline :global(.tl-short) {
    fill: var(--orange);
  }
  .timeline :global(.tl-long) {
    fill: var(--blue);
  }
  .timeline :global(.tl-tick) {
    stroke: var(--line);
    stroke-width: 2px;
    opacity: 0.6;
  }
  .timeline :global(.tl-base) {
    stroke: var(--line);
    stroke-width: 2px;
  }
  .timeline :global(.tl-guide) {
    stroke: var(--muted);
    stroke-width: 1px;
    stroke-dasharray: 3 3;
    opacity: 0.7;
  }
  /* No outline: LayerChart's default is pure black in dark mode, and nothing is behind these. */
  .timeline :global(.tl-year) {
    font-size: var(--text-2xs);
    fill: var(--muted);
    stroke: none;
    font-variant-numeric: tabular-nums;
  }
  .timeline :global(.tl-scale) {
    font-size: var(--text-2xs);
    line-height: var(--leading-none);
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .timeline :global(.tl-scale span) {
    position: absolute;
    left: 0;
    white-space: nowrap;
    padding: 0 var(--space-1);
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--surface) 80%, transparent);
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
    font-weight: 600;
    color: var(--muted);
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
    background: var(--blue);
  }
  .key.hot {
    opacity: 0.75;
  }
  .key.short {
    background: var(--orange);
  }
  .key.long {
    background: var(--blue);
  }

  /* Classic design: muted bars, thinner lines, no dots for empty months */
  :global([data-design='classic']) .timeline :global(.tl-month) {
    font-weight: 600;
    color: var(--accent-fg);
  }
  :global([data-design='classic']) .timeline :global(.tl-bar) {
    fill: var(--muted);
    opacity: 0.35;
  }
  :global([data-design='classic']) .timeline :global(.tl-hot) {
    opacity: 0.55;
  }
  :global([data-design='classic']) .timeline :global(.tl-short) {
    fill: var(--short);
  }
  :global([data-design='classic']) .key.short {
    background: var(--short);
  }
  :global([data-design='classic']) .timeline :global(.tl-tick),
  :global([data-design='classic']) .timeline :global(.tl-base) {
    stroke-width: 1px;
  }
  :global([data-design='classic']) figcaption {
    font-weight: inherit;
  }
  :global([data-design='classic']) .key.hot {
    opacity: 0.55;
  }
</style>
