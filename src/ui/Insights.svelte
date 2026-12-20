<script lang="ts">
  import { scaleBand } from 'd3-scale'
  import type { ScaleBand, ScaleLinear } from 'd3-scale'
  import { Axis, Bar, Chart, Layer, Rect, Rule, Text } from 'layerchart/svg'
  import Avatar from './unsub/Avatar.svelte'
  import AdSlot from './AdSlot.svelte'
  import Cherry from './Cherry.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Icon from './Icon.svelte'
  import Roll from './Roll.svelte'
  import { onMount } from 'svelte'
  import { loadEvents } from '../lib/db'
  import type { ImportMeta } from '../lib/db'
  import { computeInsights, LATE_NIGHT_END_HOUR } from '../lib/insights'
  import type { ChannelCount, Insights } from '../lib/insights'
  import { count, pct, ymd } from '../lib/format'
  import { formatLean, LEAN_KEY } from '../lib/format-split'
  import { CLASSIC } from '../lib/design'
  import { errorText, l, locale, t } from '../lib/i18n.svelte'
  import { kick, play } from '../lib/motion'
  import type { ChannelReport, FormatCounts } from '../lib/types'
  import Header from './Header.svelte'
  import { Badge } from '$ui/primitives/badge'
  import { Card } from '$ui/primitives/card'

  interface Props {
    /** Subscribed channels (for names and the subscribed flag). */
    channels: ChannelReport[]
    meta: ImportMeta
    onback: () => void
  }

  let { channels, meta, onback }: Props = $props()

  let ins = $state.raw<Insights | null>(null)
  let loading = $state(true)
  let error = $state('')

  onMount(() => {
    void (async () => {
      try {
        const events = await loadEvents()
        ins = computeInsights(events, channels, {
          tzOffsetMinutes: -new Date().getTimezoneOffset(),
          videoDurations: meta.videoDurations,
        })
      } catch (e) {
        error = errorText(e)
      } finally {
        loading = false
      }
    })()
  })

  /** Monday first. 2024-01-01 was a Monday. */
  const weekday = (wd: number, width: 'short' | 'long' = 'short') =>
    l().date(Date.UTC(2024, 0, 1 + wd), { weekday: width, timeZone: 'UTC' })
  const day = (s: string) =>
    locale() === 'ko'
      ? s.replaceAll('-', '. ')
      : l().date(Date.parse(`${s}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' })
  const hourLabel = (h: number) => t('insights.hour', { h: String(h) })
  /** "밤 11시" / "11 PM": the hour in words, for the headline. */
  function timeLabel(hour: number): string {
    const h = String(hour % 12 || 12)
    if (hour === 0) return t('insights.timeMidnight', { h })
    if (hour < 6) return t('insights.timeDawn', { h })
    if (hour < 12) return t('insights.timeMorning', { h })
    if (hour < 18) return t('insights.timeAfternoon', { h })
    if (hour < 21) return t('insights.timeEvening', { h })
    return t('insights.timeNight', { h })
  }
  /** The unit alone ("회", "days"): the count is drawn separately, by <Roll>. */
  const unitOf = (text: string) => text.replace(/^[\d.,\s]+/, '')
  const cellTip = (wd: number, h: number, n: number) =>
    t('insights.cell', { day: weekday(wd, 'long'), hour: hourLabel(h), n })
  const monthKey = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1
  const monthLabel = (m: string) => l().month(monthKey(m))
  const monthTipOf = (m: Insights['monthly'][number]) =>
    t('insights.monthTip', {
      month: monthLabel(m.month),
      n: m.watches,
      subs: pct(m.watches ? m.subscribedWatches / m.watches : 0),
      channels: m.channels,
      newChannels: m.newChannels,
    })

  /** Text shown under a chart for the mark the user pointed at or tapped. */
  let heatTip = $state('')
  let monthTip = $state('')
  let monthPicked = $state('')

  const HOURS = Array.from({ length: 24 }, (_, h) => h)
  const WEEKDAYS = Array.from({ length: 7 }, (_, wd) => wd)
  const HEAT_LEVELS = [0, 1, 2, 3, 4]

  /** Five steps of grape, as the board bins them. */
  function heatLevel(n: number, max: number): number {
    const r = n / max
    return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.3 ? 2 : r > 0.12 ? 1 : 0
  }

  const heatMax = $derived(ins ? Math.max(1, ...ins.heatmap.flat()) : 1)
  const monthMax = $derived(ins ? Math.max(1, ...ins.monthly.map((m) => m.watches)) : 1)
  const monthPeak = $derived(ins ? ins.monthly.findIndex((m) => m.watches === monthMax) : 0)
  const peak = $derived.by(() => {
    if (!ins) return null
    let best = { wd: 0, h: 0, n: -1 }
    ins.heatmap.forEach((row, wd) =>
      row.forEach((n, h) => {
        if (n > best.n) best = { wd, h, n }
      }),
    )
    return best
  })
  /** Classic's headline: the busiest hour and the busiest weekday, each on its own. */
  const peakHour = $derived(ins ? ins.byHour.indexOf(Math.max(...ins.byHour)) : 0)
  const peakWeekday = $derived(ins ? ins.byWeekday.indexOf(Math.max(...ins.byWeekday)) : 0)
  const topMax = $derived(ins?.topChannels365d[0]?.watches ?? 1)
  const unsubMax = $derived(ins?.unsubscribedTop365d[0]?.watches ?? 1)
  /** Gold in the middle, silver and bronze on the sides. */
  const podium = $derived(
    ins
      ? ([1, 0, 2] as const)
          .map((i) => ({ c: ins!.topChannels365d[i], rank: i + 1 }))
          .filter((p): p is { c: ChannelCount; rank: number } => !!p.c)
      : [],
  )
  /** The year-time card needs video lengths; without them the re-watch rate takes its place. */
  const hasHours = $derived(!!ins?.durations)
  const yearHours = $derived(ins?.durations ? Math.round(ins.durations.watchSec365d / 3600) : 0)
  const hasFormats = $derived(!!ins && ins.formats.all.short + ins.formats.all.long > 0)

  const name = (c: ChannelCount) => c.title ?? t('insights.noName')
  const channelUrl = (id: string) => `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  const period = $derived(
    ins
      ? `${ymd(ins.firstAt)} ~ ${ymd(ins.lastAt)} · ${t('unit.days', { n: ins.days })} · ${t('insights.includesAll')}`
      : '',
  )

  /**
   * Plays `run` once when the block first scrolls into view. Until then the block carries
   * `.wait`, which hides what `run` will animate in. Without IntersectionObserver it just runs.
   */
  function reveal(run: (node: HTMLElement) => void) {
    return (node: HTMLElement) => {
      const go = () => {
        node.classList.remove('wait')
        // The chart draws its marks a frame after mounting.
        requestAnimationFrame(() => run(node))
      }
      if (typeof IntersectionObserver === 'undefined') {
        go()
        return
      }
      const io = new IntersectionObserver(
        ([e]) => {
          if (!e?.isIntersecting) return
          io.disconnect()
          go()
        },
        { threshold: 0.25 },
      )
      io.observe(node)
      return () => io.disconnect()
    }
  }

  const grow = (from: 'scaleY' | 'scaleX', el: Element, delay: number) =>
    play(el, [{ transform: `${from}(0)` }, { transform: 'none' }], 'fill', {
      delay,
      fill: 'backwards',
    })

  const playStreak = (node: HTMLElement) => {
    node.querySelectorAll('.pill.on').forEach((el, i) =>
      play(
        el,
        [
          { opacity: 0.2, transform: 'scaleY(0.4)' },
          { opacity: 1, transform: 'none' },
        ],
        'pop',
        { delay: 380 + i * 70, fill: 'backwards' },
      ),
    )
    const flame = node.querySelector<HTMLElement>('.flame')
    if (flame)
      setTimeout(() => void kick('pop', 0.15, (v) => (flame.style.scale = String(1 + v))), 640)
  }
  const playHeat = (node: HTMLElement) => {
    node.querySelectorAll('.cell').forEach((el, i) =>
      play(el, [{ opacity: 0 }, { opacity: 1 }], 'fill', {
        delay: (i % 24) * 12,
        fill: 'backwards',
      }),
    )
  }
  const playMonths = (node: HTMLElement) => {
    node.querySelectorAll('.ins-bar').forEach((el, i) => grow('scaleY', el, i * 18))
    node
      .querySelectorAll('.ins-val')
      .forEach((el) =>
        play(el, [{ opacity: 0 }, { opacity: 1 }], 'fill', { delay: 320, fill: 'backwards' }),
      )
  }
  const playPodium = (node: HTMLElement) => {
    node.querySelectorAll('.pod .channel-avatar').forEach((el, i) =>
      play(
        el,
        [
          { transform: 'translateY(-14px)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        'hop',
        { delay: [120, 0, 220][i] ?? 0, fill: 'backwards' },
      ),
    )
  }
  const playMeters = (node: HTMLElement) => {
    node.querySelectorAll('.meter > i').forEach((el, i) => grow('scaleX', el, 200 + i * 40))
  }
  const playSplit = (node: HTMLElement) => {
    node.querySelectorAll('.seg').forEach((el, i) => grow('scaleX', el, i * 60))
  }

  const unknown = (total: number, f: FormatCounts) => total - f.short - f.long

  /** Section headings and the cards under them. */
  const H2 = CLASSIC ? undefined : 'font-display text-22 leading-snug'
  const BLOCK = CLASSIC ? 'block p-5' : 'block p-4'
</script>

{#snippet rankRow(c: ChannelCount, max: number, rank?: number)}
  <li class="grid-row">
    {#if rank}<span class="rank-n tnum font-display">{rank}</span>{/if}
    <Avatar id={c.channelId} title={name(c)} size="2rem" />
    <div class="rank-main">
      <div class="rank-line">
        <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">{name(c)}</a>
        {#if !c.subscribed}<Badge>{t('insights.notSubscribed')}</Badge>{/if}
      </div>
      <span class="meter" aria-hidden="true">
        <i style:width="{Math.max(2, (c.watches / max) * 100)}%"></i>
      </span>
    </div>
    <span class="rank-count tnum">{t('unit.watches', { n: c.watches })}</span>
  </li>
{/snippet}

<!-- Classic: name and count on one line, a thin proportion rule under it. -->
{#snippet classicRankRow(c: ChannelCount, max: number, badge: boolean)}
  <li class:has-badge={badge && !c.subscribed}>
    <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
      {name(c)}
    </a>
    {#if badge && !c.subscribed}<Badge>{t('insights.notSubscribed')}</Badge>{/if}
    <span class="n tnum">{t('unit.watches', { n: c.watches })}</span>
    <span class="share" style:--w={c.watches / max}></span>
  </li>
{/snippet}

{#snippet notice(text: string, face: 'base' | 'surprised', tone = 'muted')}
  {#if CLASSIC}
    <p class={tone}>{text}</p>
  {:else}
    <div class="empty enter">
      <Cherry size={96} {face} blinking={face === 'base'} />
      <p class={tone}>{text}</p>
    </div>
  {/if}
{/snippet}

{#snippet when(ins: Insights)}
  <section class="section gap-3">
    <h2 class={H2}>{t('insights.when')}</h2>
    <Card class={BLOCK}>
      {#if CLASSIC && peak}
        <p class="muted lead">
          {t('classic.insights.peak', {
            day: weekday(peakWeekday, 'long'),
            hour: hourLabel(peakHour),
          })}
        </p>
      {/if}
      <div class={CLASSIC ? 'heat' : 'heat wait'} {@attach !CLASSIC && reveal(playHeat)}>
        <Chart
          xScale={scaleBand().paddingInner(0.1).paddingOuter(0)}
          yScale={scaleBand()
            .paddingInner(CLASSIC ? 0.1 : 0.12)
            .paddingOuter(0)}
          xDomain={HOURS}
          yDomain={WEEKDAYS}
          padding={CLASSIC ? { top: 'auto', left: 'auto' } : { bottom: 24, left: 28 }}
        >
          {#snippet children({ context })}
            {@const xs = context.xScale as ScaleBand<number>}
            {@const ys = context.yScale as ScaleBand<number>}
            <Layer role="img" aria-label={t('insights.heatLabel')}>
              <Axis
                placement={CLASSIC ? 'top' : 'bottom'}
                scale={xs}
                ticks={HOURS.filter((h) => h % 6 === 0)}
                format={CLASSIC ? undefined : hourLabel}
                tickMarks={false}
                rule={false}
                tickLabelProps={{ class: 'ins-tick' }}
              />
              <Axis
                placement="left"
                scale={ys}
                ticks={WEEKDAYS}
                format={(wd: number) => weekday(wd)}
                tickMarks={false}
                rule={false}
                tickLabelProps={{ class: 'ins-tick' }}
              />
              {#each ins.heatmap as row, wd (wd)}
                {#each row as n, h (h)}
                  {#if CLASSIC || !(peak && peak.wd === wd && peak.h === h)}
                    <Rect
                      x={xs(h)}
                      y={ys(wd)}
                      width={xs.bandwidth()}
                      height={ys.bandwidth()}
                      class={CLASSIC ? 'cell' : `cell l${heatLevel(n, heatMax)}`}
                      style={CLASSIC ? `--v: ${n / heatMax}` : undefined}
                      aria-label={cellTip(wd, h, n)}
                      onpointerenter={() => (heatTip = cellTip(wd, h, n))}
                      onclick={() => (heatTip = cellTip(wd, h, n))}
                    />
                  {/if}
                {/each}
              {/each}
              <!-- The busiest cell last, so its ink outline sits on top of its neighbours. -->
              {#if peak && !CLASSIC}
                <Rect
                  x={xs(peak.h)}
                  y={ys(peak.wd)}
                  width={xs.bandwidth()}
                  height={ys.bandwidth()}
                  class="cell peak l{heatLevel(peak.n, heatMax)}"
                  aria-label={cellTip(peak.wd, peak.h, peak.n)}
                  onpointerenter={() => (heatTip = cellTip(peak.wd, peak.h, peak.n))}
                  onclick={() => (heatTip = cellTip(peak.wd, peak.h, peak.n))}
                />
              {/if}
            </Layer>
          {/snippet}
        </Chart>
      </div>
      <div class="legend" aria-hidden="true">
        <span>{t('insights.less')}</span>
        {#if CLASSIC}
          {#each [0, 0.25, 0.5, 0.75, 1] as v (v)}<i style:--v={v}></i>{/each}
        {:else}
          <span class="scale">
            {#each HEAT_LEVELS as v (v)}<i style:background="var(--heat-{v})"></i>{/each}
          </span>
        {/if}
        <span>{t('insights.more', { n: heatMax })}</span>
      </div>
      <p class="tip" aria-live="polite">{heatTip || t('insights.heatHint')}</p>
    </Card>
  </section>
{/snippet}

{#snippet monthly(ins: Insights)}
  <section class="section gap-3">
    <h2 class={H2}>{t('insights.monthly')}</h2>
    <Card class={BLOCK}>
      <div class={CLASSIC ? 'bars' : 'bars wait'} {@attach !CLASSIC && reveal(playMonths)}>
        <Chart
          data={ins.monthly}
          x="month"
          y="watches"
          xScale={scaleBand()
            .paddingInner(0.2)
            .paddingOuter(CLASSIC ? 0.1 : 0)}
          xDomain={ins.monthly.map((m) => m.month)}
          yDomain={[0, monthMax]}
          padding={CLASSIC ? undefined : { top: 24, bottom: 24 }}
        >
          {#snippet children({ context })}
            {@const xs = context.xScale as ScaleBand<string>}
            {@const ys = context.yScale as ScaleLinear<number, number>}
            {@const edge =
              monthPeak < 2 ? 'start' : monthPeak > ins.monthly.length - 3 ? 'end' : 'middle'}
            {@const pm = ins.monthly[monthPeak]}
            <Layer role="img" aria-label={t('insights.monthlyLabel')}>
              <Rule y="$bottom" class="ins-base" />
              {#if !CLASSIC}
                <Axis
                  placement="bottom"
                  scale={xs}
                  ticks={ins.monthly.map((m) => m.month).filter((_, i) => i % 6 === 0)}
                  format={(m: string) => l().monthShort(monthKey(m))}
                  tickMarks={false}
                  rule={false}
                  tickLabelProps={{ class: 'ins-tick' }}
                />
              {/if}
              {#each ins.monthly as m, i (m.month)}
                <!-- radius 6 = --radius-xs (classic: 3 = --radius-2xs) -->
                <Bar
                  data={m}
                  y={() => m.watches}
                  radius={CLASSIC ? 3 : 6}
                  rounded="top"
                  class={CLASSIC
                    ? 'ins-bar'
                    : ['ins-bar', i === monthPeak && 'peak', m.month === monthPicked && 'picked']}
                />
              {/each}
              {#if pm && !CLASSIC}
                <Text
                  value={t('unit.watches', { n: pm.watches })}
                  x={(xs(pm.month) ?? 0) +
                    (edge === 'start' ? 0 : edge === 'end' ? xs.bandwidth() : xs.bandwidth() / 2)}
                  y={ys(pm.watches) - 6}
                  textAnchor={edge}
                  verticalAnchor="end"
                  class="ins-val"
                />
              {/if}
              <!-- Full-height columns on top, so a thin bar is still easy to tap. -->
              {#each ins.monthly as m (m.month)}
                <Bar
                  data={m}
                  y={() => monthMax}
                  class="ins-hit"
                  aria-label="{monthLabel(m.month)} {t('unit.watches', { n: m.watches })}"
                  onpointerenter={() => ((monthTip = monthTipOf(m)), (monthPicked = m.month))}
                  onclick={() => ((monthTip = monthTipOf(m)), (monthPicked = m.month))}
                />
              {/each}
            </Layer>
          {/snippet}
        </Chart>
      </div>
      {#if CLASSIC}
        <div class="axis muted">
          <span>{monthLabel(ins.monthly[0].month)}</span>
          <span>{t('classic.insights.max', { n: monthMax })}</span>
          <span>{monthLabel(ins.monthly[ins.monthly.length - 1].month)}</span>
        </div>
      {/if}
      <p class="tip" aria-live="polite">{monthTip || t('insights.barHint')}</p>
      <details>
        <summary>
          {t('insights.asTable')}
          <Icon name="chevron-down" size={16} class="chev" />
        </summary>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('insights.colMonth')}</th><th>{t('insights.colWatches')}</th><th>
                  {t('insights.colSubs')}
                </th><th>{t('insights.colChannels')}</th><th>{t('insights.colNew')}</th>
                {#if hasFormats}<th>
                    {t('common.shorts')}
                  </th><th>
                    {t('common.longForm')}
                  </th>{/if}
              </tr>
            </thead>
            <tbody>
              {#each ins.monthly as m, i (m.month)}
                <tr>
                  <td>{m.month}</td>
                  <td>{count(m.watches)}</td>
                  <td>{pct(m.watches ? m.subscribedWatches / m.watches : 0)}</td>
                  <td>{count(m.channels)}</td>
                  <td>{count(m.newChannels)}</td>
                  {#if hasFormats}
                    <td>{count(ins.formatsByMonth[i].short)}</td>
                    <td>{count(ins.formatsByMonth[i].long)}</td>
                  {/if}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </details>
    </Card>
  </section>
{/snippet}

{#snippet topChannels(ins: Insights)}
  <section class="section gap-3">
    <h2 class={H2}>{t('insights.topChannels')}</h2>
    {#if CLASSIC}
      <ol class="list ranking">
        {#each ins.topChannels365d as c (c.channelId)}
          {@render classicRankRow(c, topMax, true)}
        {/each}
      </ol>
    {:else}
      <div class="podium wait" {@attach reveal(playPodium)}>
        {#each podium as p (p.c.channelId)}
          <a
            class="pod p{p.rank}"
            href={channelUrl(p.c.channelId)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Avatar id={p.c.channelId} title={name(p.c)} size={p.rank === 1 ? '4rem' : '3.25rem'} />
            <span
              class="pod-block"
              data-press
              style:--lip-c={p.rank === 1 ? 'var(--yellow-lip)' : 'var(--lip)'}
            >
              <span class="font-display text-3xl leading-none">{p.rank}</span>
            </span>
            <span class="pod-name">{name(p.c)}</span>
            <span class="pod-n tnum">{t('unit.watches', { n: p.c.watches })}</span>
            {#if !p.c.subscribed}<Badge>{t('insights.notSubscribed')}</Badge>{/if}
          </a>
        {/each}
      </div>
      {#if ins.topChannels365d.length > 3}
        <ol class="list rank wait" start="4" {@attach reveal(playMeters)}>
          {#each ins.topChannels365d.slice(3) as c, i (c.channelId)}
            {@render rankRow(c, topMax, i + 4)}
          {/each}
        </ol>
      {/if}
    {/if}
  </section>
{/snippet}

{#snippet formats(ins: Insights)}
  <section class="section gap-3">
    <h2 class={H2}>{t('insight.formats')}</h2>
    <Card class={BLOCK}>
      {@const rows = [
        { label: t('hl.year'), f: ins.formats.last365d, total: ins.watches365d },
        { label: t('hl.total'), f: ins.formats.all, total: ins.watches },
      ]}
      {#if CLASSIC}
        <FormatSplit rows={rows.map((r) => ({ label: r.label, ...r.f, total: r.total }))} />
      {:else}
        {@const lead = rows.find((r) => r.f.short + r.f.long > 0)}
        {#if lead}
          {@const lean = formatLean(lead.f)}
          {#if lean}
            <p class="lean">
              {t('split.headline', { label: lead.label, lean: t(LEAN_KEY[lean]) })}
            </p>
          {/if}
          <ul class="splits wait" {@attach reveal(playSplit)}>
            {#each rows as r (r.label)}
              {@const known = r.f.short + r.f.long}
              <li>
                <div class="split-top">
                  <span class="split-label">{r.label}</span>
                  {#if known > 0}
                    <span class="split-ratio tnum">
                      {t('split.ratio', { pct: pct(r.f.short / known) })}
                    </span>
                  {/if}
                </div>
                <span class="split-bar" aria-hidden="true">
                  {#if r.f.short > 0}<i class="seg s" style:flex={r.f.short}></i>{/if}
                  {#if r.f.long > 0}<i class="seg l" style:flex={r.f.long}></i>{/if}
                </span>
                <span class="split-legend tnum">
                  <span><i class="dot s"></i>{t('split.short', { n: r.f.short })}</span>
                  <span><i class="dot l"></i>{t('split.long', { n: r.f.long })}</span>
                  {#if unknown(r.total, r.f) > 0}
                    <span class="muted">
                      {t('split.unknown', { n: unknown(r.total, r.f) })}
                    </span>
                  {/if}
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">{t('split.noLengths')}</p>
        {/if}
      {/if}
    </Card>
  </section>
{/snippet}

{#snippet unsubscribedTop(ins: Insights)}
  {#if ins.unsubscribedTop365d.length > 0}
    <section class="section gap-3">
      <h2 class={H2}>{t('insights.unsubscribedTop')}</h2>
      {#if CLASSIC}
        <ol class="list ranking">
          {#each ins.unsubscribedTop365d as c (c.channelId)}
            {@render classicRankRow(c, unsubMax, false)}
          {/each}
        </ol>
      {:else}
        <ol class="list rank wait" {@attach reveal(playMeters)}>
          {#each ins.unsubscribedTop365d as c (c.channelId)}
            {@render rankRow(c, unsubMax)}
          {/each}
        </ol>
      {/if}
    </section>
  {/if}
{/snippet}

{#snippet topVideos(ins: Insights)}
  {#if ins.topVideos.length > 0}
    <section class="section gap-3">
      <h2 class={H2}>{t('insights.topVideos')}</h2>
      <ol class="list videos">
        {#each ins.topVideos as v (v.videoId)}
          <li>
            <a
              href="https://www.youtube.com/watch?v={encodeURIComponent(v.videoId)}"
              target="_blank"
              rel="noopener noreferrer"
            >
              {v.title || t('common.untitled')}
            </a>
            <span class="muted">
              {v.channelTitle ?? ''} · {t('insights.times', { n: v.watches })}
            </span>
          </li>
        {/each}
      </ol>
    </section>
  {/if}
{/snippet}

<main class="screen">
  <Header
    title={t('nav.insights')}
    subtitle={CLASSIC ? '' : period}
    back={onback}
    backLabel={t('common.toSummary')}
  />

  {#if loading}
    {@render notice(t('insights.computing'), 'base')}
  {:else if error}
    {@render notice(t('insights.error', { error }), 'surprised', 'text-red-ink')}
  {:else if !ins}
    {@render notice(t('insights.empty'), 'surprised')}
  {:else if CLASSIC}
    <p class="muted period">{period}</p>

    <!-- Headline numbers: one surface, label/value rows split by hairlines. -->
    <Card
      role="region"
      class="tiles grid grid-cols-2 gap-0 gap-x-8 px-5 py-0 max-[34rem]:grid-cols-1"
      aria-label={t('summary.subtitle')}
    >
      <div class="tile">
        <span class="label">{t('detail.totalWatches')}</span>
        <b class="num tnum">{t('unit.watches', { n: ins.watches })}</b>
        <span class="sub">
          {t('insights.videosChannels', { videos: ins.uniqueVideos, channels: ins.channels })}
        </span>
      </div>
      <div class="tile">
        <span class="label">{t('insights.perDay')}</span>
        <b class="num tnum">{t('unit.watches', { n: Math.round(ins.watches / ins.activeDays) })}</b>
        <span class="sub">
          {t('insights.activeDays', {
            n: ins.activeDays,
            pct: pct(ins.activeDays / ins.days),
          })}
        </span>
      </div>
      <div class="tile">
        <span class="label">{t('insights.subscribedShare')}</span>
        <b class="num tnum">{pct(ins.subscribedShare)}</b>
      </div>
      <div class="tile">
        <span class="label">{t('insights.rewatchRate')}</span>
        <b class="num tnum">{pct(ins.rewatches / ins.watches)}</b>
        <span class="sub">{t('insights.rewatches', { n: ins.rewatches })}</span>
      </div>
      <div class="tile">
        <span class="label">{t('insights.lateNight', { h: LATE_NIGHT_END_HOUR })}</span>
        <b class="num tnum">{pct(ins.lateNightShare)}</b>
        <span class="sub">{t('insights.weekend', { pct: pct(ins.weekendShare) })}</span>
      </div>
      <div class="tile">
        <span class="label">{t('insights.longestStreak')}</span>
        <b class="num tnum">{t('unit.days', { n: ins.longestStreak?.days ?? 0 })}</b>
        <span class="sub">
          {#if ins.longestStreak}{t('insights.until', { day: day(ins.longestStreak.endDay) })}{/if}
          {#if ins.currentStreak > 1}· {t('insights.currentStreak', { n: ins.currentStreak })}{/if}
        </span>
      </div>
      <div class="tile">
        <span class="label">{t('insights.perSession')}</span>
        <b class="num tnum">{t('insights.avgVideos', { n: ins.sessions.avgVideos.toFixed(1) })}</b>
        <span class="sub">
          {t('insights.sessions', { n: ins.sessions.count, binges: ins.sessions.binges })}
        </span>
      </div>
      {#if ins.sessions.longest}
        <div class="tile">
          <span class="label">{t('insights.longestSession')}</span>
          <b class="num tnum">{t('insights.inARow', { n: ins.sessions.longest.videos })}</b>
          <span class="sub">
            {ymd(ins.sessions.longest.start)} · {t('common.about', {
              value: l().duration((ins.sessions.longest.end - ins.sessions.longest.start) / 1000),
            })}
          </span>
        </div>
      {/if}
      {#if ins.busiestDay}
        <div class="tile">
          <span class="label">{t('insights.busiestDay')}</span>
          <b class="num tnum">{t('unit.watches', { n: ins.busiestDay.watches })}</b>
          <span class="sub">{day(ins.busiestDay.day)}</span>
        </div>
      {/if}
      <div class="tile">
        <span class="label">{t('insights.newChannels')}</span>
        <b class="num tnum">{t('unit.channels', { n: ins.newChannels90d })}</b>
        <span class="sub">{t('insights.top10', { pct: pct(ins.top10Share365d) })}</span>
      </div>
      {#if ins.durations}
        <div class="tile">
          <span class="label">{t('insights.yearTime')}</span>
          <b class="num tnum">
            {t('common.about', { value: l().duration(ins.durations.watchSec365d) })}
          </b>
          <span class="sub">{t('insights.coverage', { pct: pct(ins.durations.coverage) })}</span>
        </div>
      {/if}
    </Card>

    {@render formats(ins)}
    {@render when(ins)}
    {@render monthly(ins)}
    {@render topChannels(ins)}
    {@render unsubscribedTop(ins)}
    {@render topVideos(ins)}
    <p class="note">{t('insights.footnote')}</p>
  {:else}
    <div class="cols">
      <div class="col">
        <div class="top">
          {#if peak}
            <div class="summary enter" style:--i={0}>
              <Cherry size={64} face="happy" class="mr-2" />
              <p class="font-display text-2xl leading-snug">
                {t('insights.peakLine', {
                  day: weekday(peak.wd, 'long'),
                  time: timeLabel(peak.h),
                })}
              </p>
            </div>
          {/if}

          {#if ins.longestStreak}
            {@const days = ins.longestStreak.days}
            <div class="streak enter wait" style:--i={1} {@attach reveal(playStreak)}>
              <div class="streak-main">
                <span class="flame"><Icon name="flame" size={24} /></span>
                <p class="streak-num font-display text-56 leading-none">
                  <Roll value={days} from={0} format={count} />
                  <span class="streak-unit">{unitOf(t('unit.days', { n: days }))}</span>
                </p>
                <p class="streak-label">{t('insights.longestStreak')}</p>
                <p class="streak-date tnum">
                  {t('insights.until', { day: day(ins.longestStreak.endDay) })}
                </p>
              </div>
              {#if ins.currentStreak > 0}
                {@const now = ins.currentStreak}
                <div class="streak-now">
                  <p class="streak-now-label">{t('insights.streakNow')}</p>
                  <p class="streak-now-num font-display text-3xl leading-none">
                    <Roll value={now} from={0} format={count} />
                    <span class="streak-now-unit">
                      {unitOf(t('insights.unitDaysNow', { n: now }))}
                    </span>
                  </p>
                  <div class="pills" aria-hidden="true">
                    {#each Array.from({ length: 7 }, (_, i) => i) as i (i)}
                      <span class={['pill', i >= 7 - now && 'on']}></span>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          {/if}

          <section class="stats enter" style:--i={2} aria-label={t('summary.subtitle')}>
            <Card class="stat gap-2 p-4">
              <span class="stat-label">{t('detail.totalWatches')}</span>
              <span class="stat-val tnum font-display text-3xl leading-none">
                <Roll value={ins.watches} from={0} format={count} />
                <small>{unitOf(t('unit.watches', { n: ins.watches }))}</small>
              </span>
              <span class="stat-sub">
                {t('insights.videosChannels', { videos: ins.uniqueVideos, channels: ins.channels })}
              </span>
            </Card>
            <Card class="stat gap-2 p-4">
              <span class="stat-label">{t('insights.perDay')}</span>
              <span class="stat-val tnum font-display text-3xl leading-none">
                <Roll value={ins.watches / ins.activeDays} from={0} format={(n) => n.toFixed(1)} />
                <small>{unitOf(t('unit.watches', { n: ins.watches / ins.activeDays }))}</small>
              </span>
              <span class="stat-sub">
                {t('insights.activeDays', {
                  n: ins.activeDays,
                  pct: pct(ins.activeDays / ins.days),
                })}
              </span>
            </Card>
            <Card class="stat gap-2 p-4">
              <span class="stat-label">{t('insights.subscribedShare')}</span>
              <span class="stat-val tnum font-display text-3xl leading-none">
                <Roll value={Math.round(ins.subscribedShare * 100)} from={0} />
                <small>%</small>
              </span>
            </Card>
            {#if hasHours}
              <Card class="stat gap-2 p-4">
                <span class="stat-label">{t('insights.yearTime')}</span>
                <span class="stat-val tnum font-display text-3xl leading-none">
                  <small>{t('insights.aboutPrefix')}</small>
                  <Roll value={yearHours} from={0} format={count} />
                  <small>{unitOf(t('insights.unitHours', { n: yearHours }))}</small>
                </span>
                <span class="stat-sub">
                  {t('insights.coverage', { pct: pct(ins.durations!.coverage) })}
                </span>
              </Card>
            {:else}
              <Card class="stat gap-2 p-4">
                <span class="stat-label">{t('insights.rewatchRate')}</span>
                <span class="stat-val tnum font-display text-3xl leading-none">
                  <Roll value={Math.round((ins.rewatches / ins.watches) * 100)} from={0} />
                  <small>%</small>
                </span>
                <span class="stat-sub">{t('insights.rewatches', { n: ins.rewatches })}</span>
              </Card>
            {/if}
          </section>
        </div>

        {@render when(ins)}
        {@render monthly(ins)}
      </div>
      <div class="col">
        {@render topChannels(ins)}
        {@render formats(ins)}
        {@render unsubscribedTop(ins)}
        {@render topVideos(ins)}

        <section class="section gap-3">
          <h2 class={H2}>{t('insight.otherFacts')}</h2>
          <ul class="list facts">
            {#if hasHours}
              <li>
                <span class="label">{t('insights.rewatchRate')}</span>
                <b class="num tnum">{pct(ins.rewatches / ins.watches)}</b>
                <span class="sub">{t('insights.rewatches', { n: ins.rewatches })}</span>
              </li>
            {/if}
            <li>
              <span class="label">{t('insights.lateNight', { h: LATE_NIGHT_END_HOUR })}</span>
              <b class="num tnum">{pct(ins.lateNightShare)}</b>
              <span class="sub">{t('insights.weekend', { pct: pct(ins.weekendShare) })}</span>
            </li>
            <li>
              <span class="label">{t('insights.perSession')}</span>
              <b class="num tnum">
                {t('insights.avgVideos', { n: ins.sessions.avgVideos.toFixed(1) })}
              </b>
              <span class="sub">
                {t('insights.sessions', { n: ins.sessions.count, binges: ins.sessions.binges })}
              </span>
            </li>
            {#if ins.sessions.longest}
              <li>
                <span class="label">{t('insights.longestSession')}</span>
                <b class="num tnum">{t('insights.inARow', { n: ins.sessions.longest.videos })}</b>
                <span class="sub">
                  {ymd(ins.sessions.longest.start)} · {t('common.about', {
                    value: l().duration(
                      (ins.sessions.longest.end - ins.sessions.longest.start) / 1000,
                    ),
                  })}
                </span>
              </li>
            {/if}
            {#if ins.busiestDay}
              <li>
                <span class="label">{t('insights.busiestDay')}</span>
                <b class="num tnum">{t('unit.watches', { n: ins.busiestDay.watches })}</b>
                <span class="sub">{day(ins.busiestDay.day)}</span>
              </li>
            {/if}
            <li>
              <span class="label">{t('insights.newChannels')}</span>
              <b class="num tnum">{t('unit.channels', { n: ins.newChannels90d })}</b>
              <span class="sub">{t('insights.top10', { pct: pct(ins.top10Share365d) })}</span>
            </li>
          </ul>
        </section>

        <p class="note">{t('insights.footnote')}</p>
      </div>
    </div>
  {/if}
  <AdSlot placement="insights" />
</main>

<style>
  main {
    gap: var(--space-8);
  }
  .cols,
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-8);
  }
  /* Tablet landscape: the headline column on the left, the lists on the right */
  @media (min-width: 64rem) {
    main {
      max-width: 72rem;
    }
    .cols {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
      gap: var(--space-8) var(--space-10);
    }
  }
  .top {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4);
    padding-block: var(--space-10);
    text-align: center;
  }
  .empty p {
    margin: 0;
  }

  /* Things that animate in start hidden; `reveal` lifts `.wait` when they scroll into view. */
  .wait :global(.cell),
  .wait :global(.ins-bar),
  .wait :global(.ins-val),
  .wait :global(.pod .channel-avatar),
  .wait :global(.pill.on),
  .wait :global(.meter > i),
  .wait :global(.seg) {
    opacity: 0;
  }

  /* The headline: the grape tile, reading only (no lip) */
  .summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-5);
    border: 2px solid var(--tile-insights-line);
    border-radius: var(--radius-xl);
    background: var(--grape-soft);
  }
  .summary p {
    margin: 0;
    min-width: 0;
  }

  /* Streak: the one yellow tile, a flame and the longest run */
  .streak {
    display: flex;
    align-items: stretch;
    gap: var(--space-4);
    padding: var(--space-5);
    border: 2px solid color-mix(in srgb, var(--yellow) 55%, transparent);
    border-radius: var(--radius-xl);
    background: var(--yellow-soft);
  }
  .streak p {
    margin: 0;
  }
  .streak-main {
    flex: 1;
    min-width: 0;
  }
  .flame {
    display: inline-grid;
    place-items: center;
    width: 2.75rem;
    height: 2.75rem;
    border-radius: 50%;
    background: var(--yellow);
    color: var(--skip-fg);
    will-change: transform;
  }
  .streak-num {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    margin-top: var(--space-3) !important;
  }
  .streak-unit {
    font-size: var(--text-3xl);
  }
  .streak-label {
    margin-top: var(--space-2) !important;
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
  }
  .streak-date {
    color: var(--ink-2);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }
  .streak-now {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: flex-end;
    text-align: right;
  }
  .streak-now-label {
    color: var(--ink-2);
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-compact);
  }
  .streak-now-num {
    display: flex;
    align-items: baseline;
    justify-content: flex-end;
    gap: var(--space-1);
  }
  .streak-now-unit {
    font-size: var(--text-xl);
  }
  .pills {
    display: flex;
    gap: var(--space-1);
    margin-top: var(--space-3);
  }
  .pill {
    width: 0.875rem;
    height: 1.375rem;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--yellow) 30%, transparent);
  }
  .pill.on {
    background: var(--yellow);
  }

  /* Four headline numbers: white tiles, reading only */
  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3);
  }
  .stats :global(.stat) {
    justify-content: space-between;
    min-height: 7rem;
  }
  .stat-label {
    color: var(--ink-2);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-compact);
  }
  .stat-val {
    display: flex;
    align-items: baseline;
    gap: var(--space-half);
    white-space: nowrap;
  }
  .stat-val small {
    margin: 0 var(--space-half);
    color: var(--ink-2);
    font-size: var(--text-lg);
  }
  .stat-sub {
    color: var(--ink-3);
    font-size: var(--text-xs);
    line-height: var(--leading-compact);
  }

  /* 7 x 24 heatmap: five steps of grape, rounded cells. Drawn by LayerChart. */
  .heat {
    aspect-ratio: 24 / 9;
  }
  .heat :global(.ins-tick),
  .bars :global(.ins-tick) {
    stroke: none;
    font-size: var(--text-xs);
    font-weight: 600;
    fill: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }
  .heat :global(.cell) {
    rx: var(--radius-2xs);
    cursor: pointer;
  }
  .heat :global(.cell.l0) {
    fill: var(--heat-0);
  }
  .heat :global(.cell.l1) {
    fill: var(--heat-1);
  }
  .heat :global(.cell.l2) {
    fill: var(--heat-2);
  }
  .heat :global(.cell.l3) {
    fill: var(--heat-3);
  }
  .heat :global(.cell.l4) {
    fill: var(--heat-4);
  }
  .heat :global(.cell.peak) {
    stroke: var(--ink);
    stroke-width: 2px;
  }
  /* Only where a pointer really hovers: after a tap, touch screens keep :hover on the cell. */
  @media (hover: hover) and (pointer: fine) {
    .heat :global(.cell:hover) {
      stroke: var(--ink);
      stroke-width: 2px;
    }
  }
  .legend {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-3);
    color: var(--ink-3);
    font-size: var(--text-xs);
    font-weight: 600;
  }
  .scale {
    display: inline-flex;
    gap: var(--space-half);
  }
  .scale i {
    width: 0.875rem;
    height: 0.875rem;
    border-radius: var(--radius-2xs);
  }
  .tip {
    min-height: 1.5em;
    margin: var(--space-3) 0 0;
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }

  /* Months: grey bars, only the busiest one blue and labelled */
  .bars {
    height: 9rem;
  }
  .bars :global(.ins-base) {
    stroke: var(--line);
    stroke-width: 2px;
  }
  .bars :global(.ins-bar) {
    fill: var(--border-strong);
    transform-box: fill-box;
    transform-origin: 50% 100%;
  }
  .bars :global(.ins-bar.picked) {
    fill: var(--ink-3);
  }
  .bars :global(.ins-bar.peak) {
    fill: var(--blue);
  }
  .bars :global(.ins-val) {
    fill: var(--link);
    font-size: var(--text-md);
    font-weight: 800;
  }
  .bars :global(.ins-hit) {
    fill: transparent;
    pointer-events: all;
    cursor: pointer;
  }
  details {
    margin-top: var(--space-2);
    border-top: 2px solid var(--line);
  }
  summary {
    cursor: pointer;
    min-height: 48px;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-md);
    font-weight: 700;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  details :global(.chev) {
    color: var(--ink-3);
    transition: transform var(--dur-fast) var(--ease-out);
  }
  details[open] :global(.chev) {
    transform: rotate(180deg);
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    text-align: right;
    padding: var(--space-2);
    border-bottom: 2px solid var(--line);
    white-space: nowrap;
  }
  th {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--ink-3);
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  tbody tr:last-child td {
    border-bottom: 0;
  }

  /* Podium: the busiest channel in the middle, taller and yellow; the others on tint */
  .podium {
    display: grid;
    grid-template-columns: 1fr 1.1fr 1fr;
    align-items: end;
    gap: var(--space-2);
  }
  .pod {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 0;
    color: inherit;
    text-align: center;
    text-decoration: none;
  }
  .pod > :global(.channel-avatar) {
    margin-bottom: var(--space-3);
  }
  .pod-block {
    display: grid;
    place-items: start center;
    width: 100%;
    padding-top: var(--space-2);
    border-radius: var(--radius-lg);
    background: light-dark(var(--tint), var(--line));
    color: var(--ink-2);
  }
  .pod.p1 .pod-block {
    height: 5.75rem;
    background: var(--yellow);
    color: var(--skip-fg);
  }
  .pod.p2 .pod-block {
    height: 4.25rem;
  }
  .pod.p3 .pod-block {
    height: 3.25rem;
  }
  /* The whole link presses the block, not only the block itself (data-press): the same sink. */
  .pod:active .pod-block {
    transform: translateY(var(--lip-h));
    box-shadow: 0 0 0 var(--lip-c);
    transition:
      transform var(--press-down) var(--ease-out),
      box-shadow var(--press-down) var(--ease-out);
  }
  .pod:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: 4px;
    border-radius: var(--radius-lg);
  }
  .pod-name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    margin-top: var(--space-3);
    max-width: 100%;
    min-height: 2.6em;
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-snug);
    overflow-wrap: anywhere;
    text-wrap: balance;
  }
  .pod-n {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-compact);
  }

  /* Rankings: profile, name and a thin blue meter, count at the end */
  .rank > li,
  .videos > li {
    min-height: 0;
  }
  .rank > li {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
  }
  .rank > li:has(.rank-n) {
    grid-template-columns: 1.5rem auto minmax(0, 1fr) auto;
  }
  .rank-n {
    color: var(--ink-3);
    font-size: var(--text-lg);
    text-align: center;
  }
  .rank-main {
    min-width: 0;
  }
  .rank-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }
  .rank a,
  .videos a {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink);
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
    text-decoration: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .rank a:hover,
    .videos a:hover {
      text-decoration: underline;
    }
  }
  .rank-count {
    color: var(--ink-2);
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .meter {
    display: block;
    height: 0.375rem;
    margin-top: var(--space-2);
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  .meter > i {
    display: block;
    height: 100%;
    border-radius: var(--radius-full);
    background: var(--blue);
    transform-origin: 0 50%;
  }
  .videos > li {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-half);
    padding: var(--space-3) var(--space-4);
  }
  .videos .muted {
    font-size: var(--text-sm);
  }

  /* Short-form vs long-form: two bars, orange and blue */
  .lean {
    margin: 0 0 var(--space-4);
    font-size: var(--text-base);
    font-weight: 700;
    line-height: var(--leading-snug);
    text-wrap: balance;
  }
  .splits {
    display: grid;
    gap: var(--space-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .split-top {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .split-ratio {
    color: var(--ink-2);
  }
  .split-bar {
    display: flex;
    gap: var(--space-1);
    height: 1rem;
    margin-top: var(--space-2);
  }
  .seg {
    display: block;
    min-width: 0.5rem;
    border-radius: var(--radius-full);
    transform-origin: 0 50%;
  }
  .seg.s,
  .dot.s {
    background: var(--orange);
  }
  .seg.l,
  .dot.l {
    background: var(--blue);
  }
  .split-legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin-top: var(--space-2);
    color: var(--ink-2);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .split-legend > span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .dot {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 50%;
  }

  /* The other numbers: label and value on a line, the detail under it */
  .facts > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: var(--space-4);
    padding: var(--space-3) var(--space-4);
  }
  .facts .label {
    color: var(--ink-2);
    font-size: var(--text-md);
    font-weight: 600;
  }
  .facts .num {
    font-size: var(--text-base);
    font-weight: 800;
    text-align: right;
    white-space: nowrap;
  }
  .facts .sub {
    grid-column: 1 / -1;
    margin-top: var(--space-half);
    color: var(--ink-3);
    font-size: var(--text-xs);
    line-height: var(--leading-compact);
  }
  .note {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }
  /* Classic design: one column, the headline numbers as label/value rows, thin hairlines and
     the accent hue for every chart. Its own pieces (.period .lead .tile .axis .ranking .share)
     only appear in classic markup. */
  :global([data-design='classic']) main {
    gap: var(--space-6);
  }
  @media (min-width: 64rem) {
    :global([data-design='classic']) main {
      max-width: 44rem;
    }
  }
  :global([data-design='classic']) .period {
    margin: calc(var(--space-2) * -1) 0 0;
    font-size: var(--text-sm);
  }
  :global([data-design='classic']) .lead {
    margin: 0 0 var(--space-4);
    font-size: var(--text-md);
  }
  :global([data-design='classic']) .tile {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: var(--space-4);
    padding: var(--space-4) 0;
    border-bottom: 1px solid var(--border);
  }
  :global([data-design='classic']) .tile .label {
    grid-column: 1;
    grid-row: 1;
    font-size: var(--text-md);
    color: var(--muted);
  }
  :global([data-design='classic']) .tile .num {
    grid-column: 2;
    grid-row: 1;
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    text-align: right;
    white-space: nowrap;
  }
  :global([data-design='classic']) .tile .sub {
    grid-column: 1 / -1;
    grid-row: 2;
    margin-top: var(--space-half);
    font-size: var(--text-xs);
    color: var(--muted);
  }
  :global([data-design='classic']) .tile .sub:empty {
    display: none;
  }
  /* The last row of each column has no rule under it. */
  :global([data-design='classic']) .tile:nth-last-child(1),
  :global([data-design='classic']) .tile:nth-last-child(2):nth-child(odd) {
    border-bottom: 0;
  }
  @media (max-width: 34rem) {
    :global([data-design='classic']) .tile:nth-last-child(2):nth-child(odd) {
      border-bottom: 1px solid var(--border);
    }
  }
  :global([data-design='classic']) .heat {
    aspect-ratio: 24 / 8;
  }
  :global([data-design='classic']) .heat :global(.ins-tick) {
    font-size: var(--text-2xs);
    /* LayerChart's own tick weight */
    font-weight: 300;
  }
  :global([data-design='classic']) .heat :global(.cell) {
    fill: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  :global([data-design='classic']) .legend {
    justify-content: normal;
    gap: var(--space-1);
    font-size: var(--text-2xs);
    font-weight: inherit;
  }
  :global([data-design='classic']) .legend span {
    margin: 0 var(--space-1);
  }
  :global([data-design='classic']) .legend span:first-child {
    margin-left: 0;
  }
  :global([data-design='classic']) .legend i {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: var(--radius-2xs);
    background: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  :global([data-design='classic']) .tip {
    min-height: 1.3em;
  }
  :global([data-design='classic']) .bars {
    height: 8rem;
  }
  :global([data-design='classic']) .bars :global(.ins-base) {
    stroke-width: 1px;
  }
  :global([data-design='classic']) .bars :global(.ins-bar) {
    fill: var(--accent);
  }
  :global([data-design='classic']) .axis {
    display: flex;
    justify-content: space-between;
    font-size: var(--text-2xs);
    margin-top: var(--space-2);
    font-variant-numeric: tabular-nums;
  }
  :global([data-design='classic']) details {
    border-top-width: 1px;
  }
  :global([data-design='classic']) summary {
    font-weight: 550;
  }
  :global([data-design='classic']) details :global(.chev) {
    transition: transform var(--dur-fast) ease-out;
  }
  :global([data-design='classic']) :is(th, td) {
    border-bottom-width: 1px;
  }
  :global([data-design='classic']) th {
    font-weight: 500;
  }
  :global([data-design='classic']) .ranking > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
    min-height: 0;
    padding: var(--space-3) var(--space-4);
  }
  :global([data-design='classic']) .ranking a {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--fg);
    text-decoration: none;
    font-size: var(--text-base);
  }
  @media (hover: hover) and (pointer: fine) {
    :global([data-design='classic']) .ranking a:hover {
      text-decoration: underline;
    }
  }
  :global([data-design='classic']) .ranking li:not(.has-badge) .n {
    grid-column: 3;
  }
  :global([data-design='classic']) .n {
    font-size: var(--text-md);
    color: var(--muted);
  }
  :global([data-design='classic']) .share {
    grid-column: 1 / -1;
    height: 3px;
    border-radius: var(--radius-2xs);
    background: color-mix(in srgb, var(--accent) 65%, transparent);
    width: calc(var(--w) * 100%);
    min-width: 2px;
  }
  :global([data-design='classic']) .videos a {
    font-size: var(--text-base);
    font-weight: inherit;
  }
</style>
