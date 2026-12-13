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
  import { SvelteSet } from 'svelte/reactivity'
  import type { UploadedVideo } from '../lib/analysis'
  import { dormancyAlert, VERDICT_KEY } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { clock, hueOf, initial } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import { formatLean } from '../lib/format-split'
  import Sparkline from './Sparkline.svelte'
  import Timeline from './Timeline.svelte'

  interface Props {
    report: ChannelReport
    /** Reference time for relative dates (meta.now = latest watch in history). */
    now: number
    /** Recommendation with reasons (DeckState.assess). */
    assessment?: Assessment
    /** Channel avatar (M4, YouTube API). Falls back to a letter avatar. */
    thumbnailUrl?: string
    /** Subscriber count (M4, YouTube API). Hidden when undefined. */
    subscriberCount?: number
    /** "@name" (YouTube API). */
    handle?: string
    /** Newest uploads, newest first (server analysis). */
    uploads?: UploadedVideo[]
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
  // "0분" under "0회" says nothing; a length only shows once something was watched.
  const time = (sec: number | undefined) => (sec ? l().shortDuration(sec) : null)

  const s = $derived(report.stats)
  /** The channel itself stopped uploading (or has nothing left): said before any number. */
  const dormant = $derived(dormancyAlert(report.activity, l(), !!report.gone || missing))
  const hue = $derived(hueOf(report.channelId))
  let imgFailed = $state(false)
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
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
  /** On the card the verdict stands alone, so it says that it is a recommendation. */
  const VERDICT_CHIP = {
    keep: 'card.recommendKeep',
    unsub: 'card.recommendUnsub',
    hold: VERDICT_KEY.hold,
  } as const
  const TONE: Record<string, string> = {
    keep: 'badge-keep',
    unsub: 'badge-unsub',
    never: 'badge-unsub',
    stale: 'badge-unsub',
    inactive: 'badge-unsub',
    frequent: 'badge-keep',
  }
</script>

<article
  class="card"
  class:clipped
  data-suggestion={report.suggestion}
  data-verdict={assessment?.verdict}
  {@attach watchOverflow}
>
  <header>
    <div class="avatar" style:--hue={hue} aria-hidden="true">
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
      <h2 class="title" title={report.title}>{report.title}</h2>
      <p class="byline">
        {#if assessment}
          <span class="badge verdict {TONE[assessment.verdict] ?? ''}">
            {t(VERDICT_CHIP[assessment.verdict])}
          </span>
          <span class="part">{t(SUGGESTION_KEY[report.suggestion])}</span>
        {:else}
          <span class="badge suggestion {TONE[report.suggestion] ?? ''}">
            {t(SUGGESTION_KEY[report.suggestion])}
          </span>
        {/if}
        {#if handle}<span class="part handle" title={handle}><span>{handle}</span></span>{/if}
        {#if subscriberCount !== undefined}
          <span class="part subs">
            {#if t('card.subscribersSr')}<span class="sr-only">
                {t('card.subscribersSr')}
              </span>{/if}{t('card.subscribers', { n: l().compact(subscriberCount) })}
          </span>
        {/if}
      </p>
    </div>
  </header>

  {#if dormant}
    <p class="alert alert-destructive dormant">
      <Icon name="alert" size={16} />
      <span>{dormant}</span>
    </p>
  {/if}

  <dl class="tiles" aria-label={t('card.statsLabel')}>
    {#each tiles as h (h.key)}
      <div class={h.tone} data-key={h.key}>
        <dt>
          {#if h.tone !== 'neutral'}
            <Icon name={h.tone === 'good' ? 'plus' : 'minus'} size={12} class="sign" />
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
      <b class="badge {split.lean === 'even' ? '' : `badge-${split.lean}`}">
        {t(LEAN_SHORT[split.lean])}
      </b>
      <span>
        {t(split.year ? 'card.formatsYear' : 'card.formatsAll', {
          short: split.short,
          long: split.long,
        })}
      </span>
    </p>
  {/if}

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

  {#if uploads && uploads.length > 0}
    <section class="uploads" aria-label={t('card.uploads')}>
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
    gap: clamp(1rem, 3.5cqh, 1.5rem);
    padding: clamp(1.25rem, 5cqw, 1.75rem);
    background: var(--surface);
    color: var(--fg);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
    container: card / size;
    user-select: none;
    -webkit-user-select: none;
  }

  /* Content keeps its own height (no squeezing into each other); the overflow is clipped. */
  .card > * {
    flex-shrink: 0;
  }
  .card.clipped::after {
    content: '';
    position: absolute;
    inset: auto 0 0 0;
    height: 4.5rem;
    background: linear-gradient(to bottom, transparent, var(--surface) 90%);
    pointer-events: none;
  }

  header {
    display: flex;
    gap: 1rem;
    align-items: center;
  }
  /* Letter avatar: muted, low-saturation hue per channel. */
  .avatar {
    flex: none;
    width: clamp(3rem, 13cqw, 4.25rem);
    aspect-ratio: 1;
    border-radius: 50%;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: light-dark(hsl(var(--hue) 22% 56%), hsl(var(--hue) 16% 34%));
    color: light-dark(#fff, hsl(var(--hue) 20% 92%));
    font-size: clamp(1.25rem, 5.5cqw, 1.75rem);
    font-weight: 600;
    line-height: 1;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }
  .head {
    min-width: 0;
    display: grid;
    gap: 0.375rem;
  }
  .title {
    font-size: clamp(1.25rem, 5.25cqw, 1.625rem);
    line-height: 1.2;
    letter-spacing: -0.022em;
    font-weight: 700;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  /* One line whatever the handle's length, so the header never grows and the content below it
     never shifts: the handle shrinks and ends in an ellipsis, the other parts keep their size. */
  .byline {
    display: flex;
    align-items: center;
    min-width: 0;
    white-space: nowrap;
    /* Every item is indented by the separator's room; the first one is pulled back out. */
    margin-left: -0.875rem;
    clip-path: inset(0 0 0 0.875rem);
    font-size: 0.8125rem;
    letter-spacing: 0.005em;
    color: var(--muted);
  }
  .byline > * {
    position: relative;
    flex: none;
    margin-left: 0.875rem;
  }
  /* Plain text parts separated by a middle dot (none before the first one after the badge). */
  .part + .part::before {
    content: '·';
    position: absolute;
    right: 100%;
    width: 0.875rem;
    text-align: center;
  }
  .byline > .handle {
    flex: 0 1 auto;
    min-width: 0;
  }
  /* Inner span clips, so the separator dot outside the handle stays visible. */
  .handle > span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Numbers: a grid separated by hairlines, no boxes. The value's colour is the decision it
     speaks for (green keep, red unsubscribe); the sign beside the label says the same without
     colour. */
  .tiles {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-block: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }
  .tiles div {
    min-width: 0;
    padding: 0.625rem 0.75rem 0.625rem 0.875rem;
    border-top: 1px solid var(--border);
    border-left: 1px solid var(--border);
  }
  .tiles div:nth-child(3n + 1) {
    padding-left: 0;
    border-left: 0;
  }
  .tiles div:nth-child(-n + 3) {
    border-top: 0;
  }
  .tiles dt {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    letter-spacing: 0.01em;
    color: var(--muted);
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
    color: var(--keep);
  }
  .tiles .bad dt :global(.sign) {
    color: var(--unsub);
  }
  /* A little toward the text colour, so the value reads well on both themes. */
  .tiles .good dd:not(.sub) {
    color: color-mix(in srgb, var(--keep) 82%, var(--fg));
  }
  .tiles .bad dd:not(.sub) {
    color: color-mix(in srgb, var(--unsub) 82%, var(--fg));
  }
  .tiles dd {
    margin: 0.125rem 0 0;
    font-size: clamp(1rem, 4cqw, 1.1875rem);
    font-weight: 650;
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tiles dd.sub {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 400;
    letter-spacing: 0.005em;
    color: var(--muted);
  }

  .formats {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.625rem;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  .formats span {
    color: var(--muted);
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
    font-size: 0.9375rem;
    line-height: 1.5;
  }
  .chart :global(figure),
  .chart :global(.plot) {
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
  }
  .chart :global(svg) {
    flex: 1 0 2.5rem;
    height: 0;
  }
  .uploads ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    /* As many columns as fit; only the first row is shown. */
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    grid-template-rows: auto;
    grid-auto-rows: 0;
    column-gap: 0.75rem;
    overflow: hidden;
  }
  .uploads li {
    min-width: 0;
  }
  .thumb {
    position: relative;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--surface-2);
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
    right: 0.25rem;
    bottom: 0.25rem;
    padding: 0 0.3rem;
    border-radius: 4px;
    background: rgb(0 0 0 / 0.78);
    color: #fff;
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }
  .vtitle {
    margin: 0.375rem 0 0;
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .vmeta {
    margin: 0.125rem 0 0;
    font-size: 0.75rem;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Narrow cards: two columns. */
  @container card (max-width: 380px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .tiles div:nth-child(3n + 1) {
      padding-left: 0.875rem;
      border-left: 1px solid var(--border);
    }
    .tiles div:nth-child(odd) {
      padding-left: 0;
      border-left: 0;
    }
    .tiles div:nth-child(-n + 3) {
      border-top: 1px solid var(--border);
    }
    .tiles div:nth-child(-n + 2) {
      border-top: 0;
    }
  }

  /* Short cards (phone landscape): drop the least important parts so nothing clips. */
  @container card (max-height: 600px) {
    .uploads {
      display: none;
    }
  }
  @container card (max-height: 480px) {
    .tiles div:nth-child(n + 5) {
      display: none;
    }
    .chart :global(figcaption) {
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
    .part {
      display: none;
    }
  }
</style>
