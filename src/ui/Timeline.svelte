<script lang="ts">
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

  const H = 40
  const GAP = 0.2

  const n = $derived(history.counts.length)
  const max = $derived(Math.max(0, ...history.counts))
  const bars = $derived(
    history.counts.map((v, i) => ({
      x: i + GAP / 2,
      h: max > 0 && v > 0 ? Math.max(2, (v / max) * H) : 0,
      hot: v >= PASSION_MIN,
      peak: peak !== null && history.start + i === peak.month,
    })),
  )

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
      peak: { month: history.start + peakI, sec: sec[peakI] },
      short,
      long: total - short,
      bars: sec.map((v, i) => {
        const h = v > 0 ? Math.max(2, (v / top) * H) : 0
        const s = Math.min(v, shortSec[i])
        const hs = v > 0 ? (s / v) * h : 0
        return { x: i + GAP / 2, h, hs, hl: h - hs }
      }),
    }
  })
  /*
   * Vertical scale: the tallest bar's value, plus a one-hour guide when the bars are watch time
   * and the guide sits clear of both the top label and the baseline.
   */
  const scale = $derived.by(() => {
    if (time) {
      const top = Math.max(...(history.sec ?? [0]))
      const r = 3600 / top
      return {
        top: l().duration(top),
        guide:
          r <= 0.78 && r >= 0.1
            ? { y: H - r * H, frac: r, label: t('time.hours', { n: 1 }) }
            : null,
      }
    }
    if (max > 0) return { top: t('unit.watches', { n: max }), guide: null }
    return null
  })
  /** January boundaries, labelled with the year (every other year when the span is long). */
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
  <div class="plot">
    <div class="frame">
      <svg viewBox="0 0 {n} {H}" preserveAspectRatio="none" role="img" aria-label={label}>
        {#each years as y (y.i)}
          <line class="tick" x1={y.i} x2={y.i} y1="0" y2={H} />
        {/each}
        {#if scale?.guide}
          <line class="guide" x1="0" x2={n} y1={scale.guide.y} y2={scale.guide.y} />
        {/if}
        <line class="base" x1="0" x2={n} y1={H - 0.25} y2={H - 0.25} />
        {#if time}
          {#each time.bars as b, i (i)}
            {#if b.hl > 0}
              <rect class="long" x={b.x} y={H - b.hl} width={1 - GAP} height={b.hl} />
            {/if}
            {#if b.hs > 0}
              <rect class="short" x={b.x} y={H - b.h} width={1 - GAP} height={b.hs} />
            {/if}
          {/each}
        {:else}
          {#each bars as b, i (i)}
            {#if b.h > 0}
              <rect
                class:hot={b.hot}
                class:peak={b.peak}
                x={b.x}
                y={H - b.h}
                width={1 - GAP}
                height={b.h}
              />
            {/if}
          {/each}
        {/if}
      </svg>
      {#if scale}
        <div class="axis" aria-hidden="true">
          <span class="top">{scale.top}</span>
          {#if scale.guide}
            <span class="mark" style:top="{(1 - scale.guide.frac) * 100}%">
              {scale.guide.label}
            </span>
          {/if}
        </div>
      {/if}
    </div>
    <div class="years" aria-hidden="true">
      {#each years as y (y.i)}
        <span style:left="{(y.i / n) * 100}%">{y.label}</span>
      {/each}
    </div>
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
  .plot {
    position: relative;
    padding-bottom: var(--space-4);
  }
  svg {
    display: block;
    width: 100%;
    height: var(--timeline-height, 3rem);
    overflow: visible;
  }
  rect {
    fill: var(--muted, GrayText);
    opacity: 0.35;
  }
  rect.hot {
    fill: var(--accent, currentColor);
    opacity: 0.55;
  }
  rect.peak {
    fill: var(--accent, currentColor);
    opacity: 1;
  }
  rect.short {
    fill: var(--short, currentColor);
    opacity: 1;
  }
  rect.long {
    fill: var(--long, currentColor);
    opacity: 1;
  }
  .tick {
    stroke: var(--border, rgb(128 128 128 / 0.3));
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
    opacity: 0.6;
  }
  .base {
    stroke: var(--border, rgb(128 128 128 / 0.4));
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .frame {
    position: relative;
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
  }
  .guide {
    stroke: var(--muted, GrayText);
    stroke-width: 1px;
    stroke-dasharray: 3 3;
    vector-effect: non-scaling-stroke;
    opacity: 0.7;
  }
  .axis {
    position: absolute;
    inset: 0;
    font-size: var(--text-2xs);
    line-height: var(--leading-none);
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .axis span {
    position: absolute;
    left: 0;
    white-space: nowrap;
    padding: 0 var(--space-1);
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--surface, Canvas) 80%, transparent);
  }
  .axis .top {
    top: 0;
  }
  .axis .mark {
    transform: translateY(-100%);
  }
  .years {
    position: absolute;
    inset: auto 0 0 0;
    height: 1rem;
    font-size: var(--text-2xs);
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }
  .years span {
    position: absolute;
    top: 0.1rem;
    transform: translateX(-50%);
    white-space: nowrap;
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
