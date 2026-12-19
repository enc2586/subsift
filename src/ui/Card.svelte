<script lang="ts" module>
  import type { Suggestion } from '../lib/types'
  import type { MessageKey } from '../lib/i18n.svelte'

  export const SUGGESTION_KEY = {
    never: 'suggest.never',
    stale: 'suggest.stale',
    inactive: 'suggest.inactive',
    rare: 'suggest.rare',
    neutral: 'suggest.neutral',
    frequent: 'suggest.frequent',
  } as const satisfies Record<Suggestion, MessageKey>
</script>

<script lang="ts">
  import Icon from './Icon.svelte'
  import { Badge } from '$ui/primitives/badge'
  import { SvelteSet } from 'svelte/reactivity'
  import type { UploadedVideo } from '../lib/analysis'
  import { dormancyAlert, RECOMMEND_KEY } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { CLASSIC } from '../lib/design'
  import { avatarColor, clock, hueOf, initial } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import { formatLean } from '../lib/format-split'
  import Sparkline from './Sparkline.svelte'
  import Timeline from './Timeline.svelte'
  import YouTubeAttribution from './YouTubeAttribution.svelte'
  import EstimateChip from './EstimateChip.svelte'

  interface Props {
    report: ChannelReport
    /** Reference time for relative dates (meta.now = latest watch in history). */
    now: number
    /** Recommendation with reasons (DeckState.assess). */
    assessment?: Assessment
    /** Channel avatar (hosted lookups). Falls back to a letter avatar. */
    thumbnailUrl?: string
    /** Subscriber count (hosted lookups). Hidden when undefined. */
    subscriberCount?: number
    /** "@name" (YouTube API). */
    handle?: string
    /** Newest uploads, newest first (hosted lookups). */
    uploads?: UploadedVideo[]
    /**
     * Thumbnails of the videos I watched come from i.ytimg.com. Only once the person has turned on
     * channel lookups (channel info exists), so a plain file import makes no outside request.
     */
    remoteImages?: boolean
    /** The channel lookup found no such channel (before the report itself knows it). */
    missing?: boolean
  }

  let {
    report,
    now,
    assessment,
    thumbnailUrl,
    subscriberCount,
    handle,
    uploads,
    remoteImages = false,
    missing = false,
  }: Props = $props()

  /** Upload dates are relative to today, not to the latest watch in the history. */
  const today = Date.now()
  const uploadMeta = (v: UploadedVideo) =>
    v.viewCount === undefined
      ? l().relative(v.publishedAt, today)
      : t('card.uploadMeta', {
          views: l().compact(v.viewCount),
          ago: l().relative(v.publishedAt, today),
        })
  const failedThumbs = new SvelteSet<string>()
  /** The newest watches that still have a video: a thumbnail each. */
  const watched = $derived(
    remoteImages ? report.stats.recentVideos.filter((v) => v.videoId).slice(0, 4) : [],
  )
  const ytThumb = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`
  // "0분" under "0회" says nothing; a length only shows once something was watched.
  const time = (sec: number | undefined) => (sec ? l().shortDuration(sec) : null)

  const s = $derived(report.stats)
  /** The channel itself stopped uploading (or has nothing left): said before any number. */
  const dormant = $derived(dormancyAlert(report.activity, l(), !!report.gone || missing))
  let imgFailed = $state(false)
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
  /** Anything on this card that comes from YouTube: it then says so (one logo, under the name). */
  const fromYouTube = $derived(
    !!thumbnailUrl ||
      !!handle ||
      subscriberCount !== undefined ||
      (uploads?.length ?? 0) > 0 ||
      watched.length > 0,
  )
  /**
   * The numbers of this channel. With an assessment each is toned by the side it speaks for (the
   * reasons live in these numbers); without one they are plain.
   */
  const tiles = $derived.by(() => {
    if (assessment) return assessment.tiles
    const { relative } = l()
    return [
      {
        key: 'year',
        label: t('tile.365d'),
        value: t('unit.watches', { n: s.watches365d }),
        sub: time(s.watchTime365dSec),
        tone: 'neutral',
      },
      {
        key: '90d',
        label: t('tile.90d'),
        value: t('unit.watches', { n: s.watches90d }),
        sub: time(s.watchTime90dSec),
        tone: 'neutral',
      },
      {
        key: 'last',
        label: t('tile.last'),
        value: s.lastWatchedAt === null ? t('tile.never') : relative(s.lastWatchedAt, now),
        sub: report.activity
          ? report.activity.lastUploadAt === null
            ? t('tile.noUploads')
            : t('tile.uploaded', {
                ago: relative(report.activity.lastUploadAt, report.activity.asOf),
              })
          : null,
        tone: 'neutral',
      },
      {
        key: 'total',
        label: t('tile.all'),
        value: t('unit.watches', { n: s.totalWatches }),
        sub: time(s.watchTimeSec),
        tone: 'neutral',
      },
    ] as { key: string; label: string; value: string; sub?: string | null; tone: string }[]
  })
  /** Shorts vs long-form: the last year, else the whole history. Hidden when lengths are unknown. */
  const split = $derived.by(() => {
    const f = s.formats
    if (!f) return null
    const year = f.short365d + f.long365d > 0
    const c = year ? { short: f.short365d, long: f.long365d } : { short: f.short, long: f.long }
    const lean = formatLean(c)
    return lean && { ...c, lean, year }
  })
  const LEAN_SHORT = {
    short: 'card.leanShort',
    long: 'card.leanLong',
    even: 'card.leanEven',
  } as const
  /** One badge: the verdict when there is an assessment, else the suggestion. */
  /**
   * The card has a fixed height and never scrolls. When the content is taller (phones), the bottom
   * edge fades out instead of cutting through it.
   */
  let clipped = $state(false)
  function watchOverflow(el: HTMLElement) {
    const ro = new ResizeObserver(() => (clipped = el.scrollHeight > el.clientHeight + 1))
    ro.observe(el)
    for (const child of el.children) ro.observe(child)
    return () => ro.disconnect()
  }
  /**
   * The recommendation line: a status icon and coloured text (red for unsubscribe, green for keep).
   * Classic: a badge in that tone (plain for hold) at the start of the byline.
   */
  type Rec = 'keep' | 'unsub' | 'hold'
  const REC_OF: Record<string, Rec> = {
    keep: 'keep',
    unsub: 'unsub',
    never: 'unsub',
    stale: 'unsub',
    inactive: 'unsub',
    frequent: 'keep',
  }
  const REC_ICON = { keep: 'check', unsub: 'x', hold: 'clock' } as const
  const rec = $derived<Rec>(REC_OF[assessment?.verdict ?? report.suggestion] ?? 'hold')
  const recText = $derived(
    assessment ? t(RECOMMEND_KEY[assessment.verdict]) : t(SUGGESTION_KEY[report.suggestion]),
  )
</script>

<article
  class="card"
  class:clipped
  data-suggestion={report.suggestion}
  data-verdict={assessment?.verdict}
  {@attach watchOverflow}
>
  <header>
    <div
      class="avatar channel-avatar"
      style:--av={CLASSIC ? undefined : avatarColor(report.channelId)}
      style:--hue={CLASSIC ? hueOf(report.channelId) : undefined}
      aria-hidden="true"
    >
      {#if showImg}
        <img
          src={thumbnailUrl}
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
          draggable="false"
          onerror={() => (imgFailed = true)}
        />
      {:else}
        {initial(report.title)}
      {/if}
    </div>
    <div class="head">
      <h2 class={CLASSIC ? 'title' : 'title font-display'} title={report.title}>{report.title}</h2>
      {#if CLASSIC}
        <p class="byline">
          <Badge
            variant={rec === 'hold' ? undefined : rec}
            class="{assessment ? 'verdict' : 'suggestion'} relative ml-4 flex-none"
          >
            {recText}
          </Badge>
          {@render parts()}
        </p>
      {:else}
        <p class="rec {rec}">
          <span class="rec-ic"><Icon name={REC_ICON[rec]} size={14} /></span>
          {recText}
          {#if assessment}<span class="rec-group">{t(SUGGESTION_KEY[report.suggestion])}</span>{/if}
        </p>
      {/if}
    </div>
  </header>

  {#snippet parts()}
    {#if assessment}<span class="part">{t(SUGGESTION_KEY[report.suggestion])}</span>{/if}
  {/snippet}
  {#if fromYouTube}
    <!-- YouTube's own facts on one line, credited at its end: "@handle · 94만명    제공 YouTube". -->
    <div class="source">
      <p class="yt-facts">
        {#if handle}<span class="part handle" title={handle}><span>{handle}</span></span>{/if}
        {#if subscriberCount !== undefined}
          <span class="part subs">
            {#if t('card.subscribersSr')}<span class="sr-only">
                {t('card.subscribersSr')}
              </span>{/if}{t('card.subscribers', { n: l().compact(subscriberCount) })}
          </span>
        {/if}
      </p>
      <YouTubeAttribution channelId={report.channelId} />
    </div>
  {/if}

  {#if dormant}
    <p class="dormant" role="note">
      <Icon name="alert" size={CLASSIC ? 14 : 16} />
      <span>{dormant}</span>
    </p>
  {/if}

  <dl class="tiles" class:six={tiles.length === 6} aria-label={t('card.statsLabel')}>
    {#each tiles as h (h.key)}
      <div class={h.tone} data-key={h.key}>
        <dt>
          {#if h.tone !== 'neutral'}
            <Icon
              name={h.tone === 'good' ? 'plus' : 'minus'}
              size={CLASSIC ? 12 : 14}
              class="sign"
            />
            <span class="sr-only">
              {h.tone === 'good' ? t('card.reasonKeep') : t('card.reasonUnsub')}
            </span>
          {/if}
          <span class="label">{h.label}</span>
        </dt>
        <dd>{h.value}</dd>
        {#if h.sub}<dd class="sub">{h.sub}</dd>{/if}
      </div>
    {/each}
  </dl>

  {#if split}
    <p class="formats">
      <Badge variant={split.lean === 'even' ? 'default' : split.lean}>
        {t(LEAN_SHORT[split.lean])}
      </Badge>
      <span>
        {t(split.year ? 'card.formatsYear' : 'card.formatsAll', {
          short: split.short,
          long: split.long,
        })}
      </span>
    </p>
  {/if}

  <p class="derived"><EstimateChip /></p>

  <div class="chart">
    {#if s.totalWatches === 0}
      <!-- An empty plot reads as "loading"; say what it means instead. -->
      <p class="empty muted">{t('card.noHistory')}</p>
    {:else if s.history && assessment}
      <Timeline history={s.history} peak={assessment.peak} passion={assessment.passion} />
    {:else}
      <Sparkline values={s.monthly} />
    {/if}
  </div>

  {#if watched.length > 0}
    <section class="videos watched">
      <h3>{t('card.watched')}</h3>
      <ul>
        {#each watched as v, i (i)}
          <li>
            <div class="thumb">
              {#if !failedThumbs.has(`w:${v.videoId}`)}
                <img
                  src={ytThumb(v.videoId!)}
                  alt=""
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  draggable="false"
                  onerror={() => failedThumbs.add(`w:${v.videoId}`)}
                />
              {/if}
              {#if v.short}<span class="len">{t('common.shorts')}</span>{/if}
            </div>
            <p class="vtitle one" title={v.title}>{v.title || t('common.untitled')}</p>
            <p class="vmeta">{l().relative(v.watchedAt, now)}</p>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if uploads && uploads.length > 0}
    <section class="videos uploads">
      <h3>{t('card.uploads')}</h3>
      <ul>
        {#each uploads as v (v.id)}
          <li>
            <div class="thumb">
              {#if v.thumbnailUrl && !failedThumbs.has(v.id)}
                <img
                  src={v.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  draggable="false"
                  onerror={() => failedThumbs.add(v.id)}
                />
              {/if}
              {#if v.durationSec !== undefined && v.durationSec > 0}
                <span class="len">{clock(v.durationSec)}</span>
              {/if}
            </div>
            <p class="vtitle" title={v.title}>{v.title}</p>
            <p class="vmeta">
              {uploadMeta(v)}
            </p>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</article>

<style>
  .card {
    position: relative;
    box-sizing: border-box;
    height: 100%;
    display: flex;
    flex-direction: column;
    --pad: var(--space-5);
    --gap: var(--space-4);
    gap: var(--gap);
    padding: var(--pad);
    background: var(--raised);
    color: var(--fg);
    border: 2px solid var(--line);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-float);
    overflow: hidden;
    container: card / size;
    user-select: none;
    -webkit-user-select: none;
  }

  /* Content keeps its own height (no squeezing into each other); the overflow is clipped. */
  .card > * {
    flex-shrink: 0;
  }
  /* Taller content than the card (phones): the bottom edge fades out instead of being cut. */
  .card.clipped::after {
    content: '';
    position: absolute;
    inset: auto 0 0 0;
    height: 4.5rem;
    background: linear-gradient(to bottom, transparent, var(--raised) 90%);
    pointer-events: none;
  }

  header {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }
  .avatar {
    --avatar-size: 4rem;
    --avatar-font: var(--text-2xl);
    margin: var(--space-1);
    font-family: var(--font-display);
    font-weight: 400;
  }
  .head {
    min-width: 0;
    display: grid;
    gap: var(--space-1);
  }
  .title {
    font-size: var(--text-26);
    line-height: var(--leading-tight);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  /* Recommendation: a status circle on a soft fill, then coloured text (a status, not a button). */
  .rec {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
    color: var(--ink-2);
  }
  .rec-ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    border-radius: 50%;
    background: var(--tint);
  }
  .rec.unsub {
    color: var(--red-ink);
  }
  .rec.unsub .rec-ic {
    background: var(--red-soft);
  }
  .rec.keep {
    color: var(--green-ink);
  }
  .rec.keep .rec-ic {
    background: var(--green-soft);
  }
  /* Where the numbers come from: one line whatever the handle's length (it shrinks to an ellipsis). */
  /* The group the channel falls in, after the recommendation: ours, so it stays up here, away
     from YouTube's facts below. */
  .rec-group {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--ink-3);
  }
  /* YouTube's data row, right under the header that carries its picture: the handle and
     subscribers on the left, the credit at the right edge (8px clear space at least). */
  .source {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
    margin-top: calc(var(--gap) * -0.5);
  }
  .yt-facts {
    display: flex;
    align-items: center;
    min-width: 0;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }
  .part {
    flex: none;
  }
  .part + .part::before {
    content: '·';
    display: inline-block;
    width: 1.25rem;
    text-align: center;
  }
  .yt-facts > .handle {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
  }
  /* Inner span clips, so the separator dot outside the handle stays visible. */
  .handle > span {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The channel stopped uploading: said before any number, on a soft red tile. */
  .dormant {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--red-soft);
    color: var(--red-ink);
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-snug);
  }
  .dormant :global(svg) {
    flex: none;
  }
  .dormant span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Numbers: tint tiles, Jua values. A bad value is red-ink; the sign beside the label says the
     same without colour. */
  .tiles {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
    font-variant-numeric: tabular-nums;
  }
  .tiles div {
    min-width: 0;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  @container card (min-width: 441px) {
    .tiles.six {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  .tiles dt {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }
  .tiles .label {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tiles dt :global(.sign) {
    flex: none;
  }
  .tiles .good dt :global(.sign) {
    color: var(--green-ink);
  }
  .tiles .bad dt :global(.sign) {
    color: var(--red-ink);
  }
  .tiles dd {
    margin: var(--space-1) 0 0;
    font-family: var(--font-display);
    font-size: var(--text-3xl);
    line-height: var(--leading-none);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  @container card (max-width: 400px) {
    .tiles dd {
      font-size: var(--text-2xl);
    }
  }
  .tiles .good dd:not(.sub) {
    color: var(--green-ink);
  }
  .tiles .bad dd:not(.sub) {
    color: var(--red-ink);
  }
  .tiles dd.sub {
    margin: var(--space-1) 0 0;
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: 500;
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }

  .formats {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }
  .formats span {
    color: var(--ink-3);
  }

  /* Whose numbers the tiles are (Subsift's, not YouTube's): one quiet line under them. */
  .derived {
    margin: calc(var(--space-2) * -1) 0 0;
    font-size: var(--text-xs);
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }

  /* The chart takes the room the card has left, and is never shorter than its own parts (a legend
     that wraps onto two lines included). */
  .chart {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
  }
  .empty {
    margin: 0;
    font-size: var(--text-base);
    line-height: var(--leading-normal);
  }
  .chart :global(figure) {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
  }
  /* The plot grows; the LayerChart inside fills it (it measures its box, not its content). */
  .chart :global(.timeline-plot),
  .chart :global(.spark-plot) {
    flex: 1 0 auto;
  }
  .videos h3 {
    margin: 0 0 var(--space-2);
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }
  .videos ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    /* As many columns as fit; only the first row is shown. */
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    grid-template-rows: auto;
    grid-auto-rows: 0;
    column-gap: var(--space-2);
    overflow: hidden;
  }
  /* What I watched is a glance, not a list to read: smaller tiles, one line of title. */
  .watched ul {
    grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
  }
  .videos li {
    min-width: 0;
  }
  .thumb {
    position: relative;
    aspect-ratio: 16 / 10;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--tint);
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    pointer-events: none;
  }
  .len {
    position: absolute;
    right: var(--space-1);
    bottom: var(--space-1);
    padding: 0 var(--space-1);
    border-radius: var(--radius-xs);
    background: rgb(10 16 21 / 0.72);
    color: #fff;
    font-size: var(--text-xs);
    font-weight: 700;
    line-height: var(--leading-snug);
    font-variant-numeric: tabular-nums;
  }
  .vtitle {
    margin: var(--space-2) 0 0;
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-snug);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .vtitle.one {
    -webkit-line-clamp: 1;
    line-clamp: 1;
  }
  .vmeta {
    margin: var(--space-half) 0 0;
    font-size: var(--text-xs);
    color: var(--ink-3);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Short cards (phone landscape): drop the least important parts so nothing clips. */
  @container card (max-height: 760px) {
    .watched + .uploads {
      display: none;
    }
  }
  @container card (max-height: 600px) {
    .videos {
      display: none;
    }
  }
  @container card (max-height: 480px) {
    .tiles:not(.six) div:nth-child(n + 5) {
      display: none;
    }
    .chart :global(figcaption) {
      display: none;
    }
  }
  /* Two columns, short: keep two full rows. (Three columns are two rows already.) */
  @container card (max-height: 480px) and (max-width: 380px) {
    .tiles.six div:nth-child(n + 5) {
      display: none;
    }
  }
  @container card (max-height: 400px) {
    .chart,
    .tiles dd.sub {
      display: none;
    }
  }
  @container card (max-height: 300px) {
    .formats,
    .rec-group,
    .yt-facts,
    :global([data-design='classic']) .part {
      display: none;
    }
  }

  /* Classic design: a hairline card, a one-line byline with the badge, numbers in a hairline grid,
     sizes that follow the card's width. */
  :global([data-design='classic']) .card {
    --pad: clamp(1.25rem, 5cqw, 1.75rem);
    --gap: clamp(1rem, 3.5cqh, 1.5rem);
    border-width: 1px;
    border-radius: var(--radius-xl);
  }
  :global([data-design='classic']) .avatar {
    --avatar-size: clamp(3rem, 13cqw, 4.25rem);
    --avatar-font: clamp(1.25rem, 5.5cqw, 1.75rem);
    margin: 0;
    font-family: inherit;
    font-weight: 600;
  }
  :global([data-design='classic']) .head {
    gap: var(--space-2);
  }
  :global([data-design='classic']) .title {
    font-size: clamp(1.25rem, 5.25cqw, 1.625rem);
    letter-spacing: var(--tracking-tight);
    font-weight: 700;
  }
  /* One line whatever the handle's length, so the header never grows and the content below it
     never shifts: the handle shrinks and ends in an ellipsis, the other parts keep their size. */
  .byline {
    display: flex;
    align-items: center;
    min-width: 0;
    white-space: nowrap;
    /* Every item is indented by the separator's room; the first one is pulled back out. */
    margin-left: calc(var(--space-4) * -1);
    clip-path: inset(0 0 0 0.875rem);
    font-size: var(--text-sm);
    letter-spacing: var(--tracking-wide);
    color: var(--muted);
  }
  .byline > * {
    position: relative;
    flex: none;
    margin-left: var(--space-4);
  }
  /* Plain text parts separated by a middle dot (none before the first one after the badge). */
  .byline .part + .part::before {
    position: absolute;
    right: 100%;
    width: 0.875rem;
  }
  :global([data-design='classic']) .yt-facts {
    letter-spacing: var(--tracking-wide);
  }
  :global([data-design='classic']) .yt-facts .part + .part::before {
    width: 0.875rem;
  }
  /* The channel stopped uploading: a thin band through the card, past its padding to both edges,
     sitting closer to the header than the usual gap. */
  :global([data-design='classic']) .dormant {
    margin: calc(var(--gap) * -0.5) calc(var(--pad) * -1);
    padding: var(--space-2) var(--pad);
    border-block: 1px solid color-mix(in srgb, var(--unsub) 28%, transparent);
    border-radius: 0;
    background: color-mix(in srgb, var(--unsub) 9%, var(--surface));
    color: color-mix(in srgb, var(--unsub) 88%, var(--fg));
    font-weight: 600;
    letter-spacing: var(--tracking-wide);
  }
  /* Numbers: a grid separated by hairlines, no boxes. */
  :global([data-design='classic']) .tiles {
    gap: 0;
    border-block: 1px solid var(--border);
  }
  :global([data-design='classic']) .tiles div {
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-4);
    border-top: 1px solid var(--border);
    border-left: 1px solid var(--border);
    border-radius: 0;
    background-color: transparent;
  }
  :global([data-design='classic']) .tiles div:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
  :global([data-design='classic']) .tiles div:nth-child(-n + 2) {
    border-top: 0;
  }
  /* Wide cards with six tiles: three columns from a narrower card. */
  @container card (min-width: 381px) {
    :global([data-design='classic']) .tiles.six {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    :global([data-design='classic']) .tiles.six div {
      padding-left: var(--space-4);
      border-left: 1px solid var(--border);
      border-top: 1px solid var(--border);
    }
    :global([data-design='classic']) .tiles.six div:nth-child(3n + 1) {
      padding-left: 0;
      border-left: 0;
    }
    :global([data-design='classic']) .tiles.six div:nth-child(-n + 3) {
      border-top: 0;
    }
  }
  :global([data-design='classic']) .tiles dt {
    font-size: var(--text-xs);
    font-weight: inherit;
    line-height: inherit;
    letter-spacing: var(--tracking-wide);
  }
  /* A little toward the text colour, so the value reads well on both themes. */
  :global([data-design='classic']) .tiles .good dd:not(.sub) {
    color: color-mix(in srgb, var(--keep) 82%, var(--fg));
  }
  :global([data-design='classic']) .tiles .bad dd:not(.sub) {
    color: color-mix(in srgb, var(--unsub) 82%, var(--fg));
  }
  :global([data-design='classic']) .tiles dd {
    margin: var(--space-half) 0 0;
    font-family: inherit;
    font-size: clamp(1rem, 4cqw, 1.1875rem);
    font-weight: 650;
    line-height: inherit;
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .tiles dd.sub {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: 400;
    letter-spacing: var(--tracking-wide);
  }
  :global([data-design='classic']) .videos h3 {
    font-size: var(--text-xs);
    font-weight: 500;
    line-height: var(--leading-snug);
    letter-spacing: var(--tracking-wide);
  }
  :global([data-design='classic']) .videos ul {
    column-gap: var(--space-3);
  }
  :global([data-design='classic']) .watched ul {
    column-gap: var(--space-2);
  }
  :global([data-design='classic']) .thumb {
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-sm);
  }
  :global([data-design='classic']) .len {
    border-radius: var(--radius-2xs);
    background: rgb(0 0 0 / 0.78);
    font-weight: 600;
  }
  :global([data-design='classic']) .vtitle {
    font-weight: 600;
  }
</style>
