<script lang="ts">
  import Icon from './Icon.svelte'
  import { Alert } from '$ui/primitives/alert'
  import { Badge } from '$ui/primitives/badge'
  import { Button } from '$ui/primitives/button'
  import { onMount } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import type { UploadedVideo } from '../lib/analysis'
  import { dormancyAlert } from '../lib/assess'
  import type { Assessment } from '../lib/assess'
  import type { ChannelReport } from '../lib/types'
  import { CLASSIC } from '../lib/design'
  import { avatarColor, clock, hueOf, initial, pct, ymd } from '../lib/format'
  import { l, t } from '../lib/i18n.svelte'
  import { advance, MOMENTUM, project, releaseVelocity, rubberband, SPRINGS } from '../lib/spring'
  import type { Sample, SpringParams, SpringState } from '../lib/spring'
  import { SUGGESTION_KEY } from './Card.svelte'
  import ChannelInsight from './ChannelInsight.svelte'
  import YouTubeAttribution from './YouTubeAttribution.svelte'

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
    /** Thumbnails of watched videos come from i.ytimg.com: only once channel lookups are on. */
    remoteImages?: boolean
    onclose: () => void
  }

  let {
    report,
    now,
    assessment,
    thumbnailUrl,
    handle,
    description,
    uploads,
    remoteImages = false,
    onclose,
  }: Props = $props()
  /** The sheet rises and leaves on the `sheet` spring (it does not bounce). */
  const SHEET = SPRINGS.sheet
  const PAGE = 3
  let uploadsShown = $state(PAGE)
  let watchedShown = $state(PAGE)
  const failedThumbs = new SvelteSet<string>()
  const ytThumb = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`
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
  let imgFailed = $state(false)
  let descOpen = $state(false)
  let descBox: HTMLDivElement | undefined = $state()
  let measureText: HTMLSpanElement | undefined = $state()
  let measureMore: HTMLSpanElement | undefined = $state()
  /** Collapsed preview: the first line, cut so that "… 더보기" ends the same line. null = fits. */
  let descPreview = $state<string | null>(null)
  const descLine = (text: string) => text.trim().split('\n')[0].replace(/\s+/g, ' ').trim()
  $effect(() => {
    void description
    void t('card.descMore')
    const box = descBox
    const mt = measureText
    const moreEl = measureMore
    if (!box || !mt || !moreEl || !description) return
    const measure = () => {
      const avail = box.clientWidth
      if (avail === 0) return
      const widthOf = (str: string) => {
        mt.textContent = str
        return mt.offsetWidth
      }
      const first = descLine(description)
      const hasMore = description
        .trim()
        .split('\n')
        .slice(1)
        .some((x) => x.trim() !== '')
      if (!hasMore && widthOf(first) <= avail) {
        descPreview = null
        return
      }
      const room = avail - moreEl.offsetWidth
      const chars = Array.from(first)
      let lo = 0
      let hi = chars.length
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (widthOf(chars.slice(0, mid).join('').trimEnd()) <= room) lo = mid
        else hi = mid - 1
      }
      descPreview = chars.slice(0, lo).join('').trimEnd()
    }
    measure()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined
    ro?.observe(box)
    // The web font changes glyph widths once it arrives.
    void document.fonts?.ready.then(measure)
    return () => ro?.disconnect()
  })
  const showImg = $derived(!!thumbnailUrl && !imgFailed)
  /** Anything in this sheet that comes from YouTube: it then says so. */
  const fromYouTube = $derived(
    !!thumbnailUrl ||
      !!handle ||
      !!description ||
      !!a ||
      (uploads?.length ?? 0) > 0 ||
      (remoteImages && s.recentVideos.some((v) => v.videoId)),
  )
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
      springTo(
        0,
        vy,
        Math.abs(vy) > 300 ? (CLASSIC ? { ...MOMENTUM, response: 0.3 } : SPRINGS.back) : SHEET,
      )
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
    <div
      class="channel-avatar"
      style:--av={CLASSIC ? undefined : avatarColor(report.channelId)}
      style:--hue={CLASSIC ? hueOf(report.channelId) : undefined}
      aria-hidden="true"
    >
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
      <h2
        id={titleId}
        class={CLASSIC ? undefined : 'font-display'}
        bind:this={titleEl}
        tabindex="-1"
      >
        {report.title}
      </h2>
      <p class="label">{t(SUGGESTION_KEY[report.suggestion])}</p>
      {#if fromYouTube}
        <!-- The sheet's header stays put while the body scrolls: the credit covers all of it. It
             shares a line with the handle, YouTube's own fact about the channel. -->
        <div class="source">
          {#if handle}<span class="yt-handle" title={handle}>{handle}</span>{/if}
          <YouTubeAttribution channelId={report.channelId} />
        </div>
      {/if}
    </div>
    <Button
      variant="ghost"
      size="icon"
      class="close rounded-full text-ink-2"
      type="button"
      aria-label={t('common.close')}
      onclick={close}
    >
      <Icon name="x" />
    </Button>
  </header>

  <div class="inner">
    {#if dormant}
      <Alert variant="destructive" role={undefined} class="mb-5">
        <Icon name="alert" size={16} />
        <span>{dormant}</span>
      </Alert>
    {/if}

    {#if description}
      <div class="desc-box" bind:this={descBox}>
        <!-- Off-screen ruler for fitting the preview line. -->
        <span class="desc-ruler" aria-hidden="true">
          <span bind:this={measureText}></span>
          <span class="desc-more" bind:this={measureMore}>… {t('card.descMore')}</span>
        </span>
        {#if descOpen}
          <button
            type="button"
            class="desc desc-open"
            aria-expanded="true"
            onclick={() => (descOpen = false)}
          >
            <span class="desc-text">{description}</span>
            <span class="desc-more desc-less">{t('card.descLess')}</span>
          </button>
        {:else if descPreview !== null}
          <button
            type="button"
            class="desc desc-closed"
            aria-expanded="false"
            aria-label={description}
            onclick={() => (descOpen = true)}
          >
            {descPreview}<span class="desc-more">… {t('card.descMore')}</span>
          </button>
        {:else}
          <p class="desc desc-text">{description}</p>
        {/if}
      </div>
    {/if}

    {#if uploads && uploads.length > 0}
      <h3>{t('card.uploads')}</h3>
      <ul class="uploads">
        {#each uploads.slice(0, uploadsShown) as v, i (v.id)}
          <li class:more={i >= PAGE} style:--i={i % PAGE}>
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
      {#if uploadsShown < uploads.length}
        <Button
          variant="outline"
          block
          class="mt-3"
          type="button"
          onclick={() => (uploadsShown += PAGE)}
        >
          {t('card.descMore')}
        </Button>
      {/if}
    {/if}

    <h3>{t('detail.recentWatched')}</h3>
    {#if s.recentVideos.length === 0}
      <p class="empty">{t('detail.noneWatched')}</p>
    {:else}
      <ul class="uploads">
        {#each s.recentVideos.slice(0, watchedShown) as v, i (i)}
          {@const thumb = remoteImages && v.videoId && !failedThumbs.has(v.videoId)}
          <li class:more={i >= PAGE} style:--i={i % PAGE}>
            <svelte:element
              this={v.videoId ? 'a' : 'div'}
              class="row"
              href={v.videoId
                ? `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`
                : undefined}
              target={v.videoId ? '_blank' : undefined}
              rel={v.videoId ? 'noopener noreferrer' : undefined}
            >
              {#if thumb && v.videoId}
                {@const id = v.videoId}
                <span class="thumb">
                  <img
                    src={ytThumb(id)}
                    alt=""
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    onerror={() => failedThumbs.add(id)}
                  />
                </span>
              {/if}
              <span class="vtext">
                <span class="vtitle">{v.title || t('common.untitled')}</span>
                <span class="vmeta">
                  {#if v.short}<Badge>{t('common.shorts')}</Badge>{/if}
                  <time datetime={new Date(v.watchedAt).toISOString()}>{ymd(v.watchedAt)}</time>
                </span>
              </span>
            </svelte:element>
          </li>
        {/each}
      </ul>
      {#if watchedShown < s.recentVideos.length}
        <Button
          variant="outline"
          block
          class="mt-3"
          type="button"
          onclick={() => (watchedShown += PAGE)}
        >
          {t('card.descMore')}
        </Button>
      {/if}
    {/if}

    <div class="insight-wrap">
      <ChannelInsight {report} {now} {assessment} />
    </div>

    <h3>{t('detail.facts')}</h3>
    <div class="stats">
      {#snippet stat(label: string, value: string)}
        <div class="stat">
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      {/snippet}
      <dl class="tiles">
        {@render stat(t('detail.totalWatches'), t('unit.watches', { n: s.totalWatches }))}
        {@render stat(t('detail.uniqueVideos'), t('unit.videos', { n: s.uniqueVideos }))}
        {@render stat(t('detail.last365'), t('unit.watches', { n: s.watches365d }))}
        {@render stat(t('detail.last90'), t('unit.watches', { n: s.watches90d }))}
        {#if s.watchTimeSec !== undefined}
          {@render stat(
            t('detail.timeAll'),
            t('common.about', { value: l().duration(s.watchTimeSec) }),
          )}
          {@render stat(
            t('detail.time365'),
            t('common.about', { value: l().duration(s.watchTime365dSec ?? 0) }),
          )}
        {/if}
        {@render stat(t('detail.share'), pct(s.share365d))}
        {@render stat(
          t('detail.rank'),
          s.watches365d > 0 ? t('hl.rankValue', { n: s.rank365d }) : '—',
        )}
      </dl>
      <p class="span">
        <span>
          <small>{t('tile.first')}</small>
          <time>{date(s.firstWatchedAt)}</time>
        </span>
        <i aria-hidden="true"></i>
        <span class="end">
          <small>{t('tile.last')}</small>
          <time>{date(s.lastWatchedAt)}{ago(s.lastWatchedAt)}</time>
        </span>
      </p>
    </div>

    <Button
      variant="outline"
      block
      class="open mt-8 text-foreground"
      href={report.url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {t('detail.openChannel')}
      <Icon name="external" size={16} />
      <span class="sr-only">{t('common.newTab')}</span>
    </Button>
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
    animation: scrim-in var(--dur) var(--ease-out);
  }
  /* Bottom sheet: full width up to a reading measure, anchored to the bottom edge. */
  .sheet {
    width: min(720px, 100vw);
    max-height: min(92dvh, 100dvh - 2.5rem);
    margin: auto auto 0;
    background: var(--float);
    border: 2px solid var(--line);
    border-bottom: 0;
    border-radius: var(--radius-3xl) var(--radius-3xl) 0 0;
    box-shadow: var(--shadow-float);
    will-change: transform;
  }
  .sheet::backdrop {
    opacity: var(--shown, 1);
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet {
      animation: scrim-in var(--dur) var(--ease-out);
    }
    .sheet::backdrop {
      animation: scrim-in var(--dur) var(--ease-out);
    }
  }

  .head {
    flex: none;
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-5) var(--space-3) var(--space-2) var(--space-6);
  }
  .sheet .head {
    padding-top: var(--space-6);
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
    width: 2.5rem;
    height: 0.375rem;
    border-radius: var(--radius-full);
    background: var(--border-strong);
  }
  .titles {
    flex: 1;
    min-width: 0;
    align-self: center;
  }
  h2 {
    font-size: var(--text-2xl);
    line-height: var(--leading-tight);
    overflow-wrap: anywhere;
  }
  h2:focus {
    outline: none;
  }

  .inner {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: var(--space-4) var(--space-6) calc(1.5rem + env(safe-area-inset-bottom, 0px));
  }
  .label {
    margin: var(--space-half) 0 0;
    color: var(--ink-3);
    font-size: var(--text-md);
    font-weight: 600;
  }
  /* YouTube's line: the handle, then the credit at the edge (8px clear space at least). */
  .source {
    display: flex;
    align-items: center;
    /* The icon follows the handle like a word, not pushed to the far edge. */
    gap: var(--space-1);
    min-width: 0;
    margin-top: var(--space-2);
  }
  .yt-handle {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }

  .desc-box {
    position: relative;
    font-size: var(--text-md);
    line-height: var(--leading-normal);
  }
  .desc-ruler {
    position: absolute;
    visibility: hidden;
    white-space: pre;
    pointer-events: none;
  }
  .desc {
    display: block;
    width: 100%;
    margin: 0 0 var(--space-5);
    text-align: start;
    font: inherit;
    color: var(--ink-2);
  }
  button.desc {
    min-height: 3rem;
    margin-bottom: var(--space-2);
    padding: var(--space-3) 0;
  }
  .desc-closed {
    white-space: nowrap;
    overflow: hidden;
  }
  .desc-text {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .desc-more {
    color: var(--muted);
    white-space: nowrap;
  }
  .desc-closed .desc-more,
  .desc-ruler .desc-more {
    font-weight: 600;
    color: var(--fg);
  }
  .desc-less {
    display: block;
    padding-top: var(--space-1);
    font-weight: 600;
    color: var(--fg);
  }

  h3 {
    margin: var(--space-8) 0 var(--space-3);
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
    color: var(--ink-2);
  }

  /* Details: figures as tiles, the first and last watch as the ends of a line. */
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
  }
  .stat {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  .stat dt {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--ink-3);
  }
  .stat dd {
    font-family: var(--font-display);
    font-size: var(--text-2xl);
    line-height: var(--leading-tight);
    font-weight: 400;
    text-align: start;
    overflow-wrap: anywhere;
  }
  .span {
    display: flex;
    align-items: stretch;
    gap: var(--space-3);
    margin: var(--space-4) 0 0;
    font-variant-numeric: tabular-nums;
  }
  .span span {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
  }
  .span .end {
    text-align: right;
  }
  .span i {
    flex: 1;
    align-self: center;
    min-width: var(--space-4);
    height: 2px;
    background: var(--line);
  }
  .span small {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--ink-3);
  }
  .span time {
    font-size: var(--text-base);
    font-weight: 600;
  }

  .uploads {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-3);
  }
  .uploads a,
  .uploads .row {
    display: flex;
    gap: var(--space-3);
    min-height: 48px;
    color: inherit;
    text-decoration: none;
    border-radius: var(--radius-md);
    /* Bleeds the press highlight past the content without moving it. */
    margin: calc(var(--space-2) * -1);
    padding: var(--space-2);
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .uploads a:active {
    background: var(--tint);
    transition: none;
  }
  /* Rows added by "더보기" ease in, one after another. */
  .uploads li.more {
    animation: more-in var(--dur) var(--ease-out) both;
    animation-delay: calc(var(--i) * 40ms);
  }
  @keyframes more-in {
    from {
      opacity: 0;
      translate: 0 var(--space-2);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .uploads li.more {
      animation-name: more-fade;
    }
    @keyframes more-fade {
      from {
        opacity: 0;
      }
    }
  }
  .uploads .thumb {
    position: relative;
    flex: none;
    width: 8.5rem;
    aspect-ratio: 16 / 9;
    border-radius: var(--radius-md);
    overflow: hidden;
    background: var(--tint);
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
    padding: 0 var(--space-1);
    border-radius: var(--radius-xs);
    background: rgb(10 16 21 / 0.72);
    color: #fff;
    font-size: var(--text-xs);
    font-weight: 700;
    line-height: var(--leading-snug);
  }
  .vtext {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .vtitle {
    font-weight: 700;
    font-size: var(--text-base);
    line-height: var(--leading-snug);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .vmeta {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    color: var(--ink-3);
  }

  .empty {
    color: var(--ink-3);
    font-size: var(--text-base);
  }
  .insight-wrap {
    margin-top: var(--space-8);
  }

  /* Classic design: hairline sheet, bold sans figures, smaller grabber and thumbnails */
  :global([data-design='classic']) .detail::backdrop {
    animation-timing-function: ease-out;
  }
  :global([data-design='classic']) .sheet {
    border-width: 1px 1px 0;
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .sheet,
    :global([data-design='classic']) .sheet::backdrop {
      animation-timing-function: ease-out;
    }
  }
  :global([data-design='classic']) .grabber {
    width: 2.25rem;
    height: 0.3125rem;
  }
  :global([data-design='classic']) h2 {
    font-size: var(--text-xl);
    letter-spacing: var(--tracking-tight);
    font-weight: 700;
  }
  :global([data-design='classic']) .label,
  :global([data-design='classic']) .stat dt,
  :global([data-design='classic']) .span small {
    font-weight: inherit;
  }
  :global([data-design='classic']) h3 {
    margin-bottom: var(--space-2);
    font-size: var(--text-base);
    font-weight: 650;
    line-height: var(--leading-snug);
    color: inherit;
  }
  :global([data-design='classic']) .stat dd {
    font-family: inherit;
    font-size: var(--text-xl);
    letter-spacing: var(--tracking-tight);
    font-weight: 700;
  }
  :global([data-design='classic']) .span i {
    height: 1px;
    background: var(--border-strong);
  }
  :global([data-design='classic']) .uploads a,
  :global([data-design='classic']) .uploads .row {
    transition-timing-function: ease-out;
  }
  :global([data-design='classic']) .uploads .thumb {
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
