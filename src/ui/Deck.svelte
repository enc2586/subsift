<script lang="ts">
  import Icon from './Icon.svelte'
  import { Button } from '$ui/primitives/button'
  import { cn } from '$lib/utils'
  import { onMount, tick, untrack } from 'svelte'
  import { fade } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import Cherry from './Cherry.svelte'
  import Roll from './Roll.svelte'
  import { getSettings, putSettings } from '../lib/db'
  import { CLASSIC } from '../lib/design'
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
  import { ease, kick, play, reduced as motionReduced, springFor } from '../lib/motion'
  import { pressFlash } from '../lib/press'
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
  import Card from './Card.svelte'
  import CardDetail from './CardDetail.svelte'
  import ChannelInsight from './ChannelInsight.svelte'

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
   * Classic: decision names that need the whole button on a phone ("Unsubscribe"): the low button
   * row drops their icons rather than clip the label. Korean ("구독 취소", "유지") keeps them.
   */
  const longLabels = $derived(CLASSIC && t('verdict.unsub').length + t('verdict.keep').length > 10)

  /** The decision button a dragged card has reached the line of (it sinks 2px, `.is-armed`). */
  let armedUi = $state<SwipeDir | null>(null)
  /** Extra stamp scale per direction while it pops (0 = at rest). */
  let stampPop = $state<Record<SwipeDir, number>>({ left: 0, right: 0, up: 0 })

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
    /** Extra stamp scale while the stamp pops (a decision made without a drag). */
    pop: number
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
  /**
   * Stamps fill in with the lean: faint at first, full a little before the commit line. Classic:
   * the colour wash follows the lean as it is.
   */
  const stamps = $derived.by(() => {
    const o = stampOpacity(x, y, size.width, size.height)
    if (CLASSIC) return o
    const f = (n: number) => Math.min(1, Math.max(0, n * 1.15 - 0.15))
    return { left: f(o.left), right: f(o.right), up: f(o.up) }
  })
  /** A stamp pops to 1.15× and back on the `pop` spring. */
  function popStamp(dir: SwipeDir, ghostKey?: number) {
    void kick('pop', 0.15, (v) => {
      if (ghostKey === undefined) stampPop[dir] = v
      else {
        const g = ghosts.find((h) => h.key === ghostKey)
        if (g) g.pop = v
      }
    })
  }
  const STAMP_BASE: Record<SwipeDir, string> = {
    right: 'rotate(-12deg)',
    left: 'rotate(12deg)',
    up: 'translateX(-50%)',
  }
  const stampTransform = (dir: SwipeDir, pop: number) =>
    `${STAMP_BASE[dir]} scale(${(1 + pop).toFixed(4)})`
  /** How far the top card leans toward a decision (0..1): the cards behind rise to meet it. */
  const lean = $derived.by(() => {
    const p = progress(x, y, size.width, size.height)
    return Math.min(1, Math.max(p.left, p.right, p.up))
  })

  /** Disc buttons by decision, so a shortcut can press them (`pressFlash`). */
  const discs: Record<string, HTMLElement | undefined> = {}

  // ---- 이정표: 체리 comes up from the bottom edge at the halfway mark and at the last card ----

  const MS_DOWN = 96
  let msOn = $state(false)
  let msText = $state('')
  let msBox: HTMLElement | undefined = $state()
  let msBubble: HTMLElement | undefined = $state()
  let msToken = 0
  let msLastDecided = untrack(() => deck.counts.decided)
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  async function milestone(text: string) {
    const token = ++msToken
    const box = msBox
    const bubble = msBubble
    if (!box || !bubble) return
    msText = text
    announce = text
    msOn = true
    await tick()
    for (const el of [box, bubble]) el.getAnimations().forEach((a) => a.cancel())
    play(
      box,
      [
        { transform: `translateY(${MS_DOWN}px)`, opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      'hop',
      { fill: 'forwards' },
    )
    bubble.style.opacity = '0'
    await wait(160)
    if (token !== msToken) return
    play(
      bubble,
      [
        { opacity: 0, transform: 'scale(0.9)' },
        { opacity: 1, transform: 'none' },
      ],
      'pop',
      { fill: 'forwards' },
    )
    await wait(1600)
    if (token !== msToken) return
    play(
      bubble,
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'scale(0.96)' },
      ],
      'sheet',
      { fill: 'forwards' },
    )
    const down = play(
      box,
      [
        { transform: 'translateY(0)', opacity: 1 },
        { transform: `translateY(${MS_DOWN}px)`, opacity: 0 },
      ],
      'sheet',
      { fill: 'forwards' },
    )
    await down.finished.catch(() => undefined)
    if (token === msToken) msOn = false
  }

  // Forward progress only: undo, or opening a half-done deck, shows nothing.
  $effect(() => {
    if (CLASSIC) return
    const { decided, total } = counts
    const prev = msLastDecided
    msLastDecided = decided
    if (decided <= prev || total < 2) return
    if (total >= 4 && decided === Math.floor(total / 2))
      untrack(() => void milestone(t('deck.milestoneHalf')))
    else if (decided === total - 1) untrack(() => void milestone(t('deck.milestoneLast')))
  })

  // The progress bar's end: a highlight passes over it once when it grew (400ms, linear).
  let shineEl: HTMLElement | undefined = $state()
  let shineLast = untrack(() => deck.counts.decided)
  $effect(() => {
    if (CLASSIC) return
    const decided = counts.decided
    const grew = decided > shineLast
    shineLast = decided
    if (grew && shineEl && !motionReduced()) {
      shineEl.animate(
        [
          { opacity: 0, transform: 'translateX(-56px)' },
          { opacity: 1, transform: 'translateX(-24px)', offset: 0.45 },
          { opacity: 0, transform: 'translateX(12px)' },
        ],
        { duration: 400, easing: 'linear', delay: 120 },
      )
    }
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

  /** The three stamps a card carries while it leans toward a choice. */
  const CHOICES: { dir: SwipeDir; kind: SwipeDecision; label: PlainKey }[] = [
    { dir: 'right', kind: 'keep', label: 'verdict.keep' },
    { dir: 'left', kind: 'unsub', label: 'verdict.unsub' },
    { dir: 'up', kind: 'skip', label: 'decision.skip' },
  ]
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

  /**
   * A button or key throw has no finger to carry, so it must not start at full speed (a jump in
   * velocity reads as a jerk). It gets a gentle nudge, and the `fly` spring (critically damped)
   * eases it up to speed.
   */
  const NUDGE = 250
  /**
   * Classic: release speed (px/s) above which the motion counts as momentum-driven (a flick), and
   * the softer spring that eases a button or key throw up to speed.
   */
  const FLICK = 300
  const THROWN: SpringParams = { dampingRatio: 1, response: 0.62 }

  let sx: SpringState = { position: 0, velocity: 0, target: 0 }
  let sy: SpringState = { position: 0, velocity: 0, target: 0 }
  let topParams: SpringParams = CLASSIC ? MOVE : springFor('back')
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
    topParams = CLASSIC ? (Math.hypot(vx, vy) > FLICK ? MOMENTUM : MOVE) : springFor('back')
    sx = { position: x, velocity: vx, target: 0 }
    sy = { position: y, velocity: vy, target: 0 }
    springing = true
    run()
  }

  // ---- transforms ---------------------------------------------------------------------------

  const riseT = $derived.by(() => {
    void reducedMotion
    return ease('rise')
  })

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
  function commit(
    dir: SwipeDir,
    v: { vx: number; vy: number } | null = null,
    via: 'button' | null = null,
  ) {
    if (detail || undoing || help) return
    endCoach()
    fsNudge = false
    const card = deck.current
    if (!card) return
    // A drag already ticked when it crossed the line; a button, key or flick has not ticked yet.
    if (haptics && armed !== dir) buzz()
    const wasArmed = armed === dir
    armed = null
    armedUi = null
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
    ghosts.push({ key, card, dir, x, y, fade, pop: 0 })
    // The stamp lands with a pop unless the drag already popped it; the button sinks unless it
    // was the thing pressed.
    if (!CLASSIC && !wasArmed && !fade) popStamp(dir, key)
    if (!CLASSIC && via !== 'button') pressFlash(discs[dir])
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
        p: CLASSIC
          ? v
            ? Math.hypot(v.vx, v.vy) > FLICK
              ? MOMENTUM
              : MOVE
            : THROWN
          : springFor('fly'),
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
      topParams = CLASSIC ? MOVE : springFor('back')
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
      armedUi = now
      if (now && !CLASSIC) popStamp(now)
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
    armedUi = null
  }

  function onpointercancel(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (!p.dragging) return
    dragging = false
    armed = null
    armedUi = null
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
      if (!e.repeat) {
        pressFlash(discs.undo)
        void undo()
      }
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

  const fillT = $derived.by(() => {
    void reducedMotion
    return ease('fill')
  })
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

{#snippet navButton(icon: 'home' | 'settings', label: string, onclick: () => void)}
  <Button
    variant={CLASSIC ? 'ghost' : 'outline'}
    size="icon"
    class={CLASSIC ? 'text-muted-foreground' : undefined}
    type="button"
    aria-label={label}
    {onclick}
  >
    <Icon name={icon} size={22} />
  </Button>
{/snippet}

{#snippet home()}
  {#if onhome}{@render navButton('home', t('nav.home'), () => onhome?.())}{/if}
{/snippet}

{#snippet settings()}
  {#if onsettings}{@render navButton('settings', t('nav.settings'), () => onsettings?.())}{/if}
{/snippet}

{#snippet track()}
  <div
    class="track"
    role="progressbar"
    aria-label={t('deck.progress')}
    aria-valuemin={0}
    aria-valuemax={counts.total}
    aria-valuenow={counts.decided}
    aria-valuetext={t('deck.progressText', { total: counts.total, n: counts.decided })}
  >
    {#if CLASSIC}
      <div class="fill" style:width="{pctDone}%"></div>
    {:else}
      <div
        class="fill"
        style:transform="translateX({pctDone - 100}%)"
        style:transition-duration="{fillT.duration}ms"
        style:transition-timing-function={fillT.easing}
      >
        <span class="gloss"></span>
        <span class="shine" bind:this={shineEl}></span>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet save()}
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
{/snippet}

{#snippet tallyN(n: number)}
  {#if CLASSIC}
    <span class="n">{count(n)}</span>
  {:else}
    <Roll value={n} spring="pop" format={count} />
  {/if}
{/snippet}

{#snippet tally()}
  <ul class="tally" aria-label={t('deck.tally')}>
    <li class="keep" aria-label={t('deck.tallyKeep', { n: counts.keep })}>
      <Icon name="check" size={CLASSIC ? 16 : 18} />
      {@render tallyN(counts.keep)}
    </li>
    <li class="unsub" aria-label={t('deck.tallyUnsub', { n: counts.unsub })}>
      <Icon name="x" size={CLASSIC ? 16 : 18} />
      {@render tallyN(counts.unsub)}
    </li>
    <li class="skip" aria-label={t('deck.tallySkip', { n: counts.skip })}>
      <Icon name="clock" size={CLASSIC ? 16 : 18} />
      {@render tallyN(counts.skip)}
    </li>
  </ul>
{/snippet}

{#snippet fullscreenButton()}
  {#if fullscreen.supported}
    <!-- While nudging, a ring pulses outward from the button. -->
    <Button
      variant="ghost"
      size="icon"
      class={cn('text-ink-2', fsNudge && 'fs-ring')}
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
{/snippet}

<section class="deck" class:wide class:ms-on={msOn} aria-label={t('deck.label')}>
  <!-- Above the cards (a card dragged up slides under it), except under the guide's scrim. -->
  <header class={CLASSIC ? 'bar material' : 'bar'} class:raised={!coach}>
    {#if CLASSIC}
      <!-- Classic: the count and save state, the tally, then the tools; a hairline track below. -->
      <div class="bar-inner">
        <div class="meta">
          <p class="fraction">
            <b>{count(counts.decided)}</b> / {count(counts.total)}
          </p>
          {@render save()}
        </div>
        {@render tally()}
        <!-- One group, so the icon buttons sit side by side instead of a bar gap apart. -->
        <div class="tools">
          {@render home()}
          {@render settings()}
          {@render fullscreenButton()}
        </div>
      </div>
      {@render track()}
    {:else}
      <div class="bar-inner">
        {@render home()}
        {@render track()}
        <p class="fraction" aria-hidden="true">
          <Roll value={counts.decided} format={count} /> / {count(counts.total)}
        </p>
        {@render settings()}
      </div>
      <div class="bar-sub">
        {@render save()}
        {@render tally()}
        <div class="tools">
          {@render fullscreenButton()}
        </div>
      </div>
    {/if}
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
            style:transition={dragging || springing || (!CLASSIC && reducedMotion)
              ? 'none'
              : CLASSIC
                ? undefined
                : `transform ${riseT.duration}ms ${riseT.easing}`}
            onpointerdown={top ? onpointerdown : undefined}
            onpointermove={top ? onpointermove : undefined}
            onpointerup={top ? onpointerup : undefined}
            onpointercancel={top ? onpointercancel : undefined}
            onlostpointercapture={top ? onpointercancel : undefined}
            onclick={top ? onclick : undefined}
            onanimationend={top ? () => (appearId = null) : undefined}
          >
            {#if CLASSIC}
              <!-- Classic: the colour wash fills the card while it leans toward a choice. -->
              {@render cardFor(c)}
              {#if top}
                {#each CHOICES as ch (ch.dir)}
                  <span class="wash {ch.kind}" style:opacity={stamps[ch.dir]} aria-hidden="true">
                    <Icon name={ICON_OF[ch.kind]} />
                    <span class="wash-label">{t(ch.label)}</span>
                  </span>
                {/each}
              {/if}
            {:else}
              <div class="lift" class:held={top && dragging}>
                {@render cardFor(c)}
                {#if top}
                  {#each CHOICES as ch (ch.dir)}
                    <span
                      class="stamp {ch.kind}"
                      style:opacity={stamps[ch.dir]}
                      style:transform={stampTransform(ch.dir, stampPop[ch.dir])}
                      aria-hidden="true"
                    >
                      {t(ch.label)}
                    </span>
                  {/each}
                {/if}
              </div>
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
            {#if CLASSIC}
              {@render cardFor(g.card)}
              {#if ch}
                <span
                  class="wash {ch.kind}"
                  style:opacity={g.fade
                    ? 1
                    : clamp01(progress(g.x, g.y, size.width, size.height)[g.dir])}
                >
                  <Icon name={ICON_OF[DECISION_OF[g.dir]]} />
                  <span class="wash-label">{t(ch.label)}</span>
                </span>
              {/if}
            {:else}
              <div class="lift">
                {@render cardFor(g.card)}
                {#if ch}
                  <span
                    class="stamp {ch.kind}"
                    style:opacity="1"
                    style:transform={stampTransform(ch.dir, g.pop)}
                  >
                    {t(ch.label)}
                  </span>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>

      {#if CLASSIC}
        <!-- Classic: each button is the whole column (disc and caption). -->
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
      {:else}
        <div class="act unsub primary">
          <button
            class="disc"
            type="button"
            data-press
            bind:this={discs.left}
            class:is-armed={armedUi === 'left'}
            aria-label={t('deck.ariaUnsub')}
            disabled={!deck.current}
            onclick={() => commit('left', null, 'button')}
          >
            <Icon name="x" size={32} />
          </button>
          <span class="cap" aria-hidden="true">{t('verdict.unsub')}</span>
        </div>
        <div class="act undo">
          <button
            class="disc"
            type="button"
            data-press
            bind:this={discs.undo}
            aria-label={t('deck.ariaUndo')}
            disabled={!deck.canUndo}
            onclick={() => void undo()}
          >
            <Icon name="undo" size={24} />
          </button>
          <span class="cap" aria-hidden="true">{t('deck.undo')}</span>
        </div>
        <div class="act skip">
          <button
            class="disc"
            type="button"
            data-press
            bind:this={discs.up}
            class:is-armed={armedUi === 'up'}
            aria-label={t('deck.ariaSkip')}
            disabled={!deck.current}
            onclick={() => commit('up', null, 'button')}
          >
            <Icon name="clock" size={24} />
          </button>
          <span class="cap" aria-hidden="true">{t('decision.skip')}</span>
        </div>
        <div class="act keep primary">
          <button
            class="disc"
            type="button"
            data-press
            bind:this={discs.right}
            class:is-armed={armedUi === 'right'}
            aria-label={t('deck.ariaKeep')}
            disabled={!deck.current}
            onclick={() => commit('right', null, 'button')}
          >
            <Icon name="check" size={32} />
          </button>
          <span class="cap" aria-hidden="true">{t('verdict.keep')}</span>
        </div>
      {/if}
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

  <!-- 이정표: 체리 rises from the bottom edge, says one line, and goes back down. -->
  {#if !CLASSIC}
    <div class="milestone" class:on={msOn} aria-hidden="true">
      <div class="ms-cherry" bind:this={msBox}>
        <Cherry size={72} face="happy" />
      </div>
      <p class="ms-bubble" bind:this={msBubble}>{msText}</p>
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
    position: relative;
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

  /* ---- HUD: home, a fat progress bar, the count, settings; the tally under it ---- */
  .bar {
    position: relative;
    z-index: 2;
    background: var(--bg);
    padding: max(var(--space-3), env(safe-area-inset-top)) max(1.25rem, env(safe-area-inset-right))
      var(--space-1) max(1.25rem, env(safe-area-inset-left));
  }
  .bar-inner {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: min(100%, 1440px);
    margin: 0 auto;
    /* The buttons' lips hang 3px below their faces. */
    padding-bottom: var(--space-1);
  }
  .track {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 1rem;
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  :global(:root[data-theme='dark']) .track {
    background: var(--line);
  }
  /* The fill is as wide as the track and slides in from the left on the `fill` spring (the
     duration and easing are set inline). */
  .fill {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-full);
    background: var(--blue);
    transition-property: transform;
    will-change: transform;
  }
  .gloss {
    position: absolute;
    top: 3px;
    left: 8px;
    right: 8px;
    height: 4px;
    border-radius: var(--radius-full);
    background: rgb(255 255 255 / 0.32);
  }
  /* One highlight passes the filled end each time the bar grows. */
  .shine {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 28px;
    border-radius: var(--radius-full);
    background: rgb(255 255 255 / 0.45);
    opacity: 0;
  }
  .fraction {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    line-height: var(--leading-snug);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .bar-sub {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    width: min(100%, 1440px);
    margin: 0 auto;
  }
  /* Short of room (a phone with three-digit counts), only the icon shows: the label wraps to a
     second line that is clipped away. The bar never grows past the screen. */
  .save {
    justify-self: start;
    min-width: 14px;
    height: 1.25rem;
    overflow: clip;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-1);
    line-height: 1.25rem;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--ink-3);
    white-space: nowrap;
    opacity: 0;
    transition: opacity 400ms var(--ease-out);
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
    color: var(--red-ink);
  }
  .tally {
    display: flex;
    gap: var(--space-5);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-base);
    font-weight: 800;
    line-height: var(--leading-compact);
    font-variant-numeric: tabular-nums;
  }
  .tally li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .tally .keep :global(svg) {
    color: var(--green);
  }
  .tally .unsub :global(svg) {
    color: var(--red);
  }
  .tally .skip :global(svg) {
    color: light-dark(var(--yellow-lip), var(--yellow));
  }
  .tools {
    justify-self: end;
    display: flex;
    align-items: center;
    /* The button's box is 48px; the row stays as tall as the tally. */
    margin-block: calc(var(--space-3) * -1);
  }
  .tools :global(.fs-ring) {
    animation: fs-ring 1.8s var(--ease-out) 3;
  }
  @keyframes fs-ring {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--blue) 45%, transparent);
    }
    to {
      box-shadow: 0 0 0 0.75rem transparent;
    }
  }

  /* ---- "decide later" hint ---- */
  .later-bar {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: env(safe-area-inset-top) var(--space-4) 0;
    background: var(--yellow);
    color: var(--skip-fg);
    font-size: var(--text-base);
    font-weight: 800;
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
    background: var(--yellow);
    color: var(--skip-fg);
    font-size: var(--text-base);
    font-weight: 800;
    line-height: var(--leading-snug);
    word-break: keep-all;
    pointer-events: none;
  }
  .later-top :global(svg) {
    flex: none;
  }
  /* The arrow nudges up three times, then rests. */
  .cue {
    display: inline-flex;
    animation: cue-up 1.1s var(--ease-out) 3;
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
    .cue,
    .tools :global(.fs-ring) {
      animation: none;
    }
  }

  /* ---- body: main area, plus the analysis panel on wide screens ---- */
  .body {
    min-height: 0;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    padding: 0 max(1.25rem, env(safe-area-inset-right)) 0 max(1.25rem, env(safe-area-inset-left));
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
    padding-left: max(1.25rem, env(safe-area-inset-left), (100vw - 1440px) / 2);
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
    border-left: 2px solid var(--line);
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
    transition: opacity 150ms var(--ease-out);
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
    padding: var(--space-3) 0 var(--space-4);
    justify-content: space-between;
    align-items: start;
    column-gap: var(--space-4);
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
  }
  /* The row of buttons keeps to the card's width (a 560px column on a tablet). */
  @media (min-width: 600px) and (orientation: portrait) {
    .main {
      grid-template-columns: repeat(4, 1fr);
      justify-content: center;
      width: min(100%, 560px);
      margin: 0 auto;
    }
    .stage {
      grid-column: 1 / -1;
      width: 100%;
    }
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
      justify-content: stretch;
      padding: 0;
      column-gap: clamp(1.5rem, 4vw, 3rem);
      row-gap: var(--space-6);
      --card-w: min(460px, 100cqw - 2 * (5rem + clamp(1.5rem, 4vw, 3rem)));
    }
    .stage {
      grid-row: 1 / 3;
      align-self: center;
      /* Room above for the "나중에" pill, mirrored below so the card stays centred. */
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
    border-radius: var(--radius-2xl);
    transform-origin: 50% 100%;
    /* Cards behind rise into place on the `rise` spring (set inline); the top card is driven by
       springs while it moves (transition: none). */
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
    outline: 3px solid var(--blue);
    outline-offset: 4px;
  }
  /* Picked up: 1.02× (the pressed spring brings it back down). */
  .lift {
    position: relative;
    height: 100%;
    border-radius: inherit;
    transition:
      transform var(--press-dur) var(--press-ease),
      opacity var(--dur) var(--ease-out);
  }
  .lift.held {
    transform: scale(1.02);
    transition: transform 120ms var(--ease-out);
  }
  /* Reduced motion: decisions cross-fade instead of flying. */
  .slot.fade {
    animation: fade-out 150ms var(--ease-out) forwards;
  }
  .slot.appear {
    animation: fade-in 150ms var(--ease-out);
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

  /* ---- stamps: fill in with the lean, pop at the decision line ---- */
  .stamp {
    position: absolute;
    z-index: 5;
    padding: var(--space-half) var(--space-3) 0;
    border: 4px solid currentColor;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, var(--raised) 90%, transparent);
    font-family: var(--font-display);
    font-size: var(--text-34);
    line-height: var(--leading-snug);
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    will-change: transform, opacity;
  }
  .stamp.keep {
    top: var(--space-5);
    left: var(--space-5);
    color: var(--green-ink);
  }
  .stamp.unsub {
    top: var(--space-5);
    right: var(--space-5);
    color: var(--red-ink);
  }
  .stamp.skip {
    bottom: var(--space-6);
    left: 50%;
    color: var(--yellow-ink);
    border-color: var(--yellow);
  }

  /* ---- action buttons: round, with a lip; the two decisions are big ---- */
  .act {
    --disc: 56px;
    --lip-h: 4px;
    display: grid;
    grid-template-rows: 77px auto;
    justify-items: center;
    align-items: center;
    row-gap: var(--space-1);
    min-width: 4.5rem;
    user-select: none;
    -webkit-user-select: none;
  }
  .act.primary {
    --disc: 72px;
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
  .disc {
    display: grid;
    place-items: center;
    width: var(--disc);
    height: var(--disc);
    border-radius: 50%;
    border: 2px solid var(--line);
    background: var(--raised);
    color: var(--ink);
    touch-action: manipulation;
  }
  .act.primary .disc {
    --lip-h: 5px;
    border-color: transparent;
    color: var(--on-color);
  }
  .act.primary .disc :global(svg) {
    stroke-width: 3;
  }
  .act.unsub .disc {
    --lip-c: var(--red-lip);
    background: var(--red);
  }
  .act.keep .disc {
    --lip-c: var(--green-lip);
    background: var(--green);
  }
  .act.skip .disc {
    color: light-dark(var(--yellow-lip), var(--yellow));
  }
  .disc:disabled {
    opacity: 0.4;
    box-shadow: none;
    cursor: default;
  }
  .cap {
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-compact);
    color: var(--ink-2);
    white-space: nowrap;
    transition: opacity 150ms var(--ease-out);
  }
  .act:has(.disc:disabled) .cap {
    opacity: 0.5;
  }
  .disc:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: 3px;
  }

  /* Short viewports (phone landscape): tighter chrome. */
  @media (max-height: 480px) {
    .deck {
      --peek: 12px;
    }
    .cap {
      display: none;
    }
    .act,
    .act.primary {
      --disc: 56px;
      grid-template-rows: 61px;
    }
  }

  /* ---- 이정표: 체리 comes up from the bottom edge ---- */
  .milestone {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 40;
    display: none;
    align-items: flex-end;
    justify-content: center;
    gap: var(--space-3);
    height: 6rem;
    overflow: hidden;
    pointer-events: none;
  }
  .milestone.on {
    display: flex;
  }
  .ms-cherry {
    flex: none;
    width: 72px;
    height: 72px;
    margin-bottom: calc(var(--space-6) * -1);
    will-change: transform;
  }
  .ms-bubble {
    position: relative;
    margin: 0 0 var(--space-2);
    padding: var(--space-1) var(--space-4);
    border: 2px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--float);
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
    white-space: nowrap;
    opacity: 0;
    transform-origin: 0 100%;
  }
  .ms-bubble::after {
    content: '';
    position: absolute;
    left: -7px;
    bottom: 10px;
    width: 10px;
    height: 10px;
    border-left: 2px solid var(--line);
    border-bottom: 2px solid var(--line);
    border-radius: 0 0 0 var(--radius-2xs);
    background: var(--float);
    transform: rotate(45deg);
  }
  /* The labels and the keyboard hint step aside so nothing overlaps. */
  .deck.ms-on .cap,
  .deck.ms-on .keys {
    opacity: 0;
  }

  /* ---- first-run swipe guide (outside the card; the card stays on top, fully usable) ---- */
  .coach-scrim {
    position: fixed;
    inset: 0;
    /* Above the bar, buttons and side panel; below the cards (z-index 8–10) and the modals. */
    z-index: 5;
    pointer-events: none;
    background: var(--scrim);
    animation: fade-in var(--dur) var(--ease-out);
    transition: opacity 150ms var(--ease-out);
  }
  .coach-top {
    position: fixed;
    inset: 0;
    /* Above the cards (z-index 8–10), below the modals (top layer). */
    z-index: 30;
    pointer-events: none;
    transition: opacity 150ms var(--ease-out);
  }
  .coach-scrim.faded,
  .coach-top.faded {
    opacity: 0.15;
  }

  /* Portrait: the panel lies over the card, so the shade covers the card too. */
  @media (orientation: portrait) {
    .coach-scrim {
      z-index: 22;
    }
  }

  /*
   * The resting top card acts out the three swipes: a lean left (구독 취소), right (유지), then
   * up (나중에), each with its stamp. Independent translate/rotate compose with the inline
   * transform, which is the identity while the card rests. Any touch ends it (the class drops).
   */
  .slot.demo {
    animation: demo-move 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .stamp.unsub {
    animation: demo-stamp-unsub 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .stamp.keep {
    animation: demo-stamp-keep 7.2s 0.8s var(--ease-out) infinite both;
  }
  .slot.demo .stamp.skip {
    animation: demo-stamp-skip 7.2s 0.8s var(--ease-out) infinite both;
  }
  /* With the bottom sheet over the card's lower part, the "나중에" stamp sits in the part in view. */
  .coach-sheet .slot.demo .stamp.skip {
    bottom: auto;
    top: 8rem;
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
  @keyframes demo-stamp-unsub {
    0%,
    6%,
    32%,
    100% {
      opacity: 0;
    }
    16%,
    22% {
      opacity: 1;
    }
  }
  @keyframes demo-stamp-keep {
    0%,
    40%,
    66%,
    100% {
      opacity: 0;
    }
    50%,
    56% {
      opacity: 1;
    }
  }
  @keyframes demo-stamp-skip {
    0%,
    74%,
    100% {
      opacity: 0;
    }
    84%,
    90% {
      opacity: 1;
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
    font-weight: 800;
  }
  .dir {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--radius-md);
    background: var(--tint);
  }
  .dir.unsub {
    color: var(--red-ink);
    background: var(--red-soft);
  }
  .dir.keep {
    color: var(--green-ink);
    background: var(--green-soft);
  }
  .dir.skip {
    color: var(--yellow-ink);
    background: var(--yellow-soft);
  }
  .dir.tap {
    color: var(--ink-2);
  }
  .coach-important {
    font-size: var(--text-md);
    line-height: var(--leading-normal);
  }
  .coach-keys {
    display: none;
    margin-top: var(--space-2);
    font-size: var(--text-sm);
    color: var(--ink-3);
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
    animation: sheet-in var(--sheet-dur) var(--sheet-ease);
  }
  @media (max-width: 599px) {
    .coach-panel.sheet {
      bottom: 0;
      width: 100%;
      padding: var(--space-6) var(--space-5) max(1.25rem, env(safe-area-inset-bottom));
      border-width: 2px 0 0;
      border-radius: var(--radius-3xl) var(--radius-3xl) 0 0;
    }
  }
  @keyframes sheet-in {
    from {
      transform: translateY(100%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .coach-panel.sheet {
      animation: fade-in var(--dur) var(--ease-out);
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
    transition: opacity 150ms var(--ease-out);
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
      font-weight: 600;
      color: var(--ink-3);
    }
    .keys kbd {
      background: none;
      padding: 0;
      min-width: 0;
      margin-right: var(--space-half);
      color: var(--ink-2);
    }
  }
  kbd {
    display: inline-block;
    min-width: 1.5em;
    padding: var(--space-half) var(--space-2);
    border-radius: var(--radius-xs);
    background: var(--tint);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 700;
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
    border-top: 2px solid var(--line);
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
    .lift {
      transition: none !important;
    }
    .hint :global(.arrow) {
      animation: none !important;
    }
  }

  /* ---- Classic design ----
     A quiet translucent bar with a hairline track; a colour wash over the leaning card; buttons
     that are whole columns (a disc with the caption under it), a low row of rounded rectangles on
     a phone. Motion: the older MOVE/MOMENTUM springs (script) and CSS transitions here. */
  :global([data-design='classic']) .deck {
    position: static;
  }
  :global([data-design='classic']) .bar {
    background: var(--material);
    padding: env(safe-area-inset-top) max(1rem, env(safe-area-inset-right)) 0
      max(1rem, env(safe-area-inset-left));
  }
  :global([data-design='classic']) .bar-inner {
    gap: var(--space-5);
    min-height: 56px;
    padding-bottom: 0;
  }
  .meta {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
  }
  :global([data-design='classic']) .fraction {
    font-family: inherit;
    font-size: var(--text-base);
    line-height: inherit;
    color: var(--muted);
  }
  .fraction b {
    color: var(--fg);
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .track {
    flex: initial;
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    border-radius: 0;
    background: var(--border);
    overflow: visible;
  }
  :global([data-design='classic']) .fill {
    position: static;
    inset: auto;
    height: 100%;
    border-radius: 0;
    background: var(--primary);
    transition: width var(--dur) var(--ease-out);
    will-change: auto;
  }
  :global([data-design='classic']) .later-bar {
    inset: 0 0 2px;
    background: var(--skip);
    font-weight: 600;
  }
  :global([data-design='classic']) .later-top {
    background: var(--skip);
    font-weight: 600;
  }
  :global([data-design='classic']) .cue {
    animation-iteration-count: infinite;
  }
  :global([data-design='classic']) .save {
    justify-self: auto;
    font-size: var(--text-sm);
    font-weight: inherit;
    transition-timing-function: ease-out;
  }
  :global([data-design='classic']) .save.failed {
    font-weight: 600;
  }
  :global([data-design='classic']) .tally {
    gap: var(--space-4);
    font-size: var(--text-md);
    font-weight: 600;
    line-height: inherit;
  }
  :global([data-design='classic']) .tally .keep :global(svg) {
    color: var(--keep);
  }
  :global([data-design='classic']) .tally .unsub :global(svg) {
    color: var(--unsub);
  }
  :global([data-design='classic']) .tally .skip :global(svg) {
    color: var(--skip);
  }
  :global([data-design='classic']) .tools {
    justify-self: auto;
    margin-block: 0;
    /* The last button's box reaches past the content edge so its icon lines up with the card. */
    margin-right: calc(var(--space-2) * -1);
  }
  :global([data-design='classic']) .tools :global(.fs-ring) {
    animation-name: fs-ring-classic;
    animation-timing-function: ease-out;
  }
  @keyframes fs-ring-classic {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--primary) 45%, transparent);
    }
    to {
      box-shadow: 0 0 0 0.75rem transparent;
    }
  }

  :global([data-design='classic']) .body {
    padding: 0 max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
  }
  :global([data-design='classic']) .wide .body {
    padding-left: max(1rem, env(safe-area-inset-left), (100vw - 1440px) / 2);
    padding-right: var(--space-6);
  }
  :global([data-design='classic']) .side {
    border-left-width: 1px;
  }
  :global([data-design='classic']) .side.dimmed::after {
    transition-timing-function: ease-out;
  }
  :global([data-design='classic']) .main {
    padding: var(--space-5) 0 var(--space-8);
    justify-content: center;
    column-gap: clamp(1.25rem, 6vw, 3rem);
  }
  :global([data-design='classic']) .stage {
    transition: transform 250ms var(--ease-out);
  }
  @media (orientation: landscape) and (min-width: 560px) {
    :global([data-design='classic']) .main {
      padding: 0;
      column-gap: clamp(1.5rem, 4vw, 3rem);
    }
  }
  /* The tablet's 560px button column is the arcade layout's. */
  @media (min-width: 600px) and (orientation: portrait) {
    :global([data-design='classic']) .main {
      grid-template-columns: repeat(4, auto);
      width: auto;
      margin: 0;
    }
    :global([data-design='classic']) .stage {
      grid-column: stage;
      width: var(--card-w);
    }
  }
  /* Cards behind settle into place; the top card is driven by springs (transition: none). */
  :global([data-design='classic']) .slot {
    border-radius: var(--radius-xl);
    transition: transform var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .slot.ghost {
    transition: none;
  }
  :global([data-design='classic']) .slot:focus-visible {
    outline-width: 2px;
  }
  :global([data-design='classic']) .slot.fade,
  :global([data-design='classic']) .slot.appear {
    animation-duration: 160ms;
    animation-timing-function: ease-out;
  }

  /* Swipe wash: fills the card with the choice's colour as it leans that way. */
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
  :global([data-design='classic']) .wash :global(svg) {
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

  /* Action buttons: one family, decision colour on the icon, instant press. */
  :global([data-design='classic']) .act {
    --disc: 52px;
    --act-box: 64px;
    grid-template-rows: var(--act-box) auto;
    gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: 500;
    letter-spacing: var(--tracking-wide);
  }
  :global([data-design='classic']) .act.primary {
    --disc: 64px;
  }
  :global([data-design='classic']) .act.unsub {
    --tone: var(--unsub);
    --tone-fg: var(--unsub-fg);
  }
  :global([data-design='classic']) .act.keep {
    --tone: var(--keep);
    --tone-fg: var(--keep-fg);
  }
  :global([data-design='classic']) .disc {
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow);
    color: inherit;
    touch-action: auto;
    /* Release eases back; the press itself is instant (below). */
    transition:
      transform 320ms var(--ease-out),
      background-color var(--dur) ease-out;
  }
  /* The two main actions are filled with their decision colour. */
  :global([data-design='classic']) .act.primary .disc {
    color: var(--tone-fg);
    background: var(--tone);
    border-color: var(--tone);
  }
  :global([data-design='classic']) .act.primary .disc :global(svg) {
    stroke-width: 2;
  }
  :global([data-design='classic']) .act.skip .disc {
    color: var(--skip);
  }
  :global([data-design='classic']) .act.undo .disc {
    color: var(--fg);
  }
  :global([data-design='classic']) .act:active:not(:disabled) .disc {
    transform: scale(0.94);
    background: var(--surface-2);
    transition: none;
  }
  @media (hover: hover) {
    :global([data-design='classic']) .act:hover:not(:disabled) .disc {
      background: var(--surface-2);
    }
  }
  @media (hover: hover) {
    :global([data-design='classic']) .act.primary:hover:not(:disabled) .disc {
      background: color-mix(in srgb, var(--tone) 88%, var(--bg));
    }
  }
  :global([data-design='classic']) .act.primary:active:not(:disabled) .disc {
    background: color-mix(in srgb, var(--tone) 82%, var(--bg));
  }
  :global([data-design='classic']) .act:disabled {
    cursor: default;
  }
  :global([data-design='classic']) .act:disabled .disc {
    opacity: 0.4;
    box-shadow: none;
  }
  :global([data-design='classic']) .cap {
    font-size: inherit;
    font-weight: inherit;
    line-height: inherit;
    color: inherit;
    white-space: inherit;
    transition: initial;
  }
  :global([data-design='classic']) .act:disabled .cap {
    opacity: 0.5;
  }
  :global([data-design='classic']) .act:focus-visible {
    outline: none;
  }
  :global([data-design='classic']) .act:focus-visible .disc {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Short viewports (phone landscape): tighter chrome. */
  @media (max-height: 480px) {
    :global([data-design='classic']) .bar-inner {
      min-height: 48px;
    }
    :global([data-design='classic']) .act,
    :global([data-design='classic']) .act.primary {
      --disc: 52px;
      --act-box: 52px;
      grid-template-rows: var(--act-box) auto;
    }
  }

  /* Phone portrait: the buttons are a low row of rounded rectangles (48px, the touch minimum)
     instead of tall discs with captions, so the card gets the room. The two decisions carry
     their label and are wider; undo and later show only their icon (aria-label has the name). */
  @media (orientation: portrait) and (max-width: 599px) {
    :global([data-design='classic']) .main {
      grid-template-columns: 1.7fr 1fr 1fr 1.7fr;
      justify-content: stretch;
      padding: var(--space-4) 0 var(--space-3);
      column-gap: var(--space-2);
      row-gap: var(--space-3);
    }
    :global([data-design='classic']) .act,
    :global([data-design='classic']) .act.primary {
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
    :global([data-design='classic']) .act.primary {
      color: var(--tone-fg);
      background: var(--tone);
      border-color: var(--tone);
    }
    :global([data-design='classic']) .act.undo,
    :global([data-design='classic']) .act.skip {
      color: var(--fg);
    }
    :global([data-design='classic']) .act.skip .disc {
      color: var(--skip);
    }
    :global([data-design='classic']) .act.undo .cap,
    :global([data-design='classic']) .act.skip .cap {
      display: none;
    }
    .long-labels .act.primary .disc {
      display: none;
    }
    /* The disc is only an icon holder here; the whole button is the face. */
    :global([data-design='classic']) .act .disc,
    :global([data-design='classic']) .act.primary .disc,
    :global([data-design='classic']) .act:active:not(:disabled) .disc,
    :global([data-design='classic']) .act.primary:active:not(:disabled) .disc {
      width: auto;
      height: auto;
      border: 0;
      border-radius: 0;
      background: none;
      box-shadow: none;
      color: inherit;
      transform: none;
    }
    :global([data-design='classic']) .act.skip .disc {
      color: var(--skip);
    }
    :global([data-design='classic']) .act .disc :global(svg) {
      width: 20px;
      height: 20px;
    }
    :global([data-design='classic']) .act:active:not(:disabled) {
      background: var(--surface-2);
    }
    :global([data-design='classic']) .act.primary:active:not(:disabled) {
      background: color-mix(in srgb, var(--tone) 82%, var(--bg));
    }
    :global([data-design='classic']) .act:disabled {
      opacity: 0.4;
      box-shadow: none;
    }
    :global([data-design='classic']) .act:disabled .disc,
    :global([data-design='classic']) .act:disabled .cap {
      opacity: 1;
    }
    :global([data-design='classic']) .act:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    :global([data-design='classic']) .act:focus-visible .disc {
      outline: none;
    }
  }

  /* First-run guide */
  :global([data-design='classic']) .coach-scrim {
    animation-timing-function: ease-out;
  }
  :global([data-design='classic']) .coach-scrim,
  :global([data-design='classic']) .coach-top {
    transition-timing-function: ease-out;
  }
  /* Portrait: the panel and the card are both --surface; in dark mode the panel is a step up. */
  @media (orientation: portrait) {
    :global([data-design='classic']) .coach-panel {
      background: light-dark(var(--surface), var(--surface-2));
      border-color: light-dark(var(--border), var(--border-strong));
    }
    :global([data-design='classic']) .dir.tap {
      background: var(--border);
    }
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
  :global([data-design='classic']) .legend b {
    font-weight: 600;
  }
  :global([data-design='classic']) .dir {
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-sm);
  }
  :global([data-design='classic']) .dir.unsub {
    background: color-mix(in srgb, var(--unsub) 12%, var(--surface));
  }
  :global([data-design='classic']) .dir.keep {
    background: color-mix(in srgb, var(--keep) 12%, var(--surface));
  }
  :global([data-design='classic']) .dir.skip {
    color: var(--skip);
    background: color-mix(in srgb, var(--skip) 14%, var(--surface));
  }
  /* The whole shorthand: arcade's uses --sheet-dur, which classic does not define. */
  :global([data-design='classic']) .coach-panel.sheet {
    animation: sheet-in 420ms var(--ease-out);
  }
  @media (max-width: 599px) {
    :global([data-design='classic']) .coach-panel.sheet {
      border-width: 1px 0 0;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    }
  }

  /* Keyboard hint and shortcut help */
  :global([data-design='classic']) .keys {
    transition: initial;
  }
  @media (hover: hover) and (pointer: fine),
    (orientation: landscape) and (min-width: 900px) and (min-height: 560px) {
    :global([data-design='classic']) .keys {
      font-weight: inherit;
    }
    :global([data-design='classic']) .keys kbd {
      color: var(--fg);
      opacity: 0.7;
    }
  }
  :global([data-design='classic']) kbd {
    font-weight: 600;
  }
  :global([data-design='classic']) .keymap div + div {
    border-top-width: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .coach-panel.sheet {
      animation: fade-in var(--dur) ease-out;
    }
    :global([data-design='classic']) .disc {
      transition: none !important;
    }
    :global([data-design='classic']) .tools :global(.fs-ring) {
      animation: none;
    }
    :global([data-design='classic']) .act:active:not(:disabled) .disc {
      transform: none;
    }
  }
</style>
