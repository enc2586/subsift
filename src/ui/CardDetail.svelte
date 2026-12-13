<script lang="ts">
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import type { UploadedVideo } from '../lib/analysis'
  import { dormancyAlert } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { clock, hueOf, initial, pct, ymd } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import { advance, MOMENTUM, project, releaseVelocity, rubberband, SHEET } from '../lib/spring'
  import type { Sample, SpringParams, SpringState } from '../lib/spring'
  import { SUGGESTION_KEY } from './Card.svelte'
  import ChannelInsight from './ChannelInsight.svelte'

  interface Props {
    report: ChannelReport
    now: number
    assessment?: Assessment
    /** Channel avatar (YouTube API). Falls back to a letter avatar. */
    thumbnailUrl?: string
    handle?: string
    /** Untrusted: rendered as text only. */
    description?: string
    uploads?: UploadedVideo[]
    onclose: () => void
  }

  let { report, now, assessment, thumbnailUrl, handle, description, uploads, onclose }: Props =
    $props()
  const today = Date.now()
  const uploadMeta = (v: UploadedVideo) =>
    v.viewCount === undefined
      ? l().relative(v.publishedAt, today)
      : t('card.uploadMeta', {
          views: l().compact(v.viewCount),
          ago: l().relative(v.publishedAt, today),
        })

  let dialog: HTMLDialogElement
  let titleEl: HTMLHeadingElement
  const s = $derived(report.stats)
  const a = $derived(report.activity)
  const dormant = $derived(dormancyAlert(a, l(), !!report.gone))
  const hue = $derived(hueOf(report.channelId))
  let imgFailed = $state(false)
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
  const titleId = `detail-title-${Math.random().toString(36).slice(2, 8)}`

  /**
   * Narrow or portrait screens get a bottom sheet that rises with a spring and can be dragged
   * down to dismiss; wide screens a centred modal.
   */
  const SHEET_QUERY = '(orientation: portrait), (max-width: 639px), (max-height: 559px)'
  const mm = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches
  const asSheet = mm(SHEET_QUERY)
  const reduced = mm('(prefers-reduced-motion: reduce)')
  const animated = asSheet && !reduced

  /** Sheet offset from its resting place (px, down is positive). Starts below the screen. */
  let y = $state(animated ? (typeof innerHeight === 'number' ? innerHeight : 1000) : 0)
  let dragging = $state(false)
  let spring: SpringState = { position: 0, velocity: 0, target: 0 }
  let params: SpringParams = SHEET
  let raf = 0
  let lastT = 0
  /** Dismissing: close the dialog once the sheet is off screen. */
  let leaving = false
  let closed = false

  const height = () => dialog?.offsetHeight || 600

  function frame(t: number) {
    const r = advance(spring, params, Math.max(0, (t - lastT) / 1000))
    lastT = t
    spring = r.state
    y = spring.position
    if (leaving && y >= height() - 1) {
      raf = 0
      finish()
      return
    }
    raf = r.done ? 0 : requestAnimationFrame(frame)
    if (r.done && leaving) finish()
  }

  function springTo(target: number, velocity: number, p: SpringParams = SHEET) {
    spring = { position: y, velocity, target }
    params = p
    if (!raf) {
      lastT = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  function stop() {
    cancelAnimationFrame(raf)
    raf = 0
  }

  // ---- back button ----------------------------------------------------------------------------

  /**
   * The open sheet owns one history entry (same URL), so the phone's back button or gesture closes
   * it instead of leaving the deck. Closing it any other way removes the entry again.
   */
  const entry = titleId
  const ownsEntry = () => history.state?.detail === entry
  function claimBack() {
    if (!ownsEntry()) history.pushState({ detail: entry }, '')
  }
  function onpopstate() {
    if (!ownsEntry()) close()
  }

  onMount(() => {
    claimBack()
    window.addEventListener('popstate', onpopstate)
    // Native modal dialog: traps focus, makes the page inert, Esc fires `cancel`.
    if (!dialog.open) dialog.showModal()
    // Start reading at the title (not on the close button, which would wear a focus ring).
    titleEl.focus({ preventScroll: true })
    if (animated) {
      // Rise from just below the screen edge.
      y = height()
      springTo(0, 0)
    }
    return () => {
      stop()
      if (dialog.open) dialog.close()
      window.removeEventListener('popstate', onpopstate)
      if (ownsEntry()) history.back()
    }
  })

  function finish() {
    if (closed) return
    closed = true
    if (dialog.open) dialog.close()
    else onclose()
  }

  /** Close button, Esc, backdrop: the sheet leaves the way it came (down). */
  function close() {
    if (closed) return
    if (!animated) {
      finish()
      return
    }
    leaving = true
    springTo(height(), Math.max(0, spring.velocity))
  }

  function oncancel(e: Event) {
    e.preventDefault()
    close()
  }

  function onbackdrop(e: MouseEvent) {
    // A click on the ::backdrop targets the dialog element itself.
    if (e.target === dialog) close()
  }

  // ---- drag to dismiss (sheet only; from the grabber/header) ----------------------------------

  let ptr: { id: number; oy: number; samples: Sample[] } | null = null

  function onpointerdown(e: PointerEvent) {
    if (!animated || ptr || closed) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if ((e.target as Element).closest('button, a')) return
    // Interruptible: catch the sheet wherever it is, even mid-dismiss.
    stop()
    leaving = false
    // Caught while the back button was closing it: the entry is gone, so take a new one.
    claimBack()
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointer: tracking still works while over the header.
    }
    // Undo the rubber band so the grab offset stays where the finger is.
    ptr = {
      id: e.pointerId,
      oy: e.clientY - unband(y),
      samples: [{ x: 0, y: e.clientY, t: e.timeStamp }],
    }
    dragging = true
  }

  /** Inverse of the rubber band above the resting place (y < 0). */
  function unband(v: number): number {
    if (v >= 0) return v
    const d = height()
    const c = 0.55
    // v = o*d*c / (d + c*|o|)  =>  o = v*d / (d*c - c*|v|)
    return (v * d) / (d * c - c * Math.abs(v))
  }

  function onpointermove(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    p.samples.push({ x: 0, y: e.clientY, t: e.timeStamp })
    while (p.samples.length > 2 && e.timeStamp - p.samples[0].t > 150) p.samples.shift()
    const raw = e.clientY - p.oy
    // Dragging up past the top resists progressively.
    y = raw < 0 ? rubberband(raw, height()) : raw
  }

  function onpointerup(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    dragging = false
    const { vy } = releaseVelocity(p.samples, e.timeStamp)
    // Where is it going? Far enough down (projected): dismiss, carrying the finger's speed.
    if (y + project(vy, 0.99) > Math.min(height() * 0.4, 260)) {
      leaving = true
      springTo(height(), Math.max(vy, 0))
    } else {
      springTo(0, vy, Math.abs(vy) > 300 ? { ...MOMENTUM, response: 0.3 } : SHEET)
    }
  }

  function onpointercancel(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    dragging = false
    springTo(0, 0)
  }

  const date = (ms: number | null) => (ms === null ? '—' : ymd(ms))
  const ago = (ms: number | null) => (ms === null ? '' : ` (${l().relative(ms, now)})`)
  /** Backdrop dims with the sheet's travel (where ::backdrop inherits custom properties). */
  const shown = $derived(animated ? Math.max(0, Math.min(1, 1 - y / Math.max(1, height()))) : 1)
</script>

<!-- Backdrop click closes; Esc is native (cancel), animated out on the sheet. -->
<dialog
  bind:this={dialog}
  class="detail"
  class:sheet={asSheet}
  class:modal-surface={!asSheet}
  aria-labelledby={titleId}
  onclose={() => onclose()}
  {oncancel}
  onclick={onbackdrop}
  style:transform={animated ? `translate3d(0, ${y}px, 0)` : undefined}
  style:--shown={shown}
>
  <!-- Drag to dismiss is a pointer enhancement; keyboard users have Esc and the close button. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header
    class="head"
    class:grab={animated}
    class:dragging
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    {onpointercancel}
    onlostpointercapture={onpointercancel}
  >
    {#if asSheet}<span class="grabber" aria-hidden="true"></span>{/if}
    <div class="avatar" style:--hue={hue} aria-hidden="true">
      {#if showImg}
        <img
          src={thumbnailUrl}
          alt=""
          referrerpolicy="no-referrer"
          draggable="false"
          onerror={() => (imgFailed = true)}
        />
      {:else}
        {initial(report.title)}
      {/if}
    </div>
    <div class="titles">
      <h2 id={titleId} bind:this={titleEl} tabindex="-1">{report.title}</h2>
      <p class="label">{handle ? `${handle} · ` : ''}{t(SUGGESTION_KEY[report.suggestion])}</p>
    </div>
    <button
      class="btn btn-ghost btn-icon close"
      type="button"
      aria-label={t('common.close')}
      onclick={close}
    >
      <Icon name="x" />
    </button>
  </header>

  <div class="inner">
    {#if dormant}
      <p class="alert alert-destructive dormant">
        <Icon name="alert" size={16} />
        <span>{dormant}</span>
      </p>
    {/if}

    {#if description}
      <p class="desc">{description}</p>
    {/if}

    {#if uploads && uploads.length > 0}
      <h3>{t('card.uploads')}</h3>
      <ul class="uploads">
        {#each uploads.slice(0, 6) as v (v.id)}
          <li>
            <a
              href="https://www.youtube.com/watch?v={encodeURIComponent(v.id)}"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="thumb">
                {#if v.thumbnailUrl}
                  <img src={v.thumbnailUrl} alt="" loading="lazy" referrerpolicy="no-referrer" />
                {/if}
                {#if v.durationSec !== undefined && v.durationSec > 0}
                  <span class="len">{clock(v.durationSec)}</span>
                {/if}
              </span>
              <span class="vtext">
                <span class="vtitle">{v.title || t('common.untitled')}</span>
                <span class="vmeta">
                  {uploadMeta(v)}
                </span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}

    <h3>{t('detail.recentWatched')}</h3>
    {#if s.recentVideos.length === 0}
      <p class="empty">{t('detail.noneWatched')}</p>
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
                {v.title || t('common.untitled')}
              </a>
            {:else}
              <span>{v.title || t('common.untitled')}</span>
            {/if}
            {#if v.short}
              <span class="badge short">{t('common.shorts')}</span>
            {/if}
            <time datetime={new Date(v.watchedAt).toISOString()}>{ymd(v.watchedAt)}</time>
          </li>
        {/each}
      </ol>
    {/if}

    <ChannelInsight {report} {now} {assessment} />

    <h3>{t('detail.facts')}</h3>
    <dl class="facts">
      <div>
        <dt>{t('detail.totalWatches')}</dt>
        <dd>{t('unit.watches', { n: s.totalWatches })}</dd>
      </div>
      <div>
        <dt>{t('detail.uniqueVideos')}</dt>
        <dd>{t('unit.videos', { n: s.uniqueVideos })}</dd>
      </div>
      <div>
        <dt>{t('detail.last90')}</dt>
        <dd>{t('unit.watches', { n: s.watches90d })}</dd>
      </div>
      <div>
        <dt>{t('detail.last365')}</dt>
        <dd>{t('unit.watches', { n: s.watches365d })}</dd>
      </div>
      <div>
        <dt>{t('detail.share')}</dt>
        <dd>{pct(s.share365d)}</dd>
      </div>
      <div>
        <dt>{t('detail.rank')}</dt>
        <dd>{s.watches365d > 0 ? t('hl.rankValue', { n: s.rank365d }) : '—'}</dd>
      </div>
      <div>
        <dt>{t('tile.first')}</dt>
        <dd>{date(s.firstWatchedAt)}</dd>
      </div>
      <div>
        <dt>{t('tile.last')}</dt>
        <dd>{date(s.lastWatchedAt)}{ago(s.lastWatchedAt)}</dd>
      </div>
      {#if s.watchTimeSec !== undefined}
        <div>
          <dt>{t('detail.timeAll')}</dt>
          <dd>{t('common.about', { value: l().duration(s.watchTimeSec) })}</dd>
        </div>
        <div>
          <dt>{t('detail.time365')}</dt>
          <dd>{t('common.about', { value: l().duration(s.watchTime365dSec ?? 0) })}</dd>
        </div>
      {/if}
    </dl>

    <a class="btn btn-block open" href={report.url} target="_blank" rel="noopener noreferrer">
      {t('detail.openChannel')}
      <Icon name="external" size={16} />
      <span class="sr-only">{t('common.newTab')}</span>
    </a>
  </div>
</dialog>

<style>
  .detail {
    box-sizing: border-box;
    width: min(600px, calc(100vw - 2rem));
    max-width: 100vw;
    max-height: min(88dvh, 820px);
    margin: auto;
    padding: 0;
    color: var(--fg);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .detail:not([open]) {
    display: none;
  }
  .detail::backdrop {
    background: var(--scrim);
    animation: scrim-in var(--dur) ease-out;
  }
  /* Bottom sheet: full width up to a reading measure, anchored to the bottom edge. */
  .sheet {
    width: min(720px, 100vw);
    max-height: min(92dvh, 100dvh - 2.5rem);
    margin: auto auto 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-bottom: 0;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    box-shadow: var(--shadow-lg);
    will-change: transform;
  }
  .sheet::backdrop {
    opacity: var(--shown, 1);
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet {
      animation: scrim-in var(--dur) ease-out;
    }
    .sheet::backdrop {
      animation: scrim-in var(--dur) ease-out;
    }
  }

  .head {
    flex: none;
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 1.25rem 0.75rem 0.5rem 1.5rem;
  }
  .sheet .head {
    padding-top: 1.5rem;
  }
  .head.grab {
    touch-action: none;
    cursor: grab;
  }
  .head.grab.dragging {
    cursor: grabbing;
  }
  .grabber {
    position: absolute;
    top: 0.5rem;
    left: 50%;
    translate: -50% 0;
    width: 2.25rem;
    height: 0.3125rem;
    border-radius: 999px;
    background: var(--border-strong);
  }
  .avatar {
    flex: none;
    width: 3rem;
    aspect-ratio: 1;
    border-radius: 50%;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: light-dark(hsl(var(--hue) 22% 56%), hsl(var(--hue) 16% 34%));
    color: light-dark(#fff, hsl(var(--hue) 20% 92%));
    font-size: 1.25rem;
    font-weight: 600;
    line-height: 1;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    pointer-events: none;
  }
  .titles {
    flex: 1;
    min-width: 0;
    align-self: center;
  }
  h2 {
    font-size: 1.375rem;
    line-height: 1.2;
    letter-spacing: -0.02em;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  h2:focus {
    outline: none;
  }
  .close {
    flex: none;
    color: var(--muted);
    border-radius: 50%;
  }

  .inner {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 1rem 1.5rem calc(1.5rem + env(safe-area-inset-bottom, 0px));
  }
  .dormant {
    margin: 0 0 1.25rem;
  }
  .label {
    margin: 0.125rem 0 0;
    color: var(--muted);
    font-size: 0.875rem;
  }

  .desc {
    margin: 0 0 1.25rem;
    font-size: 0.875rem;
    line-height: 1.5;
    color: var(--muted);
    white-space: pre-line;
    overflow-wrap: anywhere;
    max-height: 9em;
    overflow-y: auto;
  }

  h3 {
    margin: 1.75rem 0 0.5rem;
  }

  /* Facts: hairline rows, label left, value right (two columns when there is room). */
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
    column-gap: 2rem;
    margin: 0;
  }
  .facts > div {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 1rem;
    min-height: 2.75rem;
    padding: 0.625rem 0;
    border-bottom: 1px solid var(--border);
  }
  dt {
    font-size: 0.875rem;
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .uploads {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.75rem;
  }
  .uploads a {
    display: flex;
    gap: 0.75rem;
    min-height: 48px;
    color: inherit;
    text-decoration: none;
    border-radius: var(--radius-sm);
  }
  .uploads .thumb {
    position: relative;
    flex: none;
    width: 8.5rem;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--surface-2);
  }
  .uploads img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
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
  }
  .vtext {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .vtitle {
    font-weight: 600;
    font-size: 0.9375rem;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .vmeta {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .empty {
    color: var(--muted);
    font-size: 0.9375rem;
  }
  .videos {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .videos li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.75rem;
    padding: 0.625rem 0;
    border-bottom: 1px solid var(--border);
    font-size: 0.9375rem;
  }
  .videos a,
  .videos span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .videos a {
    color: var(--fg);
    text-decoration: none;
  }
  @media (hover: hover) {
    .videos a:hover {
      text-decoration: underline;
    }
  }
  .videos .short {
    flex: none;
    margin-right: auto;
  }
  .videos time {
    flex: none;
    font-size: 0.8125rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  .open {
    margin-top: 1.75rem;
    text-decoration: none;
    color: var(--fg);
  }
</style>
