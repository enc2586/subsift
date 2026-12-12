<script lang="ts">
  import { onMount } from 'svelte'
  import type { ChannelReport } from '../lib/types'
  import { count, formatDuration, pct, relativeKo, ymd } from '../lib/format'
  import { SUGGESTION_LABEL } from './Card.svelte'

  interface Props {
    report: ChannelReport
    now: number
    onclose: () => void
  }

  let { report, now, onclose }: Props = $props()

  let dialog: HTMLDialogElement
  let closeBtn: HTMLButtonElement
  const s = $derived(report.stats)
  const a = $derived(report.activity)
  const titleId = `detail-title-${Math.random().toString(36).slice(2, 8)}`

  onMount(() => {
    // Native modal dialog: traps focus, makes the page inert, Esc fires `cancel`.
    if (!dialog.open) dialog.showModal()
    closeBtn.focus()
    return () => {
      if (dialog.open) dialog.close()
    }
  })

  function close() {
    if (dialog.open) dialog.close()
    else onclose()
  }

  function onbackdrop(e: MouseEvent) {
    // A click on the ::backdrop targets the dialog element itself.
    if (e.target === dialog) close()
  }

  const date = (t: number | null) => (t === null ? '—' : ymd(t))
  const ago = (t: number | null) => (t === null ? '' : ` (${relativeKo(t, now)})`)
</script>

<!-- Backdrop click closes; Esc is native (cancel → close). -->
<dialog
  bind:this={dialog}
  class="sheet"
  aria-labelledby={titleId}
  onclose={() => onclose()}
  onclick={onbackdrop}
>
  <div class="inner">
    <header>
      <h2 id={titleId}>{report.title}</h2>
      <button bind:this={closeBtn} class="close" type="button" aria-label="닫기" onclick={close}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" fill="none" />
        </svg>
      </button>
    </header>

    <p class="label">{SUGGESTION_LABEL[report.suggestion]}</p>

    <dl class="grid">
      <div>
        <dt>총 시청</dt>
        <dd>{count(s.totalWatches)}회</dd>
      </div>
      <div>
        <dt>본 영상 수</dt>
        <dd>{count(s.uniqueVideos)}개</dd>
      </div>
      <div>
        <dt>최근 90일</dt>
        <dd>{count(s.watches90d)}회</dd>
      </div>
      <div>
        <dt>최근 365일</dt>
        <dd>{count(s.watches365d)}회</dd>
      </div>
      <div>
        <dt>내 시청 비율 (365일)</dt>
        <dd>{pct(s.share365d)}</dd>
      </div>
      <div>
        <dt>구독 중 순위 (365일)</dt>
        <dd>{s.watches365d > 0 ? `${count(s.rank365d)}위` : '—'}</dd>
      </div>
      <div>
        <dt>첫 시청</dt>
        <dd>{date(s.firstWatchedAt)}</dd>
      </div>
      <div>
        <dt>마지막 시청</dt>
        <dd>{date(s.lastWatchedAt)}{ago(s.lastWatchedAt)}</dd>
      </div>
      {#if s.totalWatches > 0}
        <div>
          <dt>Shorts 비율</dt>
          <dd>{pct(s.shortsRatio)}</dd>
        </div>
      {/if}
      {#if s.watchTimeSec !== undefined}
        <div>
          <dt>시청 시간 (전체)</dt>
          <dd>약 {formatDuration(s.watchTimeSec)}</dd>
        </div>
        <div>
          <dt>시청 시간 (365일)</dt>
          <dd>약 {formatDuration(s.watchTime365dSec ?? 0)}</dd>
        </div>
        <div>
          <dt>영상 길이 확인</dt>
          <dd>{pct(s.durationCoverage ?? 0)}</dd>
        </div>
      {/if}
      {#if a}
        <div>
          <dt>마지막 업로드</dt>
          <dd>
            {a.lastUploadAt === null
              ? '업로드 없음'
              : `${ymd(a.lastUploadAt)} (${relativeKo(a.lastUploadAt, a.asOf)})`}
          </dd>
        </div>
        <div>
          <dt>업로드 (90일 / 365일)</dt>
          <dd>{count(a.uploads90d)}개 / {count(a.uploads365d)}개</dd>
        </div>
        {#if a.videoCount !== undefined}
          <div>
            <dt>채널 영상 수</dt>
            <dd>{count(a.videoCount)}개</dd>
          </div>
        {/if}
      {/if}
    </dl>
    {#if s.watchTimeSec !== undefined}
      <p class="note">영상 길이 합계 기준이라 실제 시청 시간보다 길 수 있습니다.</p>
    {/if}

    <h3>최근 본 영상</h3>
    {#if s.recentVideos.length === 0}
      <p class="empty">본 영상이 없어요.</p>
    {:else}
      <ol class="videos">
        {#each s.recentVideos.slice(0, 5) as v, i (i)}
          <li>
            {#if v.videoId}
              <a
                href="https://www.youtube.com/watch?v={encodeURIComponent(v.videoId)}"
                target="_blank"
                rel="noopener noreferrer"
              >
                {v.title || '(제목 없음)'}
              </a>
            {:else}
              <span>{v.title || '(제목 없음)'}</span>
            {/if}
            <time datetime={new Date(v.watchedAt).toISOString()}>{ymd(v.watchedAt)}</time>
          </li>
        {/each}
      </ol>
    {/if}

    <a class="open" href={report.url} target="_blank" rel="noopener noreferrer">
      채널 열기
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
          stroke="currentColor"
          stroke-width="2"
          fill="none"
        />
      </svg>
      <span class="sr-only">(새 탭)</span>
    </a>
  </div>
</dialog>

<style>
  .sheet {
    box-sizing: border-box;
    width: min(560px, 100vw);
    max-width: 100vw;
    max-height: min(88dvh, 760px);
    margin: auto auto 0;
    padding: 0;
    border: 1px solid var(--border, rgb(128 128 128 / 0.3));
    border-radius: var(--radius, 20px) var(--radius, 20px) 0 0;
    background: var(--surface, Canvas);
    color: var(--fg, CanvasText);
    box-shadow: var(--shadow, 0 8px 28px rgb(0 0 0 / 0.25));
    overflow: hidden;
    touch-action: auto;
  }
  @media (min-width: 640px) and (min-height: 560px) {
    .sheet {
      margin: auto;
      border-radius: var(--radius, 20px);
    }
  }
  .sheet::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .sheet[open] {
    animation: rise 200ms ease-out;
  }
  @keyframes rise {
    from {
      transform: translateY(24px);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet[open] {
      animation: none;
    }
  }

  .inner {
    box-sizing: border-box;
    max-height: inherit;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 1.25rem 1.25rem calc(1.25rem + env(safe-area-inset-bottom, 0px));
  }

  header {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 1.3rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .close {
    flex: none;
    width: 48px;
    height: 48px;
    margin: -0.5rem -0.5rem 0 0;
    display: grid;
    place-items: center;
    border: 0;
    border-radius: 50%;
    background: var(--surface-2, transparent);
    color: inherit;
    cursor: pointer;
  }
  .label {
    margin: 0.25rem 0 1rem;
    color: var(--muted, GrayText);
    font-size: 0.875rem;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: 0.5rem;
    margin: 0 0 1.25rem;
  }
  .note {
    margin: -0.5rem 0 1.25rem;
    color: var(--muted, GrayText);
    font-size: 0.8125rem;
  }
  .grid > div {
    padding: 0.6rem 0.75rem;
    border-radius: calc(var(--radius, 20px) / 2);
    background: var(--surface-2, rgb(128 128 128 / 0.1));
  }
  dt {
    font-size: 0.75rem;
    color: var(--muted, GrayText);
  }
  dd {
    margin: 0.1rem 0 0;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  h3 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }
  .empty {
    color: var(--muted, GrayText);
  }
  .videos {
    margin: 0 0 1.25rem;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.25rem;
  }
  .videos li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.75rem;
    padding: 0.5rem 0;
    border-bottom: 1px solid var(--border, rgb(128 128 128 / 0.2));
  }
  .videos a,
  .videos span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .videos time {
    flex: none;
    font-size: 0.8125rem;
    color: var(--muted, GrayText);
    font-variant-numeric: tabular-nums;
  }

  .open {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.4rem;
    min-height: 48px;
    width: 100%;
    box-sizing: border-box;
    border-radius: 999px;
    background: var(--accent, #3366ff);
    color: var(--accent-fg, #fff);
    font-weight: 600;
    text-decoration: none;
  }

  .close:focus-visible,
  .open:focus-visible,
  .videos a:focus-visible {
    outline: 3px solid var(--accent, Highlight);
    outline-offset: 2px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
