<script lang="ts">
  import { PASSION_MIN, RECOMMEND_KEY, VERDICT_CUT, yearlyOf } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { pct, ymd } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Timeline from './Timeline.svelte'
  import { Badge } from '$ui/primitives/badge'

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
        <b>{t(RECOMMEND_KEY[assessment.verdict])}</b>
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

  {#if s.formats && s.totalWatches > 0}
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
              <Badge class="mr-auto min-w-0 flex-none text-ellipsis text-inherit">
                {t('common.shorts')}
              </Badge>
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
    margin: 0 0 var(--space-2);
    font-size: var(--text-sm);
    font-weight: 600;
    letter-spacing: var(--tracking-wide);
    color: var(--muted, GrayText);
  }
  .note {
    margin: 0 0 var(--space-6);
    color: var(--muted, GrayText);
    font-size: var(--text-sm);
  }

  /* Verdict: a plain header line; the decision colour is only a small dot. */
  .verdict,
  .score {
    margin: 0 0 var(--space-6);
    padding: 0 0 var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .vhead {
    margin: 0 0 var(--space-3);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-4);
    font-size: var(--text-lg);
    letter-spacing: var(--tracking-snug);
  }
  .vhead b {
    font-weight: 650;
  }
  .verdict .vhead b {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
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
    font-size: var(--text-sm);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .score .vhead {
    font-size: var(--text-base);
    margin-bottom: var(--space-2);
  }
  .score .vhead span {
    font-size: var(--text-xs);
  }
  .reasons {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-md);
  }
  .reasons li {
    display: flex;
    gap: var(--space-3);
    align-items: baseline;
  }
  .pts {
    flex: none;
    min-width: 1.75rem;
    font-size: var(--text-sm);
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
    margin: 0 0 var(--space-6);
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .watched li {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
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
  .watched time {
    flex: none;
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }

  /* Other numbers: hairline-separated label/value rows. */
  .facts {
    margin: 0;
    font-size: var(--text-md);
  }
  .facts div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-4);
    padding: var(--space-2) 0;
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

  .fill {
    display: block;
    height: 4px;
    border-radius: var(--radius-2xs);
    background: var(--accent, currentColor);
    min-width: 1px;
  }
  .flow {
    --timeline-height: 5rem;
    margin-bottom: var(--space-1);
  }
  .flow + .note {
    margin: 0 0 var(--space-6);
  }
  .yearly {
    margin: 0 0 var(--space-6);
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .yearly li {
    display: grid;
    grid-template-columns: 2.75rem 1fr auto;
    align-items: center;
    gap: var(--space-3);
  }
  .yl {
    color: var(--muted, GrayText);
  }
  .yv {
    min-width: 7.5rem;
    text-align: right;
  }

  .compact h3 {
    margin-bottom: var(--space-2);
  }
  .compact .verdict,
  .compact .yearly,
  .compact .flow + .note {
    margin-bottom: var(--space-5);
  }
  .compact .reasons {
    font-size: var(--text-sm);
  }
  .compact .flow {
    --timeline-height: 4rem;
  }

  @container (max-width: 30rem) {
    .yv {
      min-width: 0;
    }
  }
</style>
