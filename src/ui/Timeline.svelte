<script lang="ts">
  import { monthLabel, PASSION_MIN } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import { count, formatDuration, shortDuration } from '../lib/format'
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
  const label = $derived(
    time
      ? `${monthLabel(history.start)}부터 월별 시청 시간(영상 길이 합계). 숏폼 ` +
          `${formatDuration(time.short)}, 롱폼 ${formatDuration(time.long)}. 가장 오래 본 달 ` +
          `${monthLabel(time.peak.month)} ${formatDuration(time.peak.sec)}.`
      : max === 0
        ? `${monthLabel(history.start)}부터 시청 기록이 없어요`
        : `${monthLabel(history.start)}부터 월별 시청. 가장 많이 본 달 ` +
          `${peak ? `${monthLabel(peak.month)} ${count(peak.count)}회` : '없음'}. ` +
          (passion
            ? `월 ${PASSION_MIN}회 이상 본 달 ${passion.months}개, 마지막 ${monthLabel(passion.to)}.`
            : `월 ${PASSION_MIN}회 이상 본 달이 없어요.`),
  )
</script>

<figure class="timeline">
  <div class="plot">
    <svg viewBox="0 0 {n} {H}" preserveAspectRatio="none" role="img" aria-label={label}>
      {#each years as y (y.i)}
        <line class="tick" x1={y.i} x2={y.i} y1="0" y2={H} />
      {/each}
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
        <span><i class="key short"></i>숏폼</span>
        <span><i class="key long"></i>롱폼</span>
        <span>최고 {monthLabel(time.peak.month)} {shortDuration(time.peak.sec)}</span>
      {:else}
        {#if peak}
          <span><i class="key peak"></i>최고 {monthLabel(peak.month)} {count(peak.count)}회</span>
        {/if}
        {#if passion}
          <span>
            <i class="key hot"></i>월 {PASSION_MIN}회↑ 마지막 {monthLabel(passion.to)}
          </span>
        {:else if max > 0}
          <span>월 {PASSION_MIN}회 넘게 본 달이 없어요</span>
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
    padding-bottom: 1rem;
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
  .years {
    position: absolute;
    inset: auto 0 0 0;
    height: 1rem;
    font-size: 0.6875rem;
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
    gap: 0.1rem 0.9rem;
    margin-top: 0.15rem;
    font-size: 0.75rem;
    color: var(--muted, GrayText);
  }
  figcaption span {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .key {
    display: inline-block;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 2px;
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
