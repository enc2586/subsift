<script lang="ts">
  import { PASSION_MIN, VERDICT_CUT, VERDICT_KEY, yearlyOf } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import { DAY } from '../lib/stats'
  import type { ChannelReport } from '../lib/types'
  import { pct, ymd } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Timeline from './Timeline.svelte'

  interface Props {
    report: ChannelReport
    /** Reference time for relative dates. */
    now: number
    assessment?: Assessment
    /**
     * Side panel next to the card (wide screens): leaves out what the card already shows (the
     * timeline) and adds what the card has no room for.
     */
    compact?: boolean
  }

  let { report, now, assessment, compact = false }: Props = $props()
  const s = $derived(report.stats)

  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
  const avg = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)

  /** Watches per period with the monthly average, so the periods can be compared. */
  const periods = $derived.by(() => {
    const MONTH = 30.44
    const rows: { label: string; n: number; sec?: number; perMonth: number }[] = []
    if (s.watches30d !== undefined) {
      rows.push({
        label: t('insight.last30'),
        n: s.watches30d,
        sec: s.watchTime30dSec,
        perMonth: (s.watches30d * MONTH) / 30,
      })
    }
    rows.push({
      label: t('detail.last90'),
      n: s.watches90d,
      sec: s.watchTime90dSec,
      perMonth: (s.watches90d * MONTH) / 90,
    })
    rows.push({
      label: t('hl.year'),
      n: s.watches365d,
      sec: s.watchTime365dSec,
      perMonth: s.watches365d / 12,
    })
    if (s.watchesPrev365d !== undefined) {
      rows.push({
        label: t('insight.prevYear'),
        n: s.watchesPrev365d,
        sec: s.watchTimePrev365dSec,
        perMonth: s.watchesPrev365d / 12,
      })
    }
    const months =
      s.firstWatchedAt === null ? 1 : Math.max(1, (now - s.firstWatchedAt) / (MONTH * DAY))
    rows.push({
      label: t('hl.total'),
      n: s.totalWatches,
      sec: s.watchTimeSec,
      perMonth: s.totalWatches / months,
    })
    return rows
  })
  const periodMax = $derived(Math.max(0, ...periods.map((p) => p.perMonth)))
  const hasTime = $derived(s.watchTimeSec !== undefined)
  const years = $derived(s.history ? yearlyOf(s.history) : [])
  const yearMax = $derived(Math.max(0, ...years.map((y) => y.count)))
  /** Score breakdown: the card shows the numbers toned; the reasons with their points go here. */
  const reasons = $derived(assessment?.reasons ?? [])
  const a = $derived(report.activity)
  const formatRows = $derived(
    s.formats
      ? [
          {
            label: t('hl.year'),
            short: s.formats.short365d,
            long: s.formats.long365d,
            total: s.watches365d,
          },
          {
            label: t('hl.total'),
            short: s.formats.short,
            long: s.formats.long,
            total: s.totalWatches,
          },
        ]
      : [],
  )
</script>

<div class="insight" class:compact>
  {#if assessment && !compact}
    <section class="verdict {assessment.verdict}" aria-label={t('insight.recommendation')}>
      <p class="vhead">
        <b>{t(VERDICT_KEY[assessment.verdict])}</b>
        <span>{t('insight.score', { score: signed(assessment.score) })}</span>
      </p>
      {#if reasons.length > 0}
        <ul class="reasons">
          {#each reasons as r, i (i)}
            <li class:plus={r.points > 0} class:minus={r.points < 0}>
              <span class="pts">{r.points === 0 ? '·' : signed(r.points)}</span>
              <span>{r.text}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {:else if assessment}
    <section class="score" aria-label={t('insight.scoreLabel')}>
      <p class="vhead">
        <b>{t('insight.score', { score: signed(assessment.score) })}</b>
        <span>{t('insight.cut', { n: VERDICT_CUT })}</span>
      </p>
      {#if reasons.length > 0}
        <ul class="reasons">
          {#each reasons as r, i (i)}
            <li class:plus={r.points > 0} class:minus={r.points < 0}>
              <span class="pts">{r.points === 0 ? '·' : signed(r.points)}</span>
              <span>{r.text}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  <h3>{t('insight.byPeriod')}</h3>
  <table class="periods">
    <thead>
      <tr>
        <th scope="col">{t('insight.period')}</th>
        <th scope="col">{t('insight.count')}</th>
        {#if hasTime}<th scope="col">{t('insight.watchTime')}</th>{/if}
        <th scope="col">{t('insight.perMonth')}</th>
      </tr>
    </thead>
    <tbody>
      {#each periods as p (p.label)}
        <tr>
          <th scope="row">{p.label}</th>
          <td>{t('insight.cell', { n: p.n })}</td>
          {#if hasTime}
            <td>
              {p.sec === undefined
                ? '—'
                : p.sec > 0
                  ? t('common.about', { value: l().duration(p.sec) })
                  : l().duration(0)}
            </td>
          {/if}
          <td class="bar">
            <span class="cell">
              <span class="val">{t('insight.cell', { n: avg(p.perMonth) })}</span>
              <span class="track">
                {#if p.perMonth > 0 && periodMax > 0}
                  <span class="fill" style:width="{(p.perMonth / periodMax) * 100}%"></span>
                {/if}
              </span>
            </span>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>

  {#if s.formats && s.totalWatches > 0}
    <h3>{t('insight.formats')}</h3>
    <FormatSplit rows={formatRows} />
  {/if}

  {#if s.history && assessment}
    {#if !compact}
      <h3>{t('insight.flow')}</h3>
      <div class="flow">
        <Timeline history={s.history} peak={assessment.peak} passion={assessment.passion} />
      </div>
    {/if}
    <p class="note">
      {#if assessment.passion}
        {t('insight.passion', {
          min: PASSION_MIN,
          n: assessment.passion.months,
          from: l().month(assessment.passion.from),
          to: l().month(assessment.passion.to),
        })}
      {:else}
        {t('timeline.noPassionLabel', { min: PASSION_MIN })}
      {/if}
    </p>

    {#if yearMax > 0}
      <h3>{t('insight.byYear')}</h3>
      <ul class="yearly">
        {#each years as y (y.year)}
          <li>
            <span class="yl">{y.year}</span>
            <span class="ybar">
              {#if y.count > 0}
                <span class="fill" style:width="{(y.count / yearMax) * 100}%"></span>
              {/if}
            </span>
            <span class="yv">
              {y.sec !== undefined && y.sec > 0
                ? `${t('unit.watches', { n: y.count })} · ${t('common.about', { value: l().duration(y.sec) })}`
                : t('unit.watches', { n: y.count })}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}

  {#if compact}
    <h3>{t('detail.recentWatched')}</h3>
    {#if s.recentVideos.length === 0}
      <p class="note">{t('detail.noneWatched')}</p>
    {:else}
      <ol class="watched">
        {#each s.recentVideos as v, i (i)}
          <li>
            {#if v.videoId}
              <a
                href="https://www.youtube.com/watch?v={encodeURIComponent(v.videoId)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                {v.title || t('common.untitled')}
              </a>
            {:else}
              <span>{v.title || t('common.untitled')}</span>
            {/if}
            {#if v.short}
              <span class="short badge">{t('common.shorts')}</span>
            {/if}
            <time datetime={new Date(v.watchedAt).toISOString()}>
              {l().relative(v.watchedAt, now)}
            </time>
          </li>
        {/each}
      </ol>
    {/if}

    <h3>{t('insight.otherFacts')}</h3>
    <dl class="facts">
      <div>
        <dt>{t('detail.uniqueVideos')}</dt>
        <dd>{t('unit.videos', { n: s.uniqueVideos })}</dd>
      </div>
      <div>
        <dt>{t('tile.first')}</dt>
        <dd>{s.firstWatchedAt === null ? '—' : ymd(s.firstWatchedAt)}</dd>
      </div>
      <div>
        <dt>{t('insight.share')}</dt>
        <dd>{pct(s.share365d)}</dd>
      </div>
      {#if s.activeDays365d !== undefined}
        <div>
          <dt>{t('insight.activeDays')}</dt>
          <dd>{t('unit.days', { n: s.activeDays365d })}</dd>
        </div>
      {/if}
      {#if a}
        <div>
          <dt>{t('insight.uploads')}</dt>
          <dd>
            {t('unit.videos', { n: a.uploads90d })} / {t('unit.videos', { n: a.uploads365d })}
          </dd>
        </div>
        {#if a.videoCount !== undefined}
          <div>
            <dt>{t('insight.videoCount')}</dt>
            <dd>{t('unit.videos', { n: a.videoCount })}</dd>
          </div>
        {/if}
      {/if}
    </dl>
  {/if}
</div>

<style>
  .insight {
    container-type: inline-size;
    min-width: 0;
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: 0.8125rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--muted, GrayText);
  }
  .note {
    margin: 0 0 1.5rem;
    color: var(--muted, GrayText);
    font-size: 0.8125rem;
  }

  /* Verdict: a plain header line; the decision colour is only a small dot. */
  .verdict,
  .score {
    margin: 0 0 1.5rem;
    padding: 0 0 1rem;
    border-bottom: 1px solid var(--border);
  }
  .vhead {
    margin: 0 0 0.625rem;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    font-size: 1.0625rem;
    letter-spacing: -0.01em;
  }
  .vhead b {
    font-weight: 650;
  }
  .verdict .vhead b {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }
  .verdict .vhead b::before {
    content: '';
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--skip, #c80);
  }
  .verdict.keep .vhead b::before {
    background: var(--keep, #1a8f4c);
  }
  .verdict.unsub .vhead b::before {
    background: var(--unsub, #d33);
  }
  .vhead span {
    color: var(--muted, GrayText);
    font-size: 0.8125rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .score .vhead {
    font-size: 0.9375rem;
    margin-bottom: 0.5rem;
  }
  .score .vhead span {
    font-size: 0.75rem;
  }
  .reasons {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.375rem;
    font-size: 0.875rem;
  }
  .reasons li {
    display: flex;
    gap: 0.625rem;
    align-items: baseline;
  }
  .pts {
    flex: none;
    min-width: 1.75rem;
    font-size: 0.8125rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--muted, GrayText);
  }
  .plus .pts {
    color: var(--keep, #1a8f4c);
  }
  .minus .pts {
    color: var(--unsub, #d33);
  }

  .watched {
    margin: 0 0 1.5rem;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.375rem;
    font-size: 0.8125rem;
  }
  .watched li {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    min-width: 0;
  }
  .watched a,
  .watched span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: inherit;
  }
  .watched .short {
    flex: none;
    margin-right: auto;
  }
  .watched time {
    flex: none;
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }

  /* Other numbers: hairline-separated label/value rows. */
  .facts {
    margin: 0;
    font-size: 0.875rem;
  }
  .facts div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border);
  }
  .facts div:last-child {
    border-bottom: 0;
  }
  .facts dt {
    color: var(--muted, GrayText);
  }
  .facts dd {
    margin: 0;
    font-weight: 550;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .periods {
    width: 100%;
    margin: 0 0 1.5rem;
    border-collapse: collapse;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  .periods th,
  .periods td {
    padding: 0.5rem 0.375rem;
    text-align: right;
    border-bottom: 1px solid var(--border, rgb(128 128 128 / 0.2));
    white-space: nowrap;
  }
  .periods th:first-child {
    text-align: left;
    padding-left: 0;
  }
  .periods td:last-child {
    padding-right: 0;
  }
  .periods thead th {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted, GrayText);
  }
  .periods tbody th {
    font-weight: 500;
  }
  .periods tbody tr:last-child th,
  .periods tbody tr:last-child td {
    border-bottom: 0;
  }
  .fill {
    display: block;
    height: 4px;
    border-radius: 2px;
    background: var(--accent, currentColor);
    min-width: 1px;
  }
  .cell {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.625rem;
  }
  .val {
    flex: none;
    min-width: 3.2rem;
    text-align: right;
  }
  .track {
    flex: none;
    width: 3.5rem;
  }
  .flow {
    --timeline-height: 5rem;
    margin-bottom: 0.25rem;
  }
  .flow + .note {
    margin: 0 0 1.5rem;
  }
  .yearly {
    margin: 0 0 1.5rem;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.5rem;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .yearly li {
    display: grid;
    grid-template-columns: 2.75rem 1fr auto;
    align-items: center;
    gap: 0.75rem;
  }
  .yl {
    color: var(--muted, GrayText);
  }
  .yv {
    min-width: 7.5rem;
    text-align: right;
  }

  .compact h3 {
    margin-bottom: 0.375rem;
  }
  .compact .verdict,
  .compact .periods,
  .compact .yearly,
  .compact .flow + .note {
    margin-bottom: 1.125rem;
  }
  .compact .reasons {
    font-size: 0.8125rem;
  }
  .compact .periods {
    font-size: 0.8125rem;
  }
  .compact .flow {
    --timeline-height: 4rem;
  }

  @container (max-width: 30rem) {
    .periods .track {
      display: none;
    }
    .periods .bar {
      width: auto;
    }
    .periods th,
    .periods td {
      padding: 0.5rem 0.3rem;
    }
    .yv {
      min-width: 0;
    }
  }
</style>
