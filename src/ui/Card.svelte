<script lang="ts" module>
  import type { Suggestion } from '../lib/types'

  export const SUGGESTION_LABEL: Record<Suggestion, string> = {
    never: '본 적 없음',
    stale: '오래 안 봄',
    inactive: '채널 활동 중단',
    rare: '뜸함',
    neutral: '보통',
    frequent: '자주 봄',
  }

  export const SUGGESTION_HINT: Record<Suggestion, string> = {
    never: '구독 취소',
    stale: '구독 취소',
    inactive: '구독 취소',
    rare: '판단 보류',
    neutral: '판단 보류',
    frequent: '유지',
  }
</script>

<script lang="ts">
  import Icon from './Icon.svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import type { UploadedVideo } from '../lib/analysis'
  import { cardReasons, VERDICT_LABEL } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { clock, compactKo, count, hueOf, initial, relativeKo, shortDuration } from '../lib/format'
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
  }

  let { report, now, assessment, thumbnailUrl, subscriberCount, handle, uploads }: Props = $props()

  /** Upload dates are relative to today, not to the latest watch in the history. */
  const today = Date.now()
  const uploadMeta = (v: UploadedVideo) =>
    v.viewCount === undefined
      ? relativeKo(v.publishedAt, today)
      : `조회수 ${compactKo(v.viewCount)}회 · ${relativeKo(v.publishedAt, today)}`
  const failedThumbs = new SvelteSet<string>()
  const time = (sec: number | undefined) => (sec === undefined ? null : shortDuration(sec))

  const s = $derived(report.stats)
  const hue = $derived(hueOf(report.channelId))
  let imgFailed = $state(false)
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
  /** The most dramatic facts for this channel (assessment), else the plain 1-year / total tiles. */
  const highlights = $derived.by(() => {
    if (assessment) return assessment.highlights.slice(0, 2)
    return [
      {
        key: 'year',
        label: '최근 1년',
        value: `${count(s.watches365d)}회`,
        sub: time(s.watchTime365dSec),
        tone: 'neutral',
      },
      {
        key: 'total',
        label: '전체',
        value: `${count(s.totalWatches)}회`,
        sub: time(s.watchTimeSec),
        tone: 'neutral',
      },
    ] as { key: string; label: string; value: string; sub?: string | null; tone: string }[]
  })
  const reasons = $derived(assessment ? cardReasons(assessment) : [])
  /** Shorts vs long-form: the last year, else the whole history. Hidden when lengths are unknown. */
  const split = $derived.by(() => {
    const f = s.formats
    if (!f) return null
    const year = f.short365d + f.long365d > 0
    const c = year ? { short: f.short365d, long: f.long365d } : { short: f.short, long: f.long }
    const lean = formatLean(c)
    return lean && { ...c, lean, period: year ? '최근 1년' : '전체' }
  })
  const LEAN_SHORT = { short: '숏폼 위주', long: '롱폼 위주', even: '반반' }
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
    keep: `${VERDICT_LABEL.keep} 추천`,
    unsub: `${VERDICT_LABEL.unsub} 추천`,
    hold: VERDICT_LABEL.hold,
  }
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
            {VERDICT_CHIP[assessment.verdict]}
          </span>
          <span class="part">{SUGGESTION_LABEL[report.suggestion]}</span>
        {:else}
          <span class="badge suggestion {TONE[report.suggestion] ?? ''}">
            {SUGGESTION_LABEL[report.suggestion]}
          </span>
        {/if}
        {#if handle}<span class="part handle">{handle}</span>{/if}
        {#if subscriberCount !== undefined}
          <span class="part subs">구독자 {compactKo(subscriberCount)}명</span>
        {/if}
      </p>
    </div>
  </header>

  {#if reasons.length > 0}
    <ul class="why" aria-label="추천 근거">
      {#each reasons as r, i (i)}
        <li class:plus={r.points > 0} class:minus={r.points < 0}>
          <Icon name={r.points > 0 ? 'plus' : 'minus'} size={16} class="sign" />
          <span class="sr-only">{r.points > 0 ? '유지 근거:' : '구독 취소 근거:'}</span>
          <span class="text">{r.text}</span>
        </li>
      {/each}
    </ul>
  {/if}

  <dl class="tiles">
    {#each highlights as h (h.key)}
      <div data-key={h.key}>
        <dt>{h.label}</dt>
        <dd>{h.value}</dd>
        {#if h.sub}<dd class="sub">{h.sub}</dd>{/if}
      </div>
    {/each}
    <div>
      <dt>최근 90일</dt>
      <dd>{count(s.watches90d)}회</dd>
      {#if time(s.watchTime90dSec)}<dd class="sub">{time(s.watchTime90dSec)}</dd>{/if}
    </div>
    <div>
      <dt>마지막 시청</dt>
      <dd>{s.lastWatchedAt === null ? '없음' : relativeKo(s.lastWatchedAt, now)}</dd>
      {#if report.activity}
        <dd class="sub">
          {report.activity.lastUploadAt === null
            ? '업로드 없음'
            : `업로드 ${relativeKo(report.activity.lastUploadAt, report.activity.asOf)}`}
        </dd>
      {/if}
    </div>
  </dl>

  {#if split}
    <p class="formats">
      <b class="badge {split.lean === 'even' ? '' : `badge-${split.lean}`}">
        {LEAN_SHORT[split.lean]}
      </b>
      <span>{split.period} 숏폼 {count(split.short)}회 · 롱폼 {count(split.long)}회</span>
    </p>
  {/if}

  <div class="chart">
    {#if s.history && assessment}
      <Timeline history={s.history} peak={assessment.peak} passion={assessment.passion} />
    {:else}
      <Sparkline values={s.monthly} />
    {/if}
  </div>

  {#if uploads && uploads.length > 0}
    <section class="uploads" aria-label="최근 업로드">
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
    background: hsl(var(--hue) 22% 56%);
    color: #fff;
    font-size: clamp(1.25rem, 5.5cqw, 1.75rem);
    font-weight: 600;
    line-height: 1;
  }
  @media (prefers-color-scheme: dark) {
    .avatar {
      background: hsl(var(--hue) 16% 34%);
      color: hsl(var(--hue) 20% 92%);
    }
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
  .byline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    row-gap: 0.25rem;
    /* Every item is indented by the separator's room; the first one of each line is pulled back
       out, and its dot is clipped away. */
    margin-left: -0.875rem;
    clip-path: inset(0 0 0 0.875rem);
    font-size: 0.8125rem;
    letter-spacing: 0.005em;
    color: var(--muted);
  }
  .byline > * {
    position: relative;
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
  .handle {
    overflow-wrap: anywhere;
  }

  /* Reasons: a calm list, the sign carries the decision colour. */
  .why {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.375rem;
    font-size: 0.9375rem;
    line-height: 1.4;
  }
  .why li {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    min-width: 0;
  }
  .why :global(.sign) {
    flex: none;
    margin-top: 0.15rem;
    color: var(--muted);
  }
  .plus :global(.sign) {
    color: var(--keep);
  }
  .minus :global(.sign) {
    color: var(--unsub);
  }
  .why .text {
    min-width: 0;
  }

  /* Numbers: one row separated by hairlines, no boxes. */
  .tiles {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    border-block: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }
  .tiles div {
    min-width: 0;
    padding: 0.75rem 0.75rem 0.75rem 0;
  }
  .tiles div + div {
    padding-left: 0.875rem;
    border-left: 1px solid var(--border);
  }
  .tiles dt {
    font-size: 0.75rem;
    letter-spacing: 0.01em;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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

  @container card (max-width: 380px) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .tiles div:nth-child(odd) {
      padding-left: 0;
      border-left: 0;
    }
    .tiles div:nth-child(n + 3) {
      border-top: 1px solid var(--border);
    }
  }

  /* Short cards (phone landscape): drop the least important parts so nothing clips. */
  @container card (max-height: 600px) {
    .uploads {
      display: none;
    }
  }
  @container card (max-height: 480px) {
    .why li:nth-child(3) {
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
    .why,
    .part {
      display: none;
    }
  }
</style>
