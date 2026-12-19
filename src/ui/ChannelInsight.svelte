<script lang="ts">
  import { RECOMMEND_KEY, VERDICT_CUT, yearlyOf } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { pct, ymd } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import FormatSplit from './FormatSplit.svelte'
  import Timeline from './Timeline.svelte'
  import YouTubeAttribution from './YouTubeAttribution.svelte'
  import EstimateChip from './EstimateChip.svelte'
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

  /** One dot per point, up to four. */
  const pips = (points: number) =>
    Array.from({ length: Math.min(Math.abs(points), 4) }, (_, i) => i)
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

  const years = $derived(s.history ? yearlyOf(s.history) : [])
  /** Bars are watch time when the lengths are known, watches otherwise. */
  const byTime = $derived(years.some((y) => (y.sec ?? 0) > 0))
  const yearSize = (y: { count: number; sec?: number }) => (byTime ? (y.sec ?? 0) : y.count)
  const yearMax = $derived(Math.max(0, ...years.map(yearSize)))
  /** Score breakdown: the card shows the numbers toned; the reasons with their points go here. */
  const reasons = $derived(assessment?.reasons.filter((r) => r.source !== 'api') ?? [])
  /** Channel data from the YouTube API: listed for reference, outside the score. */
  const references = $derived(assessment?.reasons.filter((r) => r.source === 'api') ?? [])
  /** Gauge from -range to +range; the tinted zones are the verdict cut-offs. */
  const range = $derived(Math.max(VERDICT_CUT * 4, Math.ceil(Math.abs(assessment?.score ?? 0)) + 2))
  const zone = (n: number) => `${(n / (range * 2)) * 100}%`
  const markerAt = $derived(zone(Math.max(-range, Math.min(range, assessment?.score ?? 0)) + range))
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

{#snippet gauge(score: number)}
  <div class="gauge" aria-hidden="true" data-score={score}>
    <span class="zone unsub" style:width={zone(range - VERDICT_CUT)}></span>
    <span class="zone skip" style:width={zone(VERDICT_CUT * 2)}></span>
    <span class="zone keep" style:width={zone(range - VERDICT_CUT)}></span>
    <span class="marker" style:left={markerAt}></span>
  </div>
{/snippet}

{#snippet reasonList()}
  {#if reasons.length > 0}
    <ul class="reasons">
      {#each reasons as r, i (i)}
        <li class:plus={r.points > 0} class:minus={r.points < 0}>
          <span class="pts" aria-hidden="true">
            {#if r.points === 0}·{:else}
              {#each pips(r.points) as k (k)}<i></i>{/each}
            {/if}
          </span>
          <span class="sr-only">{signed(r.points)}</span>
          <span>{r.text}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if references.length > 0}
    <p class="ref-label">{t('derived.reference')}</p>
    <ul class="reasons">
      {#each references as r, i (i)}
        <li>
          <span class="pts" aria-hidden="true">·</span>
          <span>{r.text}</span>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<div class="insight" class:compact>
  <p class="derived"><EstimateChip /></p>
  {#if assessment && !compact}
    <section class="verdict {assessment.verdict}" aria-label={t('insight.recommendation')}>
      <p class="vhead">
        <b>{t(RECOMMEND_KEY[assessment.verdict])}</b>
        <span>{t('insight.score', { score: signed(assessment.score) })}</span>
      </p>
      {@render gauge(assessment.score)}
      {@render reasonList()}
    </section>
  {:else if assessment}
    <section class="score {assessment.verdict}" aria-label={t('insight.scoreLabel')}>
      <p class="vhead">
        <b>{t('insight.score', { score: signed(assessment.score) })}</b>
        <span>{t('insight.cut', { n: VERDICT_CUT })}</span>
      </p>
      {@render gauge(assessment.score)}
      {@render reasonList()}
    </section>
  {/if}

  {#if s.formats && s.totalWatches > 0}
    <FormatSplit rows={formatRows} />
  {/if}

  {#if s.history && assessment}
    {#if !compact}
      <h3>{t('insight.flow')}</h3>
      <div class="flow">
        <Timeline history={s.history} peak={assessment.peak} passion={assessment.passion} callout />
      </div>
    {/if}
    {#if yearMax > 0}
      <h3>{t('insight.byYear')}</h3>
      <ul class="yearly">
        {#each years as y (y.year)}
          <li>
            <span class="yl">{y.year}</span>
            <span class="ybar">
              {#if yearSize(y) > 0}
                <span class="fill" style:width="{(yearSize(y) / yearMax) * 100}%"></span>
              {/if}
            </span>
            <span class="yv">
              {byTime
                ? t('common.about', { value: l().duration(y.sec ?? 0) })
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
      {#if a?.videoCount !== undefined}
        <div>
          <dt>{t('insight.videoCount')}</dt>
          <dd>{t('unit.videos', { n: a.videoCount })}</dd>
        </div>
      {/if}
    </dl>
    {#if a}
      <!-- The upload number above (the last row) comes from YouTube: credited at its edge. -->
      <div class="mt-1 flex justify-end">
        <YouTubeAttribution channelId={report.channelId} />
      </div>
    {/if}
  {/if}
</div>

<style>
  .insight {
    container-type: inline-size;
    min-width: 0;
  }
  h3 {
    margin: 0 0 var(--space-2);
    padding: 0 var(--space-1);
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
    color: var(--ink-2);
  }
  .note {
    margin: 0 0 var(--space-6);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  /* Whose numbers these are: once, above them. */
  .derived {
    margin: 0 0 var(--space-3);
    padding: 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    line-height: var(--leading-snug);
  }
  .ref-label {
    margin: var(--space-3) 0 var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: 700;
    line-height: var(--leading-compact);
  }

  /* Verdict: a plain header line; the decision colour is only a small dot. */
  .verdict,
  .score {
    margin: 0 0 var(--space-6);
    padding: var(--space-4) var(--space-5) var(--space-5);
    border: 2px solid var(--line);
    border-radius: var(--radius-xl);
  }
  .vhead {
    margin: 0 0 var(--space-3);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-4);
    font-size: var(--text-22);
    line-height: var(--leading-snug);
  }
  .vhead b {
    font-family: var(--font-display);
    font-weight: 400;
  }
  .verdict .vhead b {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .verdict .vhead b::before {
    content: '';
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 50%;
    background: var(--yellow);
  }
  .verdict.keep .vhead b::before {
    background: var(--green);
  }
  .verdict.unsub .vhead b::before {
    background: var(--red);
  }
  .vhead span {
    color: var(--muted);
    font-size: var(--text-sm);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .score .vhead {
    font-size: var(--text-xl);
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
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: var(--space-half);
    width: 2rem;
    align-self: center;
    color: var(--muted);
  }
  .pts i {
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 50%;
    background: currentColor;
  }
  .plus .pts {
    color: var(--green-ink);
  }
  .minus .pts {
    color: var(--red-ink);
  }

  /* Score gauge: unsubscribe | undecided | keep zones, a marker at the score. */
  .gauge {
    position: relative;
    display: flex;
    gap: var(--space-half);
    height: 0.75rem;
    margin: 0 0 var(--space-4);
  }
  .zone {
    flex: none;
    border-radius: var(--radius-full);
  }
  .zone.unsub {
    background: var(--red-soft);
  }
  .zone.skip {
    background: var(--yellow-soft);
  }
  .zone.keep {
    background: var(--green-soft);
  }
  .marker {
    position: absolute;
    top: 50%;
    width: 1.25rem;
    height: 1.25rem;
    translate: -50% -50%;
    border-radius: 50%;
    background: var(--surface);
    border: 4px solid var(--yellow);
  }
  .keep .marker {
    border-color: var(--green);
  }
  .unsub .marker {
    border-color: var(--red);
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
    color: var(--muted);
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
    border-bottom: 2px solid var(--line);
  }
  .facts div:last-child {
    border-bottom: 0;
  }
  .facts dt {
    color: var(--muted);
  }
  .facts dd {
    margin: 0;
    font-weight: 700;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .ybar {
    display: block;
    height: 0.75rem;
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: var(--radius-full);
    background: var(--blue);
    min-width: 0.75rem;
  }
  .flow {
    --timeline-height: 5rem;
    margin-bottom: var(--space-6);
  }
  .yearly {
    margin: 0 0 var(--space-6);
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-2);
    font-size: var(--text-sm);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .yearly li {
    display: grid;
    grid-template-columns: 2.75rem 1fr auto;
    align-items: center;
    gap: var(--space-3);
  }
  .yl {
    color: var(--muted);
    font-weight: 700;
  }
  .yv {
    min-width: 7.5rem;
    text-align: right;
  }

  .compact h3 {
    margin-bottom: var(--space-2);
  }
  .compact .verdict,
  .compact .yearly {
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

  /* Classic design: hairline sections, smaller dots and gauge, thin year bars */
  :global([data-design='classic']) h3 {
    padding: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-snug);
    letter-spacing: var(--tracking-wide);
  }
  :global([data-design='classic']) .derived {
    padding: 0;
  }
  :global([data-design='classic']) .ref-label {
    font-weight: 600;
  }
  :global([data-design='classic']) .verdict,
  :global([data-design='classic']) .score {
    padding: 0 0 var(--space-4);
    border-width: 0 0 1px;
    border-radius: 0;
  }
  :global([data-design='classic']) .vhead {
    font-size: var(--text-lg);
    line-height: inherit;
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .vhead b {
    font-family: inherit;
    font-weight: 650;
  }
  :global([data-design='classic']) .verdict .vhead b::before {
    width: 0.5rem;
    height: 0.5rem;
    background: var(--skip);
  }
  :global([data-design='classic']) .verdict.keep .vhead b::before {
    background: var(--keep);
  }
  :global([data-design='classic']) .verdict.unsub .vhead b::before {
    background: var(--unsub);
  }
  :global([data-design='classic']) .score .vhead {
    font-size: var(--text-base);
  }
  :global([data-design='classic']) .gauge {
    height: 0.625rem;
  }
  :global([data-design='classic']) .zone.unsub {
    background: color-mix(in srgb, var(--unsub) 38%, transparent);
  }
  :global([data-design='classic']) .zone.skip {
    background: var(--surface-2);
  }
  :global([data-design='classic']) .zone.keep {
    background: color-mix(in srgb, var(--keep) 38%, transparent);
  }
  :global([data-design='classic']) .marker {
    width: 1rem;
    height: 1rem;
    border: 3px solid var(--skip);
    box-shadow: var(--shadow-sm);
  }
  :global([data-design='classic']) .keep .marker {
    border-color: var(--keep);
  }
  :global([data-design='classic']) .unsub .marker {
    border-color: var(--unsub);
  }
  /* Width only: the last row's `border-bottom: 0` keeps it hidden. */
  :global([data-design='classic']) .facts div {
    border-bottom-width: 1px;
  }
  :global([data-design='classic']) .facts dd {
    font-weight: 550;
  }
  :global([data-design='classic']) .ybar {
    height: auto;
    border-radius: 0;
    background-color: transparent;
    overflow: visible;
  }
  :global([data-design='classic']) .fill {
    height: 4px;
    border-radius: var(--radius-2xs);
    min-width: 1px;
  }
  :global([data-design='classic']) .yearly,
  :global([data-design='classic']) .yl {
    font-weight: inherit;
  }
</style>
