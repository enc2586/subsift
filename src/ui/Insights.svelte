<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import { loadEvents } from '../lib/db'
  import type { ImportMeta } from '../lib/db'
  import { computeInsights, LATE_NIGHT_END_HOUR } from '../lib/insights'
  import type { ChannelCount, Insights } from '../lib/insights'
  import { count, pct, ymd } from '../lib/format'
  import { errorText, l, locale, t } from '../lib/i18n.svelte'
  import type { ChannelReport } from '../lib/types'
  import Header from './Header.svelte'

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
  const cellTip = (wd: number, h: number, n: number) =>
    t('insights.cell', { day: weekday(wd, 'long'), hour: hourLabel(h), n })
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

  const heatMax = $derived(ins ? Math.max(1, ...ins.heatmap.flat()) : 1)
  const monthMax = $derived(ins ? Math.max(1, ...ins.monthly.map((m) => m.watches)) : 1)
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
  const peakHour = $derived(ins ? ins.byHour.indexOf(Math.max(...ins.byHour)) : 0)
  const peakWeekday = $derived(ins ? ins.byWeekday.indexOf(Math.max(...ins.byWeekday)) : 0)
  const topMax = $derived(ins?.topChannels365d[0]?.watches ?? 1)
  const unsubMax = $derived(ins?.unsubscribedTop365d[0]?.watches ?? 1)

  const name = (c: ChannelCount) => c.title ?? t('insights.noName')
  const channelUrl = (id: string) => `https://www.youtube.com/channel/${encodeURIComponent(id)}`
  const monthLabel = (m: string) => l().month(Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1)
</script>

<main class="screen">
  <Header title={t('nav.insights')} back={onback} backLabel={t('common.toSummary')} />

  {#if loading}
    <p class="muted">{t('insights.computing')}</p>
  {:else if error}
    <p class="err">{t('insights.error', { error })}</p>
  {:else if !ins}
    <p class="muted">{t('insights.empty')}</p>
  {:else}
    <p class="muted period">
      {ymd(ins.firstAt)} ~ {ymd(ins.lastAt)} · {t('unit.days', { n: ins.days })} · {t(
        'insights.includesAll',
      )}
    </p>

    <section class="tiles panel" aria-label={t('summary.subtitle')}>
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
    </section>

    <section class="section">
      <h2>{t('insight.formats')}</h2>
      <div class="panel">
        <FormatSplit
          rows={[
            {
              label: t('hl.year'),
              ...ins.formats.last365d,
              total: ins.watches365d,
            },
            { label: t('hl.total'), ...ins.formats.all, total: ins.watches },
          ]}
        />
      </div>
    </section>

    <section class="section">
      <h2>{t('insights.when')}</h2>
      <div class="panel">
        {#if peak}
          <p class="muted lead">
            {t('insights.peak', { day: weekday(peakWeekday, 'long'), hour: hourLabel(peakHour) })}
          </p>
        {/if}
        <div class="heat" role="img" aria-label={t('insights.heatLabel')}>
          <span></span>
          {#each Array.from({ length: 24 }, (_, h) => h) as h (h)}
            <span class="hx">{h % 6 === 0 ? h : ''}</span>
          {/each}
          {#each ins.heatmap as row, wd (wd)}
            <span class="wd">{weekday(wd)}</span>
            {#each row as n, h (h)}
              <button
                type="button"
                class="cell"
                tabindex="-1"
                style:--v={n / heatMax}
                aria-label={cellTip(wd, h, n)}
                onpointerenter={() => (heatTip = cellTip(wd, h, n))}
                onclick={() => (heatTip = cellTip(wd, h, n))}
              ></button>
            {/each}
          {/each}
        </div>
        <div class="legend muted" aria-hidden="true">
          <span>{t('insights.less')}</span>
          {#each [0, 0.25, 0.5, 0.75, 1] as v (v)}<i style:--v={v}></i>{/each}
          <span>{t('insights.more', { n: heatMax })}</span>
        </div>
        <p class="tip muted" aria-live="polite">{heatTip || t('insights.heatHint')}</p>
      </div>
    </section>

    <section class="section">
      <h2>{t('insights.monthly')}</h2>
      <div class="panel">
        <div class="bars" role="img" aria-label={t('insights.monthlyLabel')}>
          {#each ins.monthly as m (m.month)}
            <button
              type="button"
              class="bar"
              tabindex="-1"
              style:--h={m.watches / monthMax}
              aria-label="{monthLabel(m.month)} {t('unit.watches', { n: m.watches })}"
              onpointerenter={() => (monthTip = monthTipOf(m))}
              onclick={() => (monthTip = monthTipOf(m))}
            ></button>
          {/each}
        </div>
        <div class="axis muted">
          <span>{monthLabel(ins.monthly[0].month)}</span>
          <span>{t('insights.max', { n: monthMax })}</span>
          <span>{monthLabel(ins.monthly[ins.monthly.length - 1].month)}</span>
        </div>
        <p class="tip muted" aria-live="polite">{monthTip || t('insights.barHint')}</p>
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
                  {#if ins.formats.all.short + ins.formats.all.long > 0}<th>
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
                    {#if ins.formats.all.short + ins.formats.all.long > 0}
                      <td>{count(ins.formatsByMonth[i].short)}</td>
                      <td>{count(ins.formatsByMonth[i].long)}</td>
                    {/if}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </section>

    <section class="section">
      <h2>{t('insights.topChannels')}</h2>

      <ol class="list rank">
        {#each ins.topChannels365d as c (c.channelId)}
          <li>
            <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
              {name(c)}
            </a>
            {#if !c.subscribed}<span class="badge">{t('insights.notSubscribed')}</span>{/if}
            <span class="n tnum">{t('unit.watches', { n: c.watches })}</span>
            <span class="meter" style:--w={c.watches / topMax}></span>
          </li>
        {/each}
      </ol>
    </section>

    {#if ins.unsubscribedTop365d.length > 0}
      <section class="section">
        <h2>{t('insights.unsubscribedTop')}</h2>

        <ol class="list rank">
          {#each ins.unsubscribedTop365d as c (c.channelId)}
            <li>
              <a href={channelUrl(c.channelId)} target="_blank" rel="noopener noreferrer">
                {name(c)}
              </a>
              <span class="n tnum">{t('unit.watches', { n: c.watches })}</span>
              <span class="meter" style:--w={c.watches / unsubMax}></span>
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    {#if ins.topVideos.length > 0}
      <section class="section">
        <h2>{t('insights.topVideos')}</h2>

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

    <p class="muted note">{t('insights.footnote')}</p>
  {/if}
  <AdSlot placement="insights" />
</main>

<style>
  .period {
    margin: -0.5rem 0 0;
    font-size: 0.8125rem;
  }
  .err {
    color: var(--unsub);
  }
  .lead {
    margin: 0 0 1rem;
    font-size: 0.875rem;
  }

  /* Headline numbers: one surface, label/value rows split by hairlines. */
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 2rem;
    padding: 0 1.25rem;
  }
  .tile {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: baseline;
    column-gap: 1rem;
    padding: 0.875rem 0;
    border-bottom: 1px solid var(--border);
  }
  .tile .label {
    grid-column: 1;
    grid-row: 1;
    font-size: 0.875rem;
    color: var(--muted);
  }
  .tile .num {
    grid-column: 2;
    grid-row: 1;
    font-size: 1.0625rem;
    font-weight: 650;
    letter-spacing: -0.01em;
    text-align: right;
    white-space: nowrap;
  }
  .tile .sub {
    grid-column: 1 / -1;
    grid-row: 2;
    margin-top: 0.125rem;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .tile .sub:empty {
    display: none;
  }
  /* The last row of each column has no rule under it. */
  .tile:nth-last-child(1),
  .tile:nth-last-child(2):nth-child(odd) {
    border-bottom: 0;
  }
  @media (max-width: 34rem) {
    .tiles {
      grid-template-columns: minmax(0, 1fr);
    }
    .tile:nth-last-child(2):nth-child(odd) {
      border-bottom: 1px solid var(--border);
    }
  }

  /* 7 x 24 heatmap: one hue, light to dark. */
  .heat {
    display: grid;
    grid-template-columns: 1.25rem repeat(24, minmax(0, 1fr));
    gap: 3px;
    font-size: 0.6875rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .hx {
    text-align: left;
    line-height: 1.6;
    overflow: visible;
    white-space: nowrap;
  }
  .wd {
    display: grid;
    place-items: center start;
  }
  .cell {
    aspect-ratio: 1;
    min-height: 0;
    padding: 0;
    border-radius: 4px;
    background: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  .cell:hover {
    outline: 2px solid var(--fg);
    outline-offset: -1px;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 3px;
    margin-top: 0.75rem;
    font-size: 0.6875rem;
  }
  .legend span {
    margin: 0 0.25rem;
  }
  .legend span:first-child {
    margin-left: 0;
  }
  .legend i {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 3px;
    background: color-mix(in oklab, var(--accent) calc(var(--v) * 100%), var(--surface-2));
  }
  .tip {
    margin: 0.75rem 0 0;
    font-size: 0.8125rem;
    min-height: 1.3em;
  }

  .bars {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 8rem;
    border-bottom: 1px solid var(--border);
  }
  .bar {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .bar::before {
    content: '';
    width: min(100%, 10px);
    height: calc(var(--h) * 100%);
    min-height: 1px;
    border-radius: 3px 3px 0 0;
    background: var(--accent);
  }
  @media (hover: hover) {
    .bar:hover::before {
      opacity: 0.7;
    }
  }
  .axis {
    display: flex;
    justify-content: space-between;
    font-size: 0.6875rem;
    margin-top: 0.375rem;
    font-variant-numeric: tabular-nums;
  }
  details {
    margin-top: 0.5rem;
    border-top: 1px solid var(--border);
  }
  summary {
    cursor: pointer;
    min-height: 48px;
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.875rem;
    font-weight: 550;
    list-style: none;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  details :global(.chev) {
    color: var(--muted);
    transition: transform var(--dur-fast) ease-out;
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
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    text-align: right;
    padding: 0.5rem 0.375rem;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  th {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted);
  }
  th:first-child,
  td:first-child {
    text-align: left;
  }
  tbody tr:last-child td {
    border-bottom: 0;
  }

  /* Rankings: name and count on one line, a thin proportion rule under it. */
  .rank > li,
  .videos > li {
    min-height: 0;
  }
  .rank > li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    column-gap: 0.75rem;
    row-gap: 0.375rem;
    padding: 0.75rem 1rem;
  }
  .rank a,
  .videos a {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--fg);
    text-decoration: none;
    font-size: 0.9375rem;
  }
  .rank a:hover,
  .videos a:hover {
    text-decoration: underline;
  }
  .rank li:not(:has(.badge)) .n {
    grid-column: 3;
  }
  .n {
    font-size: 0.875rem;
    color: var(--muted);
  }
  .meter {
    grid-column: 1 / -1;
    height: 3px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--accent) 65%, transparent);
    width: calc(var(--w) * 100%);
    min-width: 2px;
  }
  .videos > li {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.125rem;
    padding: 0.75rem 1rem;
  }
  .videos .muted {
    font-size: 0.8125rem;
  }
  .note {
    font-size: 0.8125rem;
    padding: 0 0.25rem;
  }
</style>
