<script lang="ts">
  import Icon from '../ui/Icon.svelte'
  import { Button } from '$ui/primitives/button'
  import { cn } from '$lib/utils'
  import { onMount, tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { getSettings, putSettings } from '../lib/db'
  import {
    enterFullscreen,
    exitFullscreen,
    fullscreen,
    suggestFullscreen,
  } from '../lib/fullscreen.svelte'
  import { buzz } from '../lib/haptics'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ChannelReport } from '../lib/types'
  import { count } from '../lib/format'
  import { t } from '../lib/i18n.svelte'
  import type { PlainKey } from '../lib/i18n.svelte'
  import { advance, MOMENTUM, MOVE, project, releaseVelocity } from '../lib/spring'
  import type { Sample, SpringParams, SpringState } from '../lib/spring'
  import {
    DECISION_OF,
    flyOutOffset,
    isDrag,
    progress,
    armedDir,
    resolveRelease,
    rotationFor,
    stampOpacity,
    type SwipeDecision,
    type SwipeDir,
  } from '../lib/swipe'
  import type { UploadedVideo } from '../lib/analysis'
  import Card from '../ui/Card.svelte'
  import CardDetail from '../ui/CardDetail.svelte'
  import ChannelInsight from '../ui/ChannelInsight.svelte'

  interface ChannelExtra {
    thumbnailUrl?: string
    subscriberCount?: number
    handle?: string
    description?: string
    recentUploads?: UploadedVideo[]
    /** false: YouTube has no such channel (deleted, terminated or hidden). */
    found?: boolean
  }

  interface Props {
    deck: DeckState
    /** Reference time (meta.now = latest watch in history) for relative dates. */
    now: number
    /** Optional per-channel details (hosted lookups): thumbnail and subscriber count. */
    extra?: (channelId: string) => ChannelExtra | undefined
    onfinish: () => void
    onsettings?: () => void
    onhome?: () => void
  }

  let { deck, now, extra, onfinish, onsettings, onhome }: Props = $props()

  /**
   * Decision names that need the whole button on a phone ("Unsubscribe"): the low button row
   * drops their icons rather than clip the label. Korean ("구독 취소", "유지") keeps them.
   */
  const longLabels = $derived(t('verdict.unsub').length + t('verdict.keep').length > 10)

  /** Top card offset from its resting place (px): the on-screen (presentation) value. */
  let x = $state(0)
  let y = $state(0)
  /** A finger (or mouse) is moving the top card. */
  let dragging = $state(false)
  /** The top card's springs are running (spring back, or coming back from undo). */
  let springing = $state(false)
  let size = $state({ width: 400, height: 600 })
  let detail = $state<ChannelReport | null>(null)
  let announce = $state('')
  let help = $state(false)
  /** Off until the setting is read. */
  let haptics = false
  /** First-run swipe guide over the card (non-blocking: the card stays usable underneath). */
  let coach = $state(false)
  /** Points at the fullscreen button on each visit, after the swipe guide, until a decision. */
  let fsNudge = $state(false)
  let settingsRead = $state(false)
  $effect(() => {
    if (settingsRead && !coach && untrack(() => suggestFullscreen())) fsNudge = true
  })
  let saveState = $state<'idle' | 'saved' | 'failed'>('idle')
  /** Last shown text, kept while the status fades out. */
  let saveLabel = $state('')
  /** Reduced motion: the card that just came back from undo fades in. */
  let appearId = $state<string | null>(null)

  /**
   * Decided cards on their way out. They are copies drawn above the stack, so the next card is
   * the top card (and usable) the moment a decision is made.
   */
  interface Ghost {
    key: number
    card: ChannelReport
    dir: SwipeDir
    x: number
    y: number
    fade: boolean
  }
  let ghosts = $state<Ghost[]>([])
  /** Spring state per ghost (not reactive: stepped every frame, written to `ghosts`). */
  const ghostSprings: Record<
    number,
    { sx: SpringState; sy: SpringState; p: SpringParams; t0: number } | undefined
  > = {}
  const flying = () => Object.keys(ghostSprings).length > 0
  let ghostSeq = 0

  let stageEl: HTMLElement
  let sideEl: HTMLElement | undefined = $state()
  /** Directions of decisions made in this session, so undo can bring a card back from its side. */
  const dirStack: SwipeDir[] = []
  let undoing = false

  const stack = $derived(deck.current ? [deck.current, ...deck.upcoming.slice(0, 2)] : [])
  const counts = $derived(deck.counts)
  const stamps = $derived(stampOpacity(x, y, size.width, size.height))
  /** How far the top card leans toward a decision (0..1): the cards behind rise to meet it. */
  const lean = $derived.by(() => {
    const p = progress(x, y, size.width, size.height)
    return Math.min(1, Math.max(p.left, p.right, p.up))
  })

  // The last card's exit plays out before the result screen.
  $effect(() => {
    if (deck.done && ghosts.length === 0) untrack(() => onfinish())
  })

  // ---- wide screens: analysis side panel -----------------------------------------------------

  /** Tablet landscape / desktop. The deck fills the viewport, so viewport size = deck size. */
  const WIDE_QUERY = '(min-width: 1100px) and (min-height: 600px)'
  const wideMq = typeof matchMedia === 'function' ? matchMedia(WIDE_QUERY) : null
  let wide = $state(wideMq?.matches ?? false)

  $effect(() => {
    if (!wideMq) return
    const on = () => (wide = wideMq.matches)
    on()
    wideMq.addEventListener('change', on)
    return () => wideMq.removeEventListener('change', on)
  })

  // A new top card starts its analysis from the top.
  $effect(() => {
    void deck.current?.channelId
    if (sideEl) sideEl.scrollTop = 0
  })

  onMount(() => {
    let alive = true
    getSettings()
      .then((s) => {
        if (!alive) return
        haptics = s.haptics
        if (!s.onboarded) coach = true
        settingsRead = true
      })
      .catch(() => undefined)
    return () => {
      alive = false
      clearTimeout(saveTimer)
      cancelAnimationFrame(raf)
      for (const t of fadeTimers) clearTimeout(t)
      fadeTimers.length = 0
      clearTimeout(holdTimer)
    }
  })

  function closeHelp() {
    if (!help) return
    help = false
    refocus()
  }

  /** After a modal closes: back to the top card unless focus already went somewhere useful. */
  function refocus() {
    void tick().then(() => {
      const a = document.activeElement
      if (!a || a === document.body) topEl()?.focus({ preventScroll: true })
    })
  }

  /** Opens a native modal dialog (focus trap, inert page, Esc = cancel) and focuses its default. */
  function modal(node: HTMLDialogElement) {
    if (!node.open) node.showModal()
    node.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      if (node.open) node.close()
    }
  }

  /** A click on the ::backdrop targets the dialog itself (content sits in an inner box). */
  const onBackdrop = (close: () => void) => (e: MouseEvent) => {
    if (e.target === e.currentTarget) close()
  }

  // ---- autosave status ----------------------------------------------------------------------

  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let saveSeq = 0

  function saved() {
    const seq = ++saveSeq
    clearTimeout(saveTimer)
    saveLabel = t('deck.autosaved')
    saveState = 'saved'
    saveTimer = setTimeout(() => {
      if (seq === saveSeq) saveState = 'idle'
    }, 2000)
  }

  function saveFailed() {
    saveSeq++
    clearTimeout(saveTimer)
    saveLabel = t('deck.saveFailed')
    saveState = 'failed'
  }

  /** The colour wash that fills the top card while it leans toward a choice. */
  const CHOICES: { dir: SwipeDir; kind: SwipeDecision; label: PlainKey }[] = [
    { dir: 'right', kind: 'keep', label: 'verdict.keep' },
    { dir: 'left', kind: 'unsub', label: 'verdict.unsub' },
    { dir: 'up', kind: 'skip', label: 'decision.skip' },
  ]
  const KIND_OF: Record<SwipeDir, SwipeDecision> = DECISION_OF
  const ICON_OF = { keep: 'check', unsub: 'x', skip: 'clock' } as const

  const VERB = { right: 'verdict.keep', left: 'verdict.unsub', up: 'decision.skip' } as const

  const reducedMq =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
  let reducedMotion = $state(reducedMq?.matches ?? false)
  $effect(() => {
    if (!reducedMq) return
    const on = () => (reducedMotion = reducedMq.matches)
    reducedMq.addEventListener('change', on)
    return () => reducedMq.removeEventListener('change', on)
  })
  const reduced = (): boolean => reducedMotion

  const topEl = (): HTMLElement | null =>
    stageEl?.querySelector<HTMLElement>('.slot[data-top]') ?? null

  function measure() {
    const el = topEl()
    if (el && el.offsetWidth > 0) size = { width: el.offsetWidth, height: el.offsetHeight }
  }

  // ---- springs ------------------------------------------------------------------------------

  /** Release speed (px/s) above which the motion counts as momentum-driven (a flick). */
  const FLICK = 300
  /**
   * A button or key throw has no finger to carry, so it must not start at full speed (a jump in
   * velocity reads as a jerk). It gets a gentle nudge and a softer spring that eases it up to
   * speed, so the card visibly lifts off and accelerates away.
   */
  const NUDGE = 250
  const THROWN: SpringParams = { dampingRatio: 1, response: 0.62 }

  let sx: SpringState = { position: 0, velocity: 0, target: 0 }
  let sy: SpringState = { position: 0, velocity: 0, target: 0 }
  let topParams: SpringParams = MOVE
  let raf = 0
  let lastT = 0
  const fadeTimers: ReturnType<typeof setTimeout>[] = []

  function frame(t: number) {
    const dt = Math.max(0, (t - lastT) / 1000)
    lastT = t
    if (springing) {
      const ax = advance(sx, topParams, dt)
      const ay = advance(sy, topParams, dt)
      sx = ax.state
      sy = ay.state
      x = sx.position
      y = sy.position
      if (ax.done && ay.done) springing = false
    }
    if (flying()) {
      const gone: number[] = []
      for (const g of ghosts) {
        const s = ghostSprings[g.key]
        if (!s) continue
        const ax = advance(s.sx, s.p, dt)
        const ay = advance(s.sy, s.p, dt)
        s.sx = ax.state
        s.sy = ay.state
        g.x = s.sx.position
        g.y = s.sy.position
        // Off-screen long before it is exactly on target: drop it once it is close.
        const near =
          Math.abs(s.sx.position - s.sx.target) < 24 && Math.abs(s.sy.position - s.sy.target) < 24
        if ((ax.done && ay.done) || near || t - s.t0 > 1500) gone.push(g.key)
      }
      if (gone.length > 0) {
        for (const k of gone) delete ghostSprings[k]
        ghosts = ghosts.filter((g) => !gone.includes(g.key))
      }
    }
    raf = springing || flying() ? requestAnimationFrame(frame) : 0
  }

  function run() {
    if (raf) return
    lastT = performance.now()
    raf = requestAnimationFrame(frame)
  }

  /** Stops the top card where it is (its on-screen position stays). */
  function holdTop() {
    springing = false
    sx = { position: x, velocity: 0, target: x }
    sy = { position: y, velocity: 0, target: y }
  }

  /** Puts the top card back at rest instantly (a new top card, or a cancelled gesture). */
  function resetTop() {
    springing = false
    dragging = false
    ptr = null
    x = 0
    y = 0
    sx = { position: 0, velocity: 0, target: 0 }
    sy = { position: 0, velocity: 0, target: 0 }
  }

  /** Springs the top card from where it is to rest, carrying `vx`/`vy` (px/s). */
  function springTo0(vx: number, vy: number) {
    if (reduced()) {
      resetTop()
      return
    }
    topParams = Math.hypot(vx, vy) > FLICK ? MOMENTUM : MOVE
    sx = { position: x, velocity: vx, target: 0 }
    sy = { position: y, velocity: vy, target: 0 }
    springing = true
    run()
  }

  // ---- transforms ---------------------------------------------------------------------------

  function cardTransform(cx: number, cy: number): string {
    const r = reduced() ? 0 : rotationFor(cx, size.width)
    return `translate3d(${cx}px, ${cy}px, 0) rotate(${r}deg)`
  }

  function behindTransform(depth: number): string {
    const d = Math.max(0, depth - lean)
    return `translateY(${d * 10}px) scale(${1 - d * 0.04})`
  }

  // ---- decisions ----------------------------------------------------------------------------

  /** Hides the swipe guide and remembers it (settings in IndexedDB). */
  function endCoach() {
    if (!coach) return
    coach = false
    void getSettings()
      .then((s) => (s.onboarded ? undefined : putSettings({ ...s, onboarded: true })))
      .catch(() => undefined)
  }

  /**
   * Narrow landscape with free space left of the card: the instructions sit there. Otherwise,
   * on narrow screens, they come up as a bottom sheet over the card's lower part. The card is
   * never scaled down for the guide.
   */
  let coachBeside = $state(false)

  function measureCoach() {
    const el = topEl()
    if (!el) return
    // Layout width, not the bounding box: the demo sway moves the card sideways.
    coachBeside = (innerWidth - el.offsetWidth) / 2 >= 340
  }
  $effect(() => {
    if (!coach) return
    let raf = requestAnimationFrame(measureCoach)
    const later = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measureCoach)
    }
    const ro = new ResizeObserver(later)
    if (stageEl) ro.observe(stageEl)
    addEventListener('resize', later)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      removeEventListener('resize', later)
    }
  })
  /** While the guide shows, the resting top card acts out each swipe (not with reduced motion). */
  const demo = $derived(coach && !reducedMotion && !dragging && !springing && x === 0 && y === 0)

  function showCoach() {
    help = false
    coach = true
  }

  /**
   * Decides the top card. It leaves as a ghost from where it is on screen, in the direction it
   * was thrown, carrying `v` (px/s); the next card is usable at once.
   */
  function commit(dir: SwipeDir, v: { vx: number; vy: number } | null = null) {
    if (detail || undoing || help) return
    endCoach()
    fsNudge = false
    const card = deck.current
    if (!card) return
    // A drag already ticked when it crossed the line; a button, key or flick has not ticked yet.
    if (haptics && armed !== dir) buzz()
    armed = null
    measure()
    const hadFocus = !!stageEl?.contains(document.activeElement)

    // Velocity: the finger's, else the spring's (if it was moving), else a default throw.
    let vx = v ? v.vx : springing ? sx.velocity : 0
    let vy = v ? v.vy : springing ? sy.velocity : 0
    if (!v) {
      if (dir === 'right') vx = Math.max(vx, NUDGE)
      else if (dir === 'left') vx = Math.min(vx, -NUDGE)
      else vy = Math.min(vy, -NUDGE)
    }
    const flick = !!v && Math.hypot(v.vx, v.vy) > FLICK
    // Keep the throw's sideways momentum, within reason.
    const lim = (n: number, m: number) => Math.max(-m, Math.min(m, n))
    const o = flyOutOffset(
      dir,
      size,
      { width: innerWidth, height: innerHeight },
      {
        dx: x + lim(project(vx, 0.99), size.width * 0.5),
        // A sideways throw without a finger rises a little, so it arcs instead of sliding flat.
        dy:
          y +
          lim(project(vy, 0.99), size.height * 0.3) -
          (!v && dir !== 'up' ? size.height * 0.08 : 0),
      },
    )
    const key = ++ghostSeq
    const fade = reduced()
    ghosts.push({ key, card, dir, x, y, fade })
    if (fade) {
      const t = setTimeout(() => {
        fadeTimers.splice(fadeTimers.indexOf(t), 1)
        ghosts = ghosts.filter((g) => g.key !== key)
      }, 180)
      fadeTimers.push(t)
    } else {
      ghostSprings[key] = {
        sx: { position: x, velocity: vx, target: o.x },
        sy: { position: y, velocity: vy, target: o.y },
        p: v ? (flick ? MOMENTUM : MOVE) : THROWN,
        t0: performance.now(),
      }
      run()
    }
    resetTop()
    holdToast = ''
    clearTimeout(holdTimer)

    dirStack.push(dir)
    announce = `${t(VERB[dir])}: ${card.title}`
    deck.decide(DECISION_OF[dir]).then(saved, (err: unknown) => {
      console.error(err)
      saveFailed()
      announce = t('deck.announceSaveFailed', { title: card.title })
    })
    if (hadFocus) void tick().then(() => topEl()?.focus({ preventScroll: true }))
  }

  async function undo() {
    if (!deck.canUndo || undoing || detail || help) return
    resetTop()
    undoing = true
    const dir = dirStack.pop() ?? null
    let back: ChannelReport | null = null
    let failed = false
    try {
      back = await deck.undo()
    } catch (err) {
      console.error(err)
      failed = true
    }
    undoing = false
    if (failed) saveFailed()
    else if (back) {
      saved()
    }
    if (!back) {
      if (dir) dirStack.push(dir)
      announce = t('deck.undoFailed')
      return
    }
    announce = t('deck.undone', { title: back.title })
    // It comes back the way it left. Still flying? Catch it where it is, with its momentum.
    const g = ghosts.findLast((h) => h.card.channelId === back.channelId)
    const gs = g ? ghostSprings[g.key] : undefined
    if (g) {
      delete ghostSprings[g.key]
      ghosts = ghosts.filter((h) => h !== g)
    }
    if (reduced() || (!gs && !dir)) {
      appearId = back.channelId
    } else {
      measure()
      const from = gs
        ? { x: gs.sx.position, y: gs.sy.position, vx: gs.sx.velocity, vy: gs.sy.velocity }
        : {
            ...flyOutOffset(dir ?? 'up', size, { width: innerWidth, height: innerHeight }),
            vx: 0,
            vy: 0,
          }
      x = from.x
      y = from.y
      topParams = MOVE
      sx = { position: from.x, velocity: from.vx, target: 0 }
      sy = { position: from.y, velocity: from.vy, target: 0 }
      springing = true
      run()
    }
    await tick()
    topEl()?.focus({ preventScroll: true })
  }

  // ---- pointer gestures ---------------------------------------------------------------------

  interface Track {
    id: number
    /** Grab offset: pointer minus card offset, so the card stays where it was grabbed. */
    ox: number
    oy: number
    /** Where the press started (for the tap/drag hysteresis). */
    startX: number
    startY: number
    samples: Sample[]
    dragging: boolean
  }
  let ptr: Track | null = null
  let suppressClick = false
  /** The direction the held card is past the commit line in; it ticks when this changes. */
  let armed: SwipeDir | null = null

  /**
   * This long after a card was first picked up, if it is still undecided, suggest swiping it
   * up to decide later. Whether it is still held does not matter.
   */
  const HOLD_HINT_MS = 5000
  /** The hint eases in and out instead of switching on and off. */
  const LATER_IN = { duration: 450, easing: cubicOut }
  const LATER_OUT = { duration: 320, easing: cubicOut }
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let holdToast = $state('')
  /** The card the timer runs for (or the hint was shown for): at most once per card. */
  let holdId: string | null = null

  // The hint stays until its card leaves the top, however that happens (swipe, button, undo).
  $effect(() => {
    if (holdToast && deck.current?.channelId !== holdId) holdToast = ''
  })

  function startHold() {
    const id = deck.current?.channelId
    if (!id || id === holdId) return
    clearTimeout(holdTimer)
    holdId = id
    holdTimer = setTimeout(() => {
      // Decided already, reading the detail, or pulling it up right now: no need.
      if (deck.current?.channelId !== id || detail || help || (ptr && armed === 'up')) return
      holdToast = t('deck.holdHint')
      announce = holdToast
    }, HOLD_HINT_MS)
  }

  function onpointerdown(e: PointerEvent) {
    if (ptr || detail || undoing) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    suppressClick = false
    const el = e.currentTarget as HTMLElement
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic/inactive pointer (e.g. tests): dragging still works while over the card.
    }
    // Grabbing a moving card catches it where it is: no jump, no waiting.
    const caught = springing
    if (caught) holdTop()
    ptr = {
      id: e.pointerId,
      ox: e.clientX - x,
      oy: e.clientY - y,
      startX: e.clientX,
      startY: e.clientY,
      samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
      dragging: caught,
    }
    if (caught) {
      startHold()
      dragging = true
      measure()
    }
  }

  function onpointermove(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    if (!p.dragging) {
      if (!isDrag(e.clientX - p.startX, e.clientY - p.startY)) return
      p.dragging = true
      dragging = true
      startHold()
      measure()
    }
    p.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
    while (p.samples.length > 2 && e.timeStamp - p.samples[0].t > 150) p.samples.shift()
    x = e.clientX - p.ox
    y = e.clientY - p.oy
    const now = armedDir(x, y, size.width, size.height, armed)
    if (now !== armed) {
      armed = now
      if (haptics) buzz()
    }
  }

  function onpointerup(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (!p.dragging) return // a tap: the click handler opens the detail
    suppressClick = true
    dragging = false
    const v = releaseVelocity(p.samples, e.timeStamp)
    const dir = resolveRelease(x, y, v.vx, v.vy, size.width, size.height)
    if (dir) commit(dir, v)
    else springTo0(v.vx, v.vy)
    armed = null
  }

  function onpointercancel(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (!p.dragging) return
    dragging = false
    armed = null
    springTo0(0, 0)
  }

  function onclick() {
    if (suppressClick) {
      suppressClick = false
      return
    }
    if (!dragging) openDetail()
  }

  function openDetail() {
    if (deck.current && !undoing && !help) detail = deck.current
  }

  // ---- keyboard -----------------------------------------------------------------------------

  function isTyping(t: EventTarget | null): boolean {
    if (!(t instanceof HTMLElement)) return false
    return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    const helpKey = e.key === '?' || (e.code === 'Slash' && e.shiftKey)
    if (help) {
      // Esc is native (dialog cancel); ? toggles the overlay closed again.
      if (helpKey) {
        e.preventDefault()
        closeHelp()
      }
      return
    }
    if (detail) return
    if (isTyping(e.target)) return
    if (helpKey) {
      e.preventDefault()
      if (!e.repeat) help = true
      return
    }
    const target = e.target instanceof HTMLElement ? e.target : null
    const onControl = !!target?.closest('button, a, [role="button"]:not([data-top])')

    let dir: SwipeDir | null = null
    if (e.key === 'ArrowLeft') dir = 'left'
    else if (e.key === 'ArrowRight') dir = 'right'
    else if (e.key === 'ArrowUp') dir = 'up'
    if (dir) {
      e.preventDefault()
      if (!e.repeat) commit(dir)
      return
    }
    if (
      e.code === 'KeyZ' ||
      e.key === 'z' ||
      e.key === 'Z' ||
      e.key === 'Backspace' ||
      e.key === 'ArrowDown'
    ) {
      e.preventDefault()
      if (!e.repeat) void undo()
      return
    }
    if (((e.key === 'Enter' || e.key === ' ') && !onControl) || e.code === 'KeyI') {
      e.preventDefault()
      if (!e.repeat) openDetail()
    }
  }

  const KEYS: [string, PlainKey][] = [
    ['←', 'verdict.unsub'],
    ['→', 'verdict.keep'],
    ['↑', 'decision.skip'],
    ['↓ / Z / Backspace', 'deck.undo'],
    ['Enter / Space / I', 'deck.showDetail'],
    ['Esc', 'deck.keyClose'],
    ['?', 'deck.keyHelp'],
  ]

  const pctDone = $derived(counts.total > 0 ? (counts.decided / counts.total) * 100 : 0)
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
</script>

<svelte:window {onkeydown} />

{#snippet cardFor(c: ChannelReport)}
  {@const info = extra?.(c.channelId)}
  <Card
    report={c}
    {now}
    assessment={deck.assess(c)}
    thumbnailUrl={info?.thumbnailUrl}
    subscriberCount={info?.subscriberCount}
    handle={info?.handle}
    uploads={info?.recentUploads}
    remoteImages={!!info}
    missing={info?.found === false}
  />
{/snippet}

<section class="deck" class:wide aria-label={t('deck.label')}>
  <!-- Above the cards (a card dragged up slides under it), except under the guide's scrim. -->
  <header class="bar material" class:raised={!coach}>
    <div class="bar-inner">
      <div class="meta">
        <p class="fraction">
          <b>{count(counts.decided)}</b> / {count(counts.total)}
        </p>
        <!-- Visual only: failures are also announced through the live region below. -->
        <span
          class="save"
          data-overflow-ok
          class:on={saveState !== 'idle'}
          class:failed={saveState === 'failed'}
          aria-hidden="true"
        >
          {#if saveLabel}
            {#if saveState === 'failed'}
              <Icon name="alert" size={14} />
            {:else}
              <Icon name="check" size={14} />
            {/if}
            <span class="save-label">{saveLabel}</span>
          {/if}
        </span>
      </div>
      <ul class="tally" aria-label={t('deck.tally')}>
        <li class="keep" aria-label={t('deck.tallyKeep', { n: counts.keep })}>
          <Icon name="check" size={16} />
          <span class="n">{count(counts.keep)}</span>
        </li>
        <li class="unsub" aria-label={t('deck.tallyUnsub', { n: counts.unsub })}>
          <Icon name="x" size={16} />
          <span class="n">{count(counts.unsub)}</span>
        </li>
        <li class="skip" aria-label={t('deck.tallySkip', { n: counts.skip })}>
          <Icon name="clock" size={16} />
          <span class="n">{count(counts.skip)}</span>
        </li>
      </ul>
      <!-- One group, so the icon buttons sit side by side instead of a bar gap apart. -->
      <div class="tools">
        {#if onhome}
          <Button
            variant="ghost"
            size="icon"
            class="text-muted-foreground"
            type="button"
            aria-label={t('nav.home')}
            onclick={() => onhome?.()}
          >
            <Icon name="home" size={22} />
          </Button>
        {/if}
        {#if onsettings}
          <Button
            variant="ghost"
            size="icon"
            class="text-muted-foreground"
            type="button"
            aria-label={t('nav.settings')}
            onclick={() => onsettings?.()}
          >
            <Icon name="settings" size={22} />
          </Button>
        {/if}
        {#if fullscreen.supported}
          <!-- While nudging, a ring pulses outward from the button. -->
          <Button
            variant="ghost"
            size="icon"
            class={cn('text-muted-foreground', fsNudge && 'fs-ring')}
            type="button"
            aria-label={fullscreen.active ? t('deck.exitFullscreen') : t('deck.fullscreen')}
            onclick={() => {
              fsNudge = false
              if (fullscreen.active) exitFullscreen()
              else enterFullscreen()
            }}
          >
            <Icon name={fullscreen.active ? 'minimize' : 'maximize'} size={22} />
          </Button>
        {/if}
      </div>
    </div>
    <div
      class="track"
      role="progressbar"
      aria-label={t('deck.progress')}
      aria-valuemin={0}
      aria-valuemax={counts.total}
      aria-valuenow={counts.decided}
      aria-valuetext={t('deck.progressText', { total: counts.total, n: counts.decided })}
    >
      <div class="fill" style:width="{pctDone}%"></div>
    </div>
    <!-- "Decide later" hint, narrow screens: the bar fills with the skip colour. -->
    {#if holdToast && !wide}
      <div
        class="later-bar later-hint"
        aria-hidden="true"
        onclick={() => (holdToast = '')}
        in:fade={LATER_IN}
        out:fade={LATER_OUT}
      >
        <Icon name={ICON_OF.skip} size={18} />
        <span>{holdToast}</span>
        <span class="cue"><Icon name="arrow-up" size={18} /></span>
      </div>
    {/if}
  </header>

  <div class="body">
    <div
      class="main"
      class:long-labels={longLabels}
      class:coach-sheet={coach && !wide && !coachBeside}
    >
      <div class="stage" bind:this={stageEl} style:z-index={coach ? 8 : undefined}>
        <!-- "Decide later" hint, wide screens: a pill just above the card. -->
        {#if holdToast && wide}
          <p
            class="later-top later-hint"
            aria-hidden="true"
            in:fade={LATER_IN}
            out:fade={LATER_OUT}
          >
            <span class="cue"><Icon name="arrow-up" size={18} /></span>
            {holdToast}
          </p>
        {/if}
        {#each stack as c, i (c.channelId)}
          {@const top = i === 0}
          <!-- Enter/Space on the focused card is handled by the window keydown listener. -->
          <div
            class="slot"
            class:top
            class:demo={top && demo && appearId !== c.channelId}
            class:appear={top && appearId === c.channelId}
            data-top={top ? '' : undefined}
            role="button"
            tabindex={top ? 0 : -1}
            aria-haspopup={top ? 'dialog' : undefined}
            aria-describedby={top ? 'deck-hint' : undefined}
            aria-hidden={top ? undefined : 'true'}
            inert={!top}
            style:z-index={10 - i}
            style:transform={top ? cardTransform(x, y) : behindTransform(i)}
            style:transition={dragging || springing ? 'none' : undefined}
            onpointerdown={top ? onpointerdown : undefined}
            onpointermove={top ? onpointermove : undefined}
            onpointerup={top ? onpointerup : undefined}
            onpointercancel={top ? onpointercancel : undefined}
            onlostpointercapture={top ? onpointercancel : undefined}
            onclick={top ? onclick : undefined}
            onanimationend={top ? () => (appearId = null) : undefined}
          >
            {@render cardFor(c)}
            {#if top}
              {#each CHOICES as ch (ch.dir)}
                <span class="wash {ch.kind}" style:opacity={stamps[ch.dir]} aria-hidden="true">
                  <Icon name={ICON_OF[ch.kind]} />
                  <span class="wash-label">{t(ch.label)}</span>
                </span>
              {/each}
            {/if}
          </div>
        {/each}
        {#each ghosts as g (g.key)}
          {@const ch = CHOICES.find((h) => h.dir === g.dir)}
          <div
            class="slot ghost"
            class:fade={g.fade}
            aria-hidden="true"
            inert
            style:transform={cardTransform(g.x, g.y)}
          >
            {@render cardFor(g.card)}
            {#if ch}
              <span
                class="wash {ch.kind}"
                style:opacity={g.fade
                  ? 1
                  : clamp01(progress(g.x, g.y, size.width, size.height)[g.dir])}
              >
                <Icon name={ICON_OF[KIND_OF[g.dir]]} />
                <span class="wash-label">{t(ch.label)}</span>
              </span>
            {/if}
          </div>
        {/each}
      </div>

      <button
        class="act unsub primary"
        type="button"
        aria-label={t('deck.ariaUnsub')}
        disabled={!deck.current}
        onclick={() => commit('left')}
      >
        <span class="disc"><Icon name="x" size={28} /></span>
        <span class="cap">{t('verdict.unsub')}</span>
      </button>
      <button
        class="act undo"
        type="button"
        aria-label={t('deck.ariaUndo')}
        disabled={!deck.canUndo}
        onclick={() => void undo()}
      >
        <span class="disc"><Icon name="undo" size={24} /></span>
        <span class="cap">{t('deck.undo')}</span>
      </button>
      <button
        class="act skip"
        type="button"
        aria-label={t('deck.ariaSkip')}
        disabled={!deck.current}
        onclick={() => commit('up')}
      >
        <span class="disc"><Icon name="clock" size={24} /></span>
        <span class="cap">{t('decision.skip')}</span>
      </button>
      <button
        class="act keep primary"
        type="button"
        aria-label={t('deck.ariaKeep')}
        disabled={!deck.current}
        onclick={() => commit('right')}
      >
        <span class="disc"><Icon name="check" size={28} /></span>
        <span class="cap">{t('verdict.keep')}</span>
      </button>
    </div>
  </div>

  <!-- A raised sheet above the deck: cards thrown to the right slide underneath it. -->
  {#if wide}
    <aside
      class="side"
      class:dimmed={coach && deck.current}
      class:faded={dragging}
      aria-label={t('deck.analysis')}
    >
      <div class="side-scroll" bind:this={sideEl}>
        {#if deck.current}
          {@const cur = deck.current}
          <h2 class="sr-only">{cur.title}</h2>
          <ChannelInsight report={cur} {now} assessment={deck.assess(cur)} compact />
        {/if}
      </div>
    </aside>
  {/if}

  <!-- Keyboard hint: mouse/keyboard devices and landscape tablets (CSS decides). -->
  <p class="keys" aria-hidden="true">
    <span><kbd>←</kbd> {t('verdict.unsub')}</span>
    <span><kbd>→</kbd> {t('verdict.keep')}</span>
    <span><kbd>↑</kbd> {t('decision.skip')}</span>
    <span><kbd>Z</kbd> {t('deck.undo')}</span>
    <span><kbd>Enter</kbd> {t('deck.detailShort')}</span>
    <span><kbd>?</kbd> {t('deck.help')}</span>
  </p>

  {#if coach && deck.current}
    <!-- Dims the rest; in portrait the card too (CSS). The card stays fully usable. -->
    <div class="coach-scrim" class:faded={dragging} aria-hidden="true"></div>
    <!-- Above the card: the instructions in free space. The card itself shows each swipe. -->
    <div class="coach-top" class:wide class:faded={dragging}>
      <div
        class="coach-panel modal-surface"
        class:beside={!wide && coachBeside}
        class:sheet={!wide && !coachBeside}
        role="note"
        aria-label={t('deck.howTo')}
      >
        <h2>{t('deck.coachTitle')}</h2>
        <ul class="legend">
          <li>
            <span class="dir unsub"><Icon name="arrow-left" size={18} class="arrow" /></span>
            <span>
              <b>{t('verdict.unsub')}</b> <span class="muted">{t('deck.swipeLeft')}</span>
            </span>
          </li>
          <li>
            <span class="dir keep"><Icon name="arrow-right" size={18} class="arrow" /></span>
            <span>
              <b>{t('verdict.keep')}</b> <span class="muted">{t('deck.swipeRight')}</span>
            </span>
          </li>
          <li>
            <span class="dir skip"><Icon name="arrow-up" size={18} class="arrow" /></span>
            <span><b>{t('decision.skip')}</b> <span class="muted">{t('deck.swipeUp')}</span></span>
          </li>
          <li>
            <span class="dir tap">
              <Icon name="tap" size={18} class="arrow" />
            </span>
            <span><b>{t('deck.showDetail')}</b> <span class="muted">{t('deck.tap')}</span></span>
          </li>
        </ul>
        <p class="coach-important">{t('deck.coachImportant')}</p>
        <p class="coach-keys">{t('deck.coachKeys')}</p>
        <Button class="coach-ok mt-5 w-full" type="button" onclick={endCoach}>
          {t('common.gotIt')}
        </Button>
      </div>
    </div>
  {/if}

  <p id="deck-hint" class="sr-only">{t('deck.srHint')}</p>
  <p class="sr-only" role="status" aria-live="polite">{announce}</p>
</section>

{#if detail}
  {@const info = extra?.(detail.channelId)}
  <CardDetail
    report={detail}
    {now}
    assessment={deck.assess(detail)}
    thumbnailUrl={info?.thumbnailUrl}
    handle={info?.handle}
    description={info?.description}
    uploads={info?.recentUploads}
    remoteImages={!!info}
    onclose={() => (detail = null)}
  />
{/if}

{#if help}
  <dialog
    class="modal modal-surface modal-dialog"
    aria-labelledby="keys-title"
    {@attach modal}
    onclose={closeHelp}
    onclick={onBackdrop(closeHelp)}
  >
    <div class="modal-inner">
      <h2 id="keys-title">{t('deck.keysTitle')}</h2>
      <dl class="keymap">
        {#each KEYS as [k, what] (k)}
          <div>
            <dt><kbd>{k}</kbd></dt>
            <dd>{t(what)}</dd>
          </div>
        {/each}
      </dl>
      <div class="modal-actions">
        <Button variant="outline" type="button" onclick={showCoach}>{t('deck.replayCoach')}</Button>
        <Button type="button" data-autofocus onclick={closeHelp}>
          {t('common.close')}
        </Button>
      </div>
    </div>
  </dialog>
{/if}

<style>
  .deck {
    --peek: 20px;
    box-sizing: border-box;
    height: 100vh;
    height: 100dvh;
    display: grid;
    /* The column is the screen's width. With an auto column, the top bar's one-line content
       (counts grow to three digits) could widen the whole deck past a phone's screen. */
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    overflow: clip;
    padding-bottom: env(safe-area-inset-bottom);
    color: var(--fg);
  }

  /* ---- top bar: quiet translucent material with a hairline progress track ---- */
  .bar {
    position: relative;
    z-index: 2;
    padding: env(safe-area-inset-top) max(1rem, env(safe-area-inset-right)) 0
      max(1rem, env(safe-area-inset-left));
  }
  .bar-inner {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    width: min(100%, 1440px);
    min-height: 56px;
    margin: 0 auto;
  }
  .meta {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
  }
  .fraction {
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    white-space: nowrap;
  }
  .fraction b {
    color: var(--fg);
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
  }
  .track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--border);
  }
  .fill {
    height: 100%;
    background: var(--primary);
    transition: width var(--dur) var(--ease-out);
  }
  /* ---- "decide later" hint ---- */
  .later-bar {
    position: absolute;
    inset: 0 0 2px;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: env(safe-area-inset-top) var(--space-4) 0;
    background: var(--skip);
    color: var(--skip-fg);
    font-size: var(--text-base);
    font-weight: 600;
    line-height: var(--leading-snug);
    text-align: center;
    text-wrap: balance;
    cursor: pointer;
  }
  .later-bar :global(svg) {
    flex: none;
  }
  /* Centred over the card's top edge, in the gap between the bar and the card. */
  .later-top {
    position: absolute;
    z-index: 11;
    left: 50%;
    bottom: calc(100% + 0.625rem);
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: max-content;
    max-width: calc(100cqw - 2rem);
    margin: 0;
    padding: var(--space-2) var(--space-4) var(--space-2) var(--space-3);
    border-radius: var(--radius-full);
    background: var(--skip);
    color: var(--skip-fg);
    font-size: var(--text-base);
    font-weight: 600;
    line-height: var(--leading-snug);
    word-break: keep-all;
    pointer-events: none;
  }
  .later-top :global(svg) {
    flex: none;
  }
  .cue {
    display: inline-flex;
    animation: cue-up 1.1s var(--ease-out) infinite;
  }
  @keyframes cue-up {
    0%,
    100% {
      transform: translateY(0.125rem);
      opacity: 0.55;
    }
    45% {
      transform: translateY(-0.25rem);
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .cue {
      animation: none;
    }
  }
  /* Short of room (a phone with three-digit counts), only the icon shows: the label wraps to a
     second line that is clipped away. The bar never grows past the screen. */
  .save {
    min-width: 14px;
    height: 1.25rem;
    overflow: clip;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-1);
    line-height: 1.25rem;
    font-size: var(--text-sm);
    color: var(--muted);
    white-space: nowrap;
    opacity: 0;
    transition: opacity 400ms ease-out;
  }
  /* As tall as the line (14px + 2 × 3px), so a wrapped label starts below the clip. */
  .save :global(svg) {
    flex: none;
    margin-block: var(--space-1);
  }
  .save-label {
    white-space: nowrap;
  }
  .save.on {
    opacity: 1;
    transition-duration: var(--dur-fast);
  }
  .save.failed {
    color: var(--unsub);
    font-weight: 600;
  }
  .tally {
    display: flex;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-md);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .tally li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .tally .keep :global(svg) {
    color: var(--keep);
  }
  .tally .unsub :global(svg) {
    color: var(--unsub);
  }
  .tally .skip :global(svg) {
    color: var(--skip);
  }
  .tools {
    display: flex;
    align-items: center;
    /* The last button's box reaches past the content edge so its icon lines up with the card. */
    margin-right: calc(var(--space-2) * -1);
  }
  .tools :global(.fs-ring) {
    animation: fs-ring 1.8s ease-out 3;
  }
  @keyframes fs-ring {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 45%, transparent);
    }
    to {
      box-shadow: 0 0 0 0.75rem transparent;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tools :global(.fs-ring) {
      animation: none;
    }
  }

  /* ---- body: main area, plus the analysis panel on wide screens ---- */
  .body {
    min-height: 0;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    padding: 0 max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
  }
  .deck.wide {
    --side-w: clamp(380px, 32vw, 440px);
    /* Past 1440px the content stays centred and the panel still reaches the screen edge. */
    --gutter: max(0px, (100% - 1440px) / 2);
    grid-template-columns: minmax(0, 1fr) calc(var(--side-w) + var(--gutter));
  }
  .wide .bar {
    grid-column: 1 / -1;
  }
  .bar.raised {
    z-index: 25;
  }
  .wide .body {
    grid-area: 2 / 1;
    padding-left: max(1rem, env(safe-area-inset-left), (100vw - 1440px) / 2);
    padding-right: var(--space-6);
  }
  .wide .keys {
    grid-area: 3 / 1;
  }
  /* Above every card, flying ones included (z-index 20). */
  .side {
    grid-area: 2 / 2 / 4 / 3;
    position: relative;
    z-index: 25;
    min-height: 0;
    margin-bottom: calc(-1 * env(safe-area-inset-bottom));
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: var(--shadow-side);
  }
  .side-scroll {
    box-sizing: border-box;
    height: 100%;
    max-width: var(--side-w);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-5) max(1.5rem, env(safe-area-inset-right))
      max(1.5rem, env(safe-area-inset-bottom)) 1.5rem;
  }
  /* The first-run guide's scrim sits below the panel, so the panel dims itself. */
  .side.dimmed::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--scrim);
    pointer-events: none;
    transition: opacity 150ms ease-out;
  }
  .side.dimmed.faded::after {
    opacity: 0.15;
  }

  /* ---- main area: stage + buttons. Portrait: card and button row centred as one group. ---- */
  .main {
    container-type: size;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(4, auto);
    /* Portrait: the card fills the height between the bar and the button row near the bottom. */
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-areas:
      'stage stage stage stage'
      'unsub undo skip keep';
    align-content: stretch;
    padding: var(--space-5) 0 var(--space-8);
    justify-content: center;
    align-items: start;
    column-gap: clamp(1.25rem, 6vw, 3rem);
    row-gap: var(--space-4);
    --card-w: min(680px, 100cqw);
  }
  .stage {
    grid-area: stage;
    position: relative;
    justify-self: center;
    width: var(--card-w);
    align-self: stretch;
    min-height: 0;
    max-height: 1200px;
    transform-origin: 50% 0;
    transition: transform 250ms var(--ease-out);
  }

  /* Landscape: unsub/undo on the left, keep/skip on the right, so thumbs reach them. */
  @media (orientation: landscape) and (min-width: 560px) {
    .main {
      grid-template-columns: 1fr auto 1fr;
      grid-template-rows: 1fr 1fr;
      grid-template-areas:
        'unsub stage keep'
        'undo  stage skip';
      align-content: stretch;
      align-items: center;
      padding: 0;
      column-gap: clamp(1.5rem, 4vw, 3rem);
      row-gap: var(--space-6);
      --card-w: min(460px, 100cqw - 2 * (5rem + clamp(1.5rem, 4vw, 3rem)));
    }
    .stage {
      grid-row: 1 / 3;
      align-self: center;
      /* Room above for the "나중에" pill (about 2.75rem), mirrored below so the card stays centred. */
      height: min(100cqh - 6rem, var(--card-w) * 1.6, 960px);
    }
    .act.unsub,
    .act.keep {
      align-self: end;
    }
    .act.undo,
    .act.skip {
      align-self: start;
    }
    .act.unsub,
    .act.undo {
      justify-self: end;
    }
    .act.keep,
    .act.skip {
      justify-self: start;
    }
  }

  .slot {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    bottom: var(--peek);
    border-radius: var(--radius-xl);
    transform-origin: 50% 100%;
    /* Cards behind settle into place; the top card is driven by springs (transition: none). */
    transition: transform var(--dur) var(--ease-out);
    will-change: transform;
  }
  .slot.top {
    touch-action: none;
    cursor: grab;
  }
  .slot.top:active {
    cursor: grabbing;
  }
  .slot:not(.top) {
    pointer-events: none;
  }
  .slot.ghost {
    z-index: 20;
    transition: none;
  }
  .slot:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
  }
  /* Reduced motion: decisions cross-fade instead of flying. */
  .slot.fade {
    animation: fade-out 160ms ease-out forwards;
  }
  .slot.appear {
    animation: fade-in 160ms ease-out;
  }
  @keyframes fade-out {
    to {
      opacity: 0;
    }
  }
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }

  /* ---- swipe wash: fills the card with the choice's colour as it leans that way ---- */
  .wash {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    border-radius: inherit;
    color: #fff;
    pointer-events: none;
    opacity: 0;
  }
  .wash.keep {
    background: var(--keep);
  }
  .wash.unsub {
    background: var(--unsub);
  }
  .wash.skip {
    background: var(--skip);
    color: var(--skip-fg);
  }
  /* The big mark under a dragged card keeps its weight in proportion to its size. */
  .wash :global(svg) {
    width: clamp(4.5rem, 22%, 7rem);
    height: auto;
    aspect-ratio: 1;
    stroke-width: 1.75;
  }
  .wash :global(path) {
    vector-effect: none;
  }
  .wash-label {
    font-size: clamp(2rem, 8vw, 3rem);
    font-weight: 700;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }

  /* ---- action buttons: one family, decision colour on the icon, instant press ---- */
  .act {
    --disc: 52px;
    --act-box: 64px;
    display: grid;
    grid-template-rows: var(--act-box) auto;
    justify-items: center;
    align-items: center;
    gap: var(--space-2);
    min-width: 4.5rem;
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: 500;
    letter-spacing: var(--tracking-wide);
    user-select: none;
    -webkit-user-select: none;
  }
  .act.primary {
    --disc: 64px;
  }
  .act.unsub {
    --tone: var(--unsub);
    --tone-fg: var(--unsub-fg);
  }
  .act.keep {
    --tone: var(--keep);
    --tone-fg: var(--keep-fg);
  }
  .disc {
    display: grid;
    place-items: center;
    width: var(--disc);
    height: var(--disc);
    border-radius: 50%;
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    /* Release eases back; the press itself is instant (below). */
    transition:
      transform 320ms var(--ease-out),
      background-color var(--dur) ease-out;
  }
  .act.unsub {
    grid-area: unsub;
  }
  .act.undo {
    grid-area: undo;
  }
  .act.skip {
    grid-area: skip;
  }
  .act.keep {
    grid-area: keep;
  }
  /* The two main actions are filled with their decision colour. */
  .act.primary .disc {
    color: var(--tone-fg);
    background: var(--tone);
    border-color: var(--tone);
  }
  .act.skip .disc {
    color: var(--skip);
  }
  .act.undo .disc {
    color: var(--fg);
  }
  .act:active:not(:disabled) .disc {
    transform: scale(0.94);
    background: var(--surface-2);
    transition: none;
  }
  @media (hover: hover) {
    .act:hover:not(:disabled) .disc {
      background: var(--surface-2);
    }
  }
  @media (hover: hover) {
    .act.primary:hover:not(:disabled) .disc {
      background: color-mix(in srgb, var(--tone) 88%, var(--bg));
    }
  }
  .act.primary:active:not(:disabled) .disc {
    background: color-mix(in srgb, var(--tone) 82%, var(--bg));
  }
  .act:disabled {
    cursor: default;
  }
  .act:disabled .disc {
    opacity: 0.4;
    box-shadow: none;
  }
  .act:disabled .cap {
    opacity: 0.5;
  }
  .act:focus-visible {
    outline: none;
  }
  .act:focus-visible .disc {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Short viewports (phone landscape): tighter chrome. */
  @media (max-height: 480px) {
    .deck {
      --peek: 12px;
    }
    .bar-inner {
      min-height: 48px;
    }
    .cap {
      display: none;
    }
    .act,
    .act.primary {
      --disc: 52px;
      --act-box: 52px;
    }
  }

  /* Phone portrait: the buttons are a low row of rounded rectangles (48px, the touch minimum)
     instead of tall discs with captions, so the card gets the room. The two decisions carry
     their label and are wider; undo and later show only their icon (aria-label has the name). */
  @media (orientation: portrait) and (max-width: 599px) {
    .main {
      grid-template-columns: 1.7fr 1fr 1fr 1.7fr;
      justify-content: stretch;
      padding: var(--space-4) 0 var(--space-3);
      column-gap: var(--space-2);
      row-gap: var(--space-3);
    }
    .act,
    .act.primary {
      --disc: 20px;
      --act-box: 48px;
      grid-template-rows: none;
      grid-auto-flow: column;
      justify-content: center;
      gap: var(--space-2);
      min-width: 0;
      height: 48px;
      border-radius: var(--radius-lg);
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: var(--shadow);
      color: var(--fg);
      font-size: var(--text-base);
      font-weight: 600;
    }
    .act.primary {
      color: var(--tone-fg);
      background: var(--tone);
      border-color: var(--tone);
    }
    .act.undo,
    .act.skip {
      color: var(--fg);
    }
    .act.skip .disc {
      color: var(--skip);
    }
    .act.undo .cap,
    .act.skip .cap {
      display: none;
    }
    .long-labels .act.primary .disc {
      display: none;
    }
    /* The disc is only an icon holder here; the whole button is the face. */
    .act .disc,
    .act.primary .disc,
    .act:active:not(:disabled) .disc,
    .act.primary:active:not(:disabled) .disc {
      width: auto;
      height: auto;
      border: 0;
      border-radius: 0;
      background: none;
      box-shadow: none;
      color: inherit;
      transform: none;
    }
    .act.skip .disc {
      color: var(--skip);
    }
    .act .disc :global(svg) {
      width: 20px;
      height: 20px;
    }
    .act:active:not(:disabled) {
      background: var(--surface-2);
    }
    .act.primary:active:not(:disabled) {
      background: color-mix(in srgb, var(--tone) 82%, var(--bg));
    }
    .act:disabled {
      opacity: 0.4;
      box-shadow: none;
    }
    .act:disabled .disc,
    .act:disabled .cap {
      opacity: 1;
    }
    .act:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .act:focus-visible .disc {
      outline: none;
    }
  }

  /* ---- first-run swipe guide (outside the card; the card stays on top, fully usable) ---- */
  .coach-scrim {
    position: fixed;
    inset: 0;
    /* Above the bar, buttons and side panel; below the cards (z-index 8–10) and the modals. */
    z-index: 5;
    pointer-events: none;
    background: var(--scrim);
    animation: fade-in var(--dur) ease-out;
    transition: opacity 150ms ease-out;
  }
  .coach-top {
    position: fixed;
    inset: 0;
    /* Above the cards (z-index 8–10), below the modals (top layer). */
    z-index: 30;
    pointer-events: none;
    transition: opacity 150ms ease-out;
  }
  .coach-scrim.faded,
  .coach-top.faded {
    opacity: 0.15;
  }

  /*
   * Portrait: the panel lies over the card, both --surface, so the shade covers the card too.
   * In dark mode the shade barely separates them, so the panel is also a step up.
   */
  @media (orientation: portrait) {
    .coach-scrim {
      z-index: 22;
    }
    .coach-panel {
      background: light-dark(var(--surface), var(--surface-2));
      border-color: light-dark(var(--border), var(--border-strong));
    }
    .dir.tap {
      background: var(--border);
    }
  }

  /*
   * The resting top card acts out the three swipes: a lean left (구독 취소), right (유지), then
   * up (나중에), each with its colour wash. Independent translate/rotate compose with the inline
   * transform, which is the identity while the card rests. Any touch ends it (the class drops).
   */
  .slot.demo {
    animation: demo-move 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .wash.unsub {
    animation: demo-wash-unsub 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .wash.keep {
    animation: demo-wash-keep 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .wash.skip {
    animation: demo-wash-skip 7.2s 0.8s var(--ease-out) infinite both;
  }
  /* With the bottom sheet over the card's lower part, the demo's mark sits in the part in view. */
  .coach-sheet .slot.demo .wash {
    justify-content: flex-start;
    padding-top: 5rem;
  }
  @keyframes demo-move {
    0%,
    6%,
    32%,
    40%,
    66%,
    74%,
    100% {
      translate: 0 0;
      rotate: 0deg;
    }
    16%,
    22% {
      translate: -9% 0;
      rotate: -4deg;
    }
    50%,
    56% {
      translate: 9% 0;
      rotate: 4deg;
    }
    84%,
    90% {
      translate: 0 -5%;
      rotate: 0deg;
    }
  }
  @keyframes demo-wash-unsub {
    0%,
    6%,
    32%,
    100% {
      opacity: 0;
    }
    16%,
    22% {
      opacity: 0.92;
    }
  }
  @keyframes demo-wash-keep {
    0%,
    40%,
    66%,
    100% {
      opacity: 0;
    }
    50%,
    56% {
      opacity: 0.92;
    }
  }
  @keyframes demo-wash-skip {
    0%,
    74%,
    100% {
      opacity: 0;
    }
    84%,
    90% {
      opacity: 0.92;
    }
  }

  /* The instructions: a surface in free space (above the card when there is room). */
  .coach-panel {
    position: absolute;
    top: 4.5rem;
    left: 50%;
    translate: -50% 0;
    box-sizing: border-box;
    width: min(24rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 5.5rem);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-5);
    pointer-events: auto;
  }
  .coach-panel h2 {
    margin: 0 0 var(--space-4);
  }
  .legend {
    margin: 0 0 var(--space-4);
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-3);
    font-size: var(--text-base);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .legend b {
    font-weight: 600;
  }
  .dir {
    flex: none;
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .dir.unsub {
    color: var(--unsub);
    background: color-mix(in srgb, var(--unsub) 12%, var(--surface));
  }
  .dir.keep {
    color: var(--keep);
    background: color-mix(in srgb, var(--keep) 12%, var(--surface));
  }
  .dir.skip {
    color: var(--skip);
    background: color-mix(in srgb, var(--skip) 14%, var(--surface));
  }
  .dir.tap {
    color: var(--muted);
  }
  .coach-important {
    font-size: var(--text-md);
    line-height: var(--leading-normal);
  }
  .coach-keys {
    display: none;
    margin-top: var(--space-2);
    font-size: var(--text-sm);
    color: var(--muted);
  }
  /* Wide: over the side panel column. Narrow landscape with room: left of the card. */
  .coach-top.wide .coach-panel {
    top: 4.5rem;
    left: auto;
    right: 1.5rem;
    translate: none;
  }
  /*
   * Narrow screens without room beside the card: a bottom sheet over the card's lower part
   * (the card keeps its size; its header and numbers stay visible above the sheet).
   */
  .coach-panel.sheet {
    top: auto;
    bottom: max(1rem, env(safe-area-inset-bottom));
    width: min(28rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 4rem);
    animation: sheet-in 420ms var(--ease-out);
  }
  @media (max-width: 599px) {
    .coach-panel.sheet {
      bottom: 0;
      width: 100%;
      padding: var(--space-6) var(--space-5) max(1.25rem, env(safe-area-inset-bottom));
      border-width: 1px 0 0;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    }
  }
  @keyframes sheet-in {
    from {
      transform: translateY(100%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .coach-panel.sheet {
      animation: fade-in var(--dur) ease-out;
    }
  }
  .coach-panel.beside {
    top: 4.5rem;
    left: 1rem;
    translate: none;
    width: min(22rem, 40vw);
  }
  @media (hover: hover) and (pointer: fine),
    (orientation: landscape) and (min-width: 900px) and (min-height: 560px) {
    .coach-keys {
      display: block;
    }
  }

  /* ---- keyboard hint: mouse + keyboard devices, and landscape tablets (keyboard covers) ---- */
  .keys {
    display: none;
  }
  @media (hover: hover) and (pointer: fine),
    (orientation: landscape) and (min-width: 900px) and (min-height: 560px) {
    .keys {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-1) var(--space-5);
      padding: var(--space-1) var(--space-4) var(--space-3);
      font-size: var(--text-xs);
      color: var(--muted);
    }
    .keys kbd {
      background: none;
      padding: 0;
      min-width: 0;
      margin-right: var(--space-half);
      color: var(--fg);
      opacity: 0.7;
    }
  }
  kbd {
    display: inline-block;
    min-width: 1.5em;
    padding: var(--space-half) var(--space-2);
    border-radius: var(--radius-xs);
    background: var(--surface-2);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
    text-align: center;
    color: var(--fg);
  }

  /* ---- modal: shortcut help ---- */
  .modal h2 {
    margin: 0 0 var(--space-4);
  }
  .keymap {
    display: grid;
    margin: 0;
  }
  .keymap div {
    display: grid;
    grid-template-columns: 10rem 1fr;
    align-items: center;
    gap: var(--space-3);
    min-height: 2.5rem;
  }
  .keymap div + div {
    border-top: 1px solid var(--border);
  }
  .keymap dd {
    margin: 0;
    font-size: var(--text-base);
  }

  @media (prefers-reduced-motion: reduce) {
    .slot,
    .fill,
    .save,
    .stage,
    .disc {
      transition: none !important;
    }
    .act:active:not(:disabled) .disc {
      transform: none;
    }
    .hint :global(.arrow) {
      animation: none !important;
    }
  }
</style>
