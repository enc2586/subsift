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
    never: '취소 제안',
    stale: '취소 제안',
    inactive: '취소 제안',
    rare: '판단 보류',
    neutral: '판단 보류',
    frequent: 'keep 제안',
  }
</script>

<script lang="ts">
  import type { ChannelReport } from '../lib/types'
  import { count, formatDuration, hueOf, initial, pct, relativeKo } from '../lib/format'
  import Sparkline from './Sparkline.svelte'

  interface Props {
    report: ChannelReport
    /** Reference time for relative dates (meta.now = latest watch in history). */
    now: number
    /** Channel avatar (M4, YouTube API). Falls back to a letter avatar. */
    thumbnailUrl?: string
    /** Subscriber count (M4, YouTube API). Hidden when undefined. */
    subscriberCount?: number
  }

  let { report, now, thumbnailUrl, subscriberCount }: Props = $props()

  const s = $derived(report.stats)
  const hue = $derived(hueOf(report.channelId))
  let imgFailed = $state(false)
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
</script>

<article class="card" data-suggestion={report.suggestion}>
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
      <p class="chips">
        <span class="chip {report.suggestion}">{SUGGESTION_LABEL[report.suggestion]}</span>
        <span class="hint">{SUGGESTION_HINT[report.suggestion]}</span>
        {#if subscriberCount !== undefined}
          <span class="subs">구독자 {count(subscriberCount)}명</span>
        {/if}
      </p>
    </div>
  </header>

  <ul class="stats">
    <li><span class="k">총</span> <b>{count(s.totalWatches)}회</b></li>
    <li><span class="k">최근 90일</span> <b>{count(s.watches90d)}회</b></li>
    <li>
      <span class="k">마지막 시청</span>
      <b>{s.lastWatchedAt === null ? '본 적 없음' : relativeKo(s.lastWatchedAt, now)}</b>
    </li>
  </ul>

  {#if s.watches365d > 0 || s.shortsRatio >= 0.5 || s.watchTimeSec !== undefined || report.activity}
    <p class="secondary">
      {#if s.watches365d > 0}
        <span>내 시청의 {pct(s.share365d)}</span>
        <span>구독 중 {count(s.rank365d)}위</span>
      {/if}
      {#if s.shortsRatio >= 0.5}
        <span>Shorts {pct(s.shortsRatio)}</span>
      {/if}
      {#if s.watchTimeSec !== undefined && s.watchTimeSec > 0}
        <span>약 {formatDuration(s.watchTimeSec)} 시청</span>
      {/if}
      {#if report.activity}
        <span>
          {report.activity.lastUploadAt === null
            ? '업로드 없음'
            : `마지막 업로드 ${relativeKo(report.activity.lastUploadAt, report.activity.asOf)}`}
        </span>
      {/if}
    </p>
  {/if}

  <div class="spark">
    <Sparkline values={s.monthly} />
  </div>
</article>

<style>
  .card {
    box-sizing: border-box;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: clamp(0.5rem, 2.5vmin, 1.25rem);
    padding: clamp(1rem, 4vmin, 1.75rem);
    background: var(--surface, Canvas);
    color: var(--fg, CanvasText);
    border: 1px solid var(--border, rgb(128 128 128 / 0.3));
    border-radius: var(--radius, 20px);
    box-shadow: var(--shadow, 0 8px 28px rgb(0 0 0 / 0.18));
    overflow: hidden;
    container-type: size;
    user-select: none;
    -webkit-user-select: none;
  }

  header {
    display: flex;
    gap: 1rem;
    align-items: center;
  }
  .avatar {
    flex: none;
    width: clamp(3rem, 18cqw, 5rem);
    aspect-ratio: 1;
    border-radius: 50%;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: hsl(var(--hue) 55% 42%);
    color: #fff;
    font-size: clamp(1.4rem, 8cqw, 2.25rem);
    font-weight: 700;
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
  }
  .title {
    margin: 0;
    font-size: clamp(1.15rem, 6cqw, 1.6rem);
    line-height: 1.25;
    font-weight: 700;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .chips {
    margin: 0.4rem 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
    font-size: 0.8125rem;
  }
  .chip {
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    font-weight: 600;
    border: 1px solid currentColor;
    color: var(--muted, GrayText);
  }
  .chip.never,
  .chip.stale,
  .chip.inactive {
    color: var(--unsub, #d33);
  }
  .chip.rare {
    color: var(--skip, #c80);
  }
  .chip.frequent {
    color: var(--keep, #1a8f4c);
  }
  .hint,
  .subs {
    color: var(--muted, GrayText);
  }

  .stats {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: clamp(0.15rem, 1.2cqh, 0.5rem);
    font-size: clamp(1rem, 5cqw, 1.25rem);
    font-variant-numeric: tabular-nums;
  }
  .stats li {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: clamp(0.15rem, 1.2cqh, 0.5rem);
    border-bottom: 1px solid var(--border, rgb(128 128 128 / 0.2));
  }
  .stats .k {
    color: var(--muted, GrayText);
  }

  .secondary {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    font-size: 0.875rem;
    color: var(--muted, GrayText);
  }

  .spark {
    margin-top: auto;
    --spark-height: clamp(1.75rem, 14cqh, 4.5rem);
  }

  /* Short cards (phone landscape): drop the least important parts so nothing clips. */
  @container (max-height: 340px) {
    .secondary,
    .hint {
      display: none;
    }
  }
  @container (max-height: 260px) {
    .spark {
      display: none;
    }
  }
</style>
