<script lang="ts">
  /**
   * Step-by-step guide to exporting from Google Takeout on a phone. A horizontal pager: drag or
   * flick (1:1 tracking, then a spring that inherits the release velocity and settles on the page
   * the projected motion points at), the buttons, or the arrow keys. The step is remembered.
   */
  import { onMount } from 'svelte'
  import { advance, MOVE, releaseVelocity, rubberband, SPRINGS } from '../../lib/spring'
  import type { Sample, SpringParams, SpringState } from '../../lib/spring'
  import { isDrag } from '../../lib/swipe'
  import { ease } from '../../lib/motion'
  import { CLASSIC } from '../../lib/design'
  import {
    TAKEOUT_URL,
    deviceGuideSteps,
    deviceHomeScreenTip,
    loadProgress,
    saveProgress,
    settlePage,
    visitStep,
  } from '../../lib/onboarding'
  import type { GuideStep } from '../../lib/onboarding'
  import Icon from '../Icon.svelte'
  import { Button } from '$ui/primitives/button'
  import GuideArt from './GuideArt.svelte'
  import { reducedMotion } from './motion.svelte'
  import { boldParts, l, t } from '../../lib/i18n.svelte'
  import type { PlainKey } from '../../lib/i18n.svelte'

  let { onback, onupload }: { onback: () => void; onupload: () => void } = $props()

  const TITLES: Record<GuideStep, PlainKey> = {
    open: 'guide.openTitle',
    choose: 'guide.chooseTitle',
    format: 'guide.formatTitle',
    create: 'guide.createTitle',
    email: 'guide.emailTitle',
  }

  /** Without the JSON step when the browser's language is one whose HTML dates we read. */
  const steps = deviceGuideSteps()
  const lastStep = steps.length - 1

  let progress = loadProgress()
  let index = $state(Math.min(progress.step, lastStep))
  let width = $state(0)
  /** Track offset in px; at rest it is -index * width. */
  let pos = $state(0)
  let dragging = $state(false)
  /** Reduced motion: the page that just appeared fades in instead of sliding. */
  let fadeKey = $state(0)

  let spring: SpringState = { position: 0, velocity: 0, target: 0 }
  /** `back` for settling on the same page (a little overshoot), `fly` for moving on. Classic:
   * always `MOVE` (critically damped). */
  let params: SpringParams = CLASSIC ? MOVE : SPRINGS.fly
  /** The bar fills on the `fill` spring; the number of steps done is `index + 1`. */
  const fillEase = $derived((reducedMotion.current, ease('fill')))
  let raf = 0
  let lastT = 0

  function remember(i: number) {
    progress = visitStep(progress, i, Date.now(), steps)
    saveProgress(progress)
  }

  function frame(t: number) {
    const dt = lastT ? (t - lastT) / 1000 : 1 / 60
    lastT = t
    const r = advance(spring, params, dt)
    spring = r.state
    pos = spring.position
    raf = r.done ? 0 : requestAnimationFrame(frame)
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  /** Settles on page `i`, starting from where the track is now with the given velocity (px/s). */
  function goTo(i: number, velocity = 0) {
    const next = Math.max(0, Math.min(lastStep, i))
    const changed = next !== index
    index = next
    remember(next)
    const target = -next * width
    stop()
    if (reducedMotion.current || width === 0) {
      pos = target
      if (changed) fadeKey++
      return
    }
    if (!CLASSIC) params = changed ? SPRINGS.fly : SPRINGS.back
    spring = { position: pos, velocity, target }
    lastT = 0
    raf = requestAnimationFrame(frame)
  }

  // ---- drag -------------------------------------------------------------------------------------

  let pointerId: number | null = null
  let startX = 0
  let startY = 0
  let startPos = 0
  let fromIndex = 0
  /** null until the gesture picks an axis; false means it is a vertical scroll, not ours. */
  let horizontal: boolean | null = null
  let samples: Sample[] = []
  let suppressClick = false

  function onpointerdown(e: PointerEvent) {
    if (pointerId !== null || !e.isPrimary || e.button !== 0) return
    pointerId = e.pointerId
    startX = e.clientX
    startY = e.clientY
    // Catch the track where it is, even mid-flight.
    stop()
    startPos = pos
    fromIndex = index
    horizontal = null
    samples = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }]
  }

  function onpointermove(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    const dx = e.clientX - startX
    const dy = e.clientY - startY
    if (horizontal === null) {
      if (!isDrag(dx, dy)) return
      horizontal = Math.abs(dx) > Math.abs(dy)
      if (!horizontal) return release()
      dragging = true
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        // The pointer is already gone (released between events): tracking still works.
      }
    }
    if (!horizontal) return
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
    if (samples.length > 12) samples.shift()
    const min = -lastStep * width
    let p = startPos + dx
    if (p > 0) p = rubberband(p, width)
    else if (p < min) p = min - rubberband(min - p, width)
    pos = p
  }

  function onpointerup(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    if (dragging) {
      samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
      const { vx } = releaseVelocity(samples, e.timeStamp)
      const dx = pos + fromIndex * width
      suppressClick = true
      goTo(settle(fromIndex, dx, vx), vx)
    } else if (raf === 0 && pos !== -index * width) {
      goTo(index)
    }
    release()
  }

  function onpointercancel(e: PointerEvent) {
    if (e.pointerId !== pointerId) return
    if (dragging) goTo(index)
    release()
  }

  function release() {
    pointerId = null
    dragging = false
    horizontal = null
  }

  const settle = (from: number, dx: number, vx: number) =>
    settlePage(from, dx, vx, width, steps.length)

  /** A drag that ends over a link or button must not also press it. */
  function onclickcapture(e: MouseEvent) {
    if (!suppressClick) return
    suppressClick = false
    e.preventDefault()
    e.stopPropagation()
  }

  // ---- layout and keys --------------------------------------------------------------------------

  function measure(el: HTMLElement) {
    const ro = new ResizeObserver(() => {
      width = el.clientWidth
      if (pointerId === null) {
        stop()
        pos = -index * width
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }

  onMount(() => {
    remember(index)
    const onkey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable]')) return
      if (e.key === 'ArrowRight') goTo(index + 1)
      else if (e.key === 'ArrowLeft') goTo(index - 1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onkey)
    return () => {
      window.removeEventListener('keydown', onkey)
      stop()
    }
  })

  const last = $derived(index === lastStep)

  type RichPart = { text: string; bold: boolean; chip?: 'list' | 'file' }
  /**
   * Body text → parts to render as elements, never as HTML: `**bold**`, and `[[list:label]]` /
   * `[[file:label]]` for a label shown as the chip Takeout draws it in.
   */
  function richParts(text: string): RichPart[] {
    const bits = text.split(/\[\[(list|file):(.+?)\]\]/)
    const parts: RichPart[] = []
    for (let i = 0; i < bits.length; i += 3) {
      parts.push(...boldParts(bits[i]))
      const label = bits[i + 2]
      if (label) parts.push({ text: label, bold: false, chip: bits[i + 1] as 'list' | 'file' })
    }
    return parts
  }
</script>

<main class="guide">
  <div class="top enter">
    {#if CLASSIC}
      <button class="back" type="button" onclick={onback}>
        <Icon name="chevron-left" />
        {t('guide.home')}
      </button>
      <button class="skip" type="button" onclick={onupload}>{t('guide.haveFile')}</button>
    {:else}
      <Button variant="ghost" size="sm" class="-ml-1 pr-4 pl-2" type="button" onclick={onback}>
        <Icon name="chevron-left" />
        {t('guide.home')}
      </Button>
      <Button variant="ghost" size="sm" class="px-3" type="button" onclick={onupload}>
        {t('guide.haveFile')}
      </Button>
    {/if}
  </div>

  <div
    class="steps enter"
    style:--i="1"
    role="progressbar"
    aria-label={t('guide.progress')}
    aria-valuemin={1}
    aria-valuemax={steps.length}
    aria-valuenow={index + 1}
    aria-valuetext={t('guide.progressText', { total: steps.length, n: index + 1 })}
  >
    {#if CLASSIC}
      {#each steps as s, i (s)}
        <span class:done={i <= index}></span>
      {/each}
    {:else}
      <span class="meter">
        <span
          class="fill"
          style:transform="translateX({-(1 - (index + 1) / steps.length) * 100}%)"
          style:transition="transform {fillEase.duration}ms {fillEase.easing}"
        ></span>
      </span>
      <span class="count font-display text-xl leading-none" aria-hidden="true">
        {index + 1} / {steps.length}
      </span>
    {/if}
  </div>

  <div
    class="viewport enter"
    role="group"
    aria-roledescription={t('guide.slide')}
    aria-label={t('guide.steps')}
    class:dragging
    style:--i="2"
    {@attach measure}
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    {onpointercancel}
    onlostpointercapture={onpointercancel}
    {onclickcapture}
  >
    <div class="track" style:transform="translate3d({pos}px, 0, 0)">
      {#each steps as s, i (s)}
        {@const current = i === index}
        <section
          class="page"
          aria-roledescription={t('guide.stepRole')}
          aria-label={t('guide.stepLabel', { n: i + 1, title: t(TITLES[s]) })}
          inert={!current}
        >
          {#key current && reducedMotion.current ? fadeKey : 0}
            <div class="page-body" class:fade-in={current && reducedMotion.current}>
              <GuideArt step={s} playing={current && !reducedMotion.current} />
              <div class="text">
                {#if CLASSIC}
                  <p class="eyebrow">
                    <span>{t('classic.guide.step', { n: i + 1 })}</span>
                  </p>
                {/if}
                <h1 class={CLASSIC ? undefined : 'font-display text-30 leading-snug'}>
                  {t(TITLES[s])}
                </h1>
                {#if s === 'open'}
                  <p>{t('guide.openBody')}</p>
                  <Button
                    block
                    class="mt-1"
                    href={TAKEOUT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('guide.openButton')}
                    <Icon name="external" size={18} />
                  </Button>
                  <p class="muted small">{t('guide.openNote')}</p>
                {:else if s === 'choose'}
                  <p>{@render rich('guide.chooseBody')}</p>
                  <p class="muted small">{t('guide.chooseNote')}</p>
                {:else if s === 'format'}
                  <p>{@render rich('guide.formatBody')}</p>
                {:else if s === 'create'}
                  <p>{@render rich('guide.createBody')}</p>
                {:else}
                  <p>{t('guide.emailBody')}</p>
                  <p class="muted small">
                    {t('guide.emailNote')}
                    {deviceHomeScreenTip(l())}
                  </p>
                {/if}
              </div>
            </div>
          {/key}
        </section>
      {/each}
    </div>
  </div>

  <nav class="nav material enter" style:--i="3" aria-label={t('guide.nav')}>
    <Button
      variant="outline"
      size="icon"
      type="button"
      aria-label={t('guide.prev')}
      disabled={index === 0}
      onclick={() => goTo(index - 1)}
    >
      <Icon name="arrow-left" />
    </Button>
    {#if last}
      <Button class="flex-1" type="button" onclick={onupload}>
        {t('guide.gotFile')}
      </Button>
    {:else}
      <Button
        variant={index > 0 ? 'default' : 'outline'}
        class="flex-1"
        type="button"
        onclick={() => goTo(index + 1)}
      >
        {t('common.next')}
        <Icon name="arrow-right" size={18} />
      </Button>
    {/if}
  </nav>
</main>

{#snippet rich(key: PlainKey)}
  {#each richParts(t(key)) as part, i (i)}{#if part.chip}<span class="chip">
        <Icon name={part.chip === 'list' ? 'list-bullet' : 'file'} size={14} />{part.text}
      </span>{:else if part.bold}<b>
        {part.text}
      </b>{:else}{part.text}{/if}{/each}
{/snippet}

<style>
  .guide {
    max-width: 35rem;
    min-height: 100dvh;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top);
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) max(1.25rem, env(safe-area-inset-right)) 0
      max(1.25rem, env(safe-area-inset-left));
  }
  /* The HUD bar of the deck: 16px thick, blue, a light stripe along the top. */
  .steps {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) max(1.25rem, env(safe-area-inset-right)) 0
      max(1.25rem, env(safe-area-inset-left));
  }
  .meter {
    position: relative;
    flex: 1;
    height: var(--space-4);
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  .fill {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-full);
    background: var(--blue);
    will-change: transform;
  }
  .fill::after {
    content: '';
    position: absolute;
    inset: var(--space-1) var(--space-2) auto;
    height: 30%;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--float) 35%, transparent);
  }
  .count {
    min-width: 3rem;
    color: var(--ink);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .viewport {
    flex: 1;
    overflow: clip;
    touch-action: pan-y;
  }
  .viewport.dragging {
    user-select: none;
    -webkit-user-select: none;
    cursor: grabbing;
  }
  .track {
    display: flex;
    align-items: flex-start;
    will-change: transform;
  }
  .page {
    flex: 0 0 100%;
    min-width: 0;
    padding: var(--space-5) max(1.25rem, env(safe-area-inset-right)) var(--space-6)
      max(1.25rem, env(safe-area-inset-left));
  }
  .page-body {
    display: grid;
    gap: var(--space-6);
    align-items: start;
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .text p {
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    overflow-wrap: break-word;
    word-break: keep-all;
  }
  .text p.small {
    color: var(--ink-3);
    font-size: var(--text-md);
    line-height: var(--leading-compact);
  }
  .text b {
    font-weight: 800;
  }
  /* A Takeout label as the outlined chip it appears in there */
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border: 2px solid var(--line);
    border-radius: var(--radius-full);
    color: var(--link);
    font-size: var(--text-md);
    font-weight: 700;
    line-height: 1.5rem;
    white-space: nowrap;
  }

  /* Two columns where the screen is wide, or short (phones held sideways). */
  @media (min-width: 60rem), (orientation: landscape) and (max-height: 520px) {
    .guide {
      max-width: 52rem;
    }
    .page-body {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-8);
      align-items: center;
    }
  }
  @media (orientation: landscape) and (max-height: 520px) {
    .page {
      padding-top: var(--space-2);
    }
    .page-body {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr);
    }
    /* The illustration fits the height left between the top bar and the buttons. */
    .page-body > :global(.frame) {
      width: 100%;
      max-width: calc((100dvh - 11.5rem) * 320 / 224);
    }
  }

  .nav {
    position: sticky;
    bottom: 0;
    z-index: 5;
    display: flex;
    gap: var(--space-3);
    padding: var(--space-3) max(1.25rem, env(safe-area-inset-right))
      max(0.75rem, env(safe-area-inset-bottom)) max(1.25rem, env(safe-area-inset-left));
    border-top: 2px solid var(--line);
  }
  .fade-in {
    animation: fade-in var(--dur) ease-out;
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }

  /* Classic design: blue text buttons, five thin segments and a step eyebrow; two columns from
     40rem. */
  :global([data-design='classic']) .guide {
    max-width: 52rem;
  }
  :global([data-design='classic']) .top {
    padding: var(--space-1) max(0.5rem, env(safe-area-inset-right)) 0
      max(0.5rem, env(safe-area-inset-left));
  }
  :global([data-design='classic']) .back,
  :global([data-design='classic']) .skip {
    display: inline-flex;
    align-items: center;
    min-height: 48px;
    border-radius: var(--radius-md);
    color: var(--accent);
    font-size: var(--text-base);
    font-weight: 500;
  }
  :global([data-design='classic']) .back {
    gap: var(--space-half);
    padding: 0 var(--space-3) 0 var(--space-1);
  }
  :global([data-design='classic']) .skip {
    padding: 0 var(--space-3);
  }
  :global([data-design='classic']) .back:active,
  :global([data-design='classic']) .skip:active {
    opacity: 0.55;
  }
  :global([data-design='classic']) .steps {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: var(--space-1);
    padding: var(--space-1) max(1rem, env(safe-area-inset-right)) 0
      max(1rem, env(safe-area-inset-left));
  }
  :global([data-design='classic']) .steps span {
    position: relative;
    height: 3px;
    border-radius: var(--radius-2xs);
    background: var(--border);
    overflow: hidden;
  }
  :global([data-design='classic']) .steps span::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--primary);
    transform: scaleX(0);
    transform-origin: left;
    transition: transform var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .steps span.done::after {
    transform: scaleX(1);
  }
  :global([data-design='classic']) .page {
    padding: var(--space-4) max(1rem, env(safe-area-inset-right)) var(--space-6)
      max(1rem, env(safe-area-inset-left));
  }
  :global([data-design='classic']) .page-body {
    gap: var(--space-5);
  }
  :global([data-design='classic']) .text p {
    line-height: var(--leading-relaxed);
  }
  :global([data-design='classic']) .text p.small {
    line-height: var(--leading-normal);
  }
  :global([data-design='classic']) .text b {
    font-weight: 650;
  }
  :global([data-design='classic']) .chip {
    border: 1px solid var(--border-strong);
    font-weight: 550;
  }
  :global([data-design='classic']) .text .eyebrow {
    font-size: var(--text-sm);
    font-weight: 600;
    letter-spacing: var(--tracking-wide);
    color: var(--accent);
    line-height: var(--leading-snug);
    margin-bottom: calc(var(--space-2) * -1);
  }
  :global([data-design='classic']) h1 {
    font-size: var(--text-2xl);
    word-break: keep-all;
  }
  :global([data-design='classic']) .nav {
    padding: var(--space-3) max(1rem, env(safe-area-inset-right))
      max(0.75rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
    border-top-width: 1px;
  }
  @media (min-width: 40rem), (orientation: landscape) and (max-height: 520px) {
    :global([data-design='classic']) .page-body {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: var(--space-6);
      align-items: center;
    }
  }
  @media (orientation: landscape) and (max-height: 520px) {
    :global([data-design='classic']) .page {
      padding-top: var(--space-2);
    }
    :global([data-design='classic']) .page-body {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .steps span::after {
      transition: none;
    }
  }
</style>
