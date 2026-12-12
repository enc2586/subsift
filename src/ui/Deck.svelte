<script module lang="ts">
  /**
   * Break-nudge bookkeeping for this page load. Module level so leaving the deck (settings,
   * summary) and coming back keeps counting.
   */
  const session = {
    /** Decisions made this page load (undo takes one back). */
    decided: 0,
    /** Decisions since the last nudge (or since the time window started). */
    sinceNudge: 0,
    /** Start of the current time window: first deck visit, last nudge, or return from a break. */
    windowStart: 0,
    /** session.decided when the last nudge showed, so undo + redo cannot repeat it. */
    nudgedAt: 0,
    /** When the deck was last left (0 = never). */
    leftAt: 0,
  }
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { getSettings, putSettings } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ChannelReport } from '../lib/types'
  import { count } from '../lib/format'
  import { advance, MOMENTUM, MOVE, project, releaseVelocity } from '../lib/spring'
  import type { Sample, SpringParams, SpringState } from '../lib/spring'
  import {
    DECISION_OF,
    flyOutOffset,
    isDrag,
    progress,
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
  }

  interface Props {
    deck: DeckState
    /** Reference time (meta.now = latest watch in history) for relative dates. */
    now: number
    /** Optional per-channel API data (M4): thumbnail and subscriber count. */
    extra?: (channelId: string) => ChannelExtra | undefined
    onfinish: () => void
    onsettings?: () => void
    /** "쉬었다 올게요" in the break nudge (App: back to the summary). */
    onpause?: () => void
  }

  let { deck, now, extra, onfinish, onsettings, onpause }: Props = $props()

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
  /** Open break nudge: decisions made this session when it opened. */
  let nudge = $state<number | null>(null)
  let breakEvery = $state(0)
  /** First-run swipe guide over the card (non-blocking: the card stays usable underneath). */
  let coach = $state(false)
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

  // ---- break nudge --------------------------------------------------------------------------

  const BREAK_AFTER_MS = 20 * 60_000
  /** Minimum decisions between two nudges (and for the time-based one). */
  const BREAK_MIN = 10
  /** Being away from the deck this long counts as a break: the time window restarts. */
  const AWAY_MS = 5 * 60_000

  onMount(() => {
    const t = Date.now()
    if (!session.windowStart || (session.leftAt && t - session.leftAt >= AWAY_MS)) {
      session.windowStart = t
      session.sinceNudge = 0
    }
    let alive = true
    getSettings()
      .then((s) => {
        if (!alive) return
        breakEvery = s.breakEvery
        if (!s.onboarded) coach = true
      })
      .catch(() => undefined)
    return () => {
      alive = false
      session.leftAt = Date.now()
      clearTimeout(saveTimer)
      cancelAnimationFrame(raf)
      for (const t of fadeTimers) clearTimeout(t)
      fadeTimers.length = 0
    }
  })

  function countDecision() {
    session.decided++
    session.sinceNudge++
    if (breakEvery <= 0 || deck.done || detail || help || nudge !== null) return
    if (session.sinceNudge < Math.min(BREAK_MIN, breakEvery)) return
    const n = session.decided
    const byCount = n % breakEvery === 0 && n > session.nudgedAt
    const byTime = Date.now() - session.windowStart >= BREAK_AFTER_MS
    if (!byCount && !byTime) return
    session.nudgedAt = n
    nudge = n
  }

  function uncountDecision() {
    session.decided = Math.max(0, session.decided - 1)
    session.sinceNudge = Math.max(0, session.sinceNudge - 1)
  }

  function restartWindow() {
    session.windowStart = Date.now()
    session.sinceNudge = 0
  }

  function closeHelp() {
    if (!help) return
    help = false
    refocus()
  }

  function keepGoing() {
    if (nudge === null) return
    nudge = null
    restartWindow()
    refocus()
  }

  function takeBreak() {
    nudge = null
    restartWindow()
    if (onpause) onpause()
    else refocus()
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
    saveLabel = '자동 저장됨'
    saveState = 'saved'
    saveTimer = setTimeout(() => {
      if (seq === saveSeq) saveState = 'idle'
    }, 2000)
  }

  function saveFailed() {
    saveSeq++
    clearTimeout(saveTimer)
    saveLabel = '저장 실패'
    saveState = 'failed'
  }

  /** The colour wash that fills the top card while it leans toward a choice. */
  const CHOICES: { dir: SwipeDir; kind: SwipeDecision; label: string }[] = [
    { dir: 'right', kind: 'keep', label: 'Keep' },
    { dir: 'left', kind: 'unsub', label: '구독 취소' },
    { dir: 'up', kind: 'skip', label: '나중에' },
  ]
  const KIND_OF: Record<SwipeDir, SwipeDecision> = DECISION_OF

  const VERB: Record<SwipeDir, string> = { right: 'keep', left: '구독 취소', up: '나중에' }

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
  /** Speed (px/s) a card thrown by a button or key starts with. */
  const THROW = 1400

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

  /** Where the top card is, so the guide can sit around it (viewport px). */
  let coachBox = $state<{ l: number; r: number; t: number; b: number; vw: number } | null>(null)
  /** Height of the instructions panel, to tell whether it fits above the card. */
  let coachPanelH = $state(0)
  /** While the guide shows on a narrow screen, the card stack shrinks to make room around it. */
  let coachScale = $state(1)

  function measureCoach() {
    const el = topEl()
    if (!el || !stageEl) return
    // Layout sizes ignore the stage's scale transform; its top stays put (origin: top).
    const w0 = el.offsetWidth
    const h0 = el.offsetHeight
    const top0 = el.getBoundingClientRect().top
    let k = 1
    if (!wide && w0 > 0 && h0 > 0) {
      const left0 = (innerWidth - w0) / 2
      // The panel will sit below the card: keep the card clear of it.
      if (left0 < 340 && top0 < coachPanelH + 76 && coachPanelH > 0) {
        k = Math.min(k, (innerHeight - coachPanelH - 28 - top0) / h0)
      }
    }
    const next = Math.max(0.5, Math.min(1, k))
    const changed = Math.abs(next - coachScale) > 0.001
    coachScale = next
    const read = () => {
      const r = el.getBoundingClientRect()
      coachBox = { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth }
    }
    requestAnimationFrame(read)
    // The stage animates its scale (250 ms): read the final box once it has settled.
    if (changed) setTimeout(read, 300)
  }
  $effect(() => {
    // The panel's height decides whether it sits below the card (and how small the card gets).
    if (coach && coachPanelH > 0) untrack(measureCoach)
  })
  $effect(() => {
    if (!coach) return
    let raf = requestAnimationFrame(measureCoach)
    // Re-measure after layout settles (resize, rotation, the side panel appearing).
    const later = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => (raf = requestAnimationFrame(measureCoach)))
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
  /** Side labels need this much room beside the card. */
  const HINT_ROOM = 150

  function showCoach() {
    help = false
    coach = true
  }

  /**
   * Decides the top card. It leaves as a ghost from where it is on screen, in the direction it
   * was thrown, carrying `v` (px/s); the next card is usable at once.
   */
  function commit(dir: SwipeDir, v: { vx: number; vy: number } | null = null) {
    if (detail || undoing || help || nudge !== null) return
    endCoach()
    const card = deck.current
    if (!card) return
    measure()
    const hadFocus = !!stageEl?.contains(document.activeElement)

    // Velocity: the finger's, else the spring's (if it was moving), else a default throw.
    let vx = v ? v.vx : springing ? sx.velocity : 0
    let vy = v ? v.vy : springing ? sy.velocity : 0
    if (!v) {
      if (dir === 'right') vx = Math.max(vx, THROW)
      else if (dir === 'left') vx = Math.min(vx, -THROW)
      else vy = Math.min(vy, -THROW)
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
        dy: y + lim(project(vy, 0.99), size.height * 0.3),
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
        p: flick ? MOMENTUM : MOVE,
        t0: performance.now(),
      }
      run()
    }
    resetTop()

    dirStack.push(dir)
    announce = `${VERB[dir]}: ${card.title}`
    deck.decide(DECISION_OF[dir]).then(saved, (err: unknown) => {
      console.error(err)
      saveFailed()
      announce = `저장하지 못했습니다: ${card.title}`
    })
    countDecision()
    if (hadFocus && nudge === null) void tick().then(() => topEl()?.focus({ preventScroll: true }))
  }

  async function undo() {
    if (!deck.canUndo || undoing || detail || help || nudge !== null) return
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
      uncountDecision()
    }
    if (!back) {
      if (dir) dirStack.push(dir)
      announce = '되돌리지 못했습니다'
      return
    }
    announce = `되돌림: ${back.title}`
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
      measure()
    }
    p.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp })
    while (p.samples.length > 2 && e.timeStamp - p.samples[0].t > 150) p.samples.shift()
    x = e.clientX - p.ox
    y = e.clientY - p.oy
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
  }

  function onpointercancel(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (!p.dragging) return
    dragging = false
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
    if (deck.current && !undoing && !help && nudge === null) detail = deck.current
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
    if (detail || nudge !== null) return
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
    if (e.code === 'KeyZ' || e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') {
      e.preventDefault()
      if (!e.repeat) void undo()
      return
    }
    if (((e.key === 'Enter' || e.key === ' ') && !onControl) || e.code === 'KeyI') {
      e.preventDefault()
      if (!e.repeat) openDetail()
    }
  }

  const KEYS: [string, string][] = [
    ['←', '구독 취소'],
    ['→', 'keep'],
    ['↑', '나중에'],
    ['Z / Backspace', '되돌리기'],
    ['Enter / Space / I', '상세 보기'],
    ['Esc', '상세·도움말 닫기'],
    ['?', '이 도움말 열기·닫기'],
  ]

  const pctDone = $derived(counts.total > 0 ? (counts.decided / counts.total) * 100 : 0)
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
</script>

<svelte:window {onkeydown} />

{#snippet icon(kind: SwipeDecision | 'undo')}
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#if kind === 'keep'}
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    {:else if kind === 'unsub'}
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    {:else if kind === 'skip'}
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    {:else}
      <path d="M9 14l-5-5 5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    {/if}
  </svg>
{/snippet}

{#snippet arrow(dir: SwipeDir)}
  <svg class="arrow" viewBox="0 0 24 24" aria-hidden="true">
    {#if dir === 'left'}
      <path d="M19 12H5M11 6l-6 6 6 6" />
    {:else if dir === 'right'}
      <path d="M5 12h14M13 6l6 6-6 6" />
    {:else}
      <path d="M12 19V5M6 11l6-6 6 6" />
    {/if}
  </svg>
{/snippet}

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
  />
{/snippet}

<section class="deck" class:wide aria-label="카드 덱">
  <header class="bar material">
    <div class="bar-inner">
      <div class="meta">
        <p class="fraction">
          <b>{count(counts.decided)}</b> / {count(counts.total)}
        </p>
        <!-- Visual only: failures are also announced through the live region below. -->
        <span
          class="save"
          class:on={saveState !== 'idle'}
          class:failed={saveState === 'failed'}
          aria-hidden="true"
        >
          {#if saveLabel}
            {#if saveState === 'failed'}
              <svg viewBox="0 0 24 24" width="14" height="14">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7.5v5M12 16.25v.25" />
              </svg>
            {:else}
              <svg viewBox="0 0 24 24" width="14" height="14">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            {/if}
            {saveLabel}
          {/if}
        </span>
      </div>
      <ul class="tally" aria-label="결정 현황">
        <li class="keep" aria-label="keep {counts.keep}개">
          {@render icon('keep')}
          <span class="n">{count(counts.keep)}</span>
        </li>
        <li class="unsub" aria-label="구독 취소 {counts.unsub}개">
          {@render icon('unsub')}
          <span class="n">{count(counts.unsub)}</span>
        </li>
        <li class="skip" aria-label="나중에 {counts.skip}개">
          {@render icon('skip')}
          <span class="n">{count(counts.skip)}</span>
        </li>
      </ul>
      {#if onsettings}
        <button
          class="btn btn-ghost btn-icon settings"
          type="button"
          aria-label="설정"
          onclick={() => onsettings?.()}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
            />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      {/if}
    </div>
    <div
      class="track"
      role="progressbar"
      aria-label="결정한 채널"
      aria-valuemin={0}
      aria-valuemax={counts.total}
      aria-valuenow={counts.decided}
      aria-valuetext="{counts.total}개 중 {counts.decided}개 결정"
    >
      <div class="fill" style:width="{pctDone}%"></div>
    </div>
  </header>

  <div class="body">
    <div class="main">
      <div
        class="stage"
        bind:this={stageEl}
        style:transform={coach && coachScale < 1 ? `scale(${coachScale})` : undefined}
        style:z-index={coach ? 8 : undefined}
      >
        {#each stack as c, i (c.channelId)}
          {@const top = i === 0}
          <!-- Enter/Space on the focused card is handled by the window keydown listener. -->
          <div
            class="slot"
            class:top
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
                  {@render icon(ch.kind)}
                  <span class="wash-label">{ch.label}</span>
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
                {@render icon(KIND_OF[g.dir])}
                <span class="wash-label">{ch.label}</span>
              </span>
            {/if}
          </div>
        {/each}
      </div>

      <button
        class="act unsub primary"
        type="button"
        aria-label="구독 취소 (왼쪽 화살표)"
        disabled={!deck.current}
        onclick={() => commit('left')}
      >
        <span class="disc">{@render icon('unsub')}</span>
        <span class="cap">구독 취소</span>
      </button>
      <button
        class="act undo"
        type="button"
        aria-label="되돌리기 (Z)"
        disabled={!deck.canUndo}
        onclick={() => void undo()}
      >
        <span class="disc">{@render icon('undo')}</span>
        <span class="cap">되돌리기</span>
      </button>
      <button
        class="act skip"
        type="button"
        aria-label="나중에 (위쪽 화살표)"
        disabled={!deck.current}
        onclick={() => commit('up')}
      >
        <span class="disc">{@render icon('skip')}</span>
        <span class="cap">나중에</span>
      </button>
      <button
        class="act keep primary"
        type="button"
        aria-label="keep (오른쪽 화살표)"
        disabled={!deck.current}
        onclick={() => commit('right')}
      >
        <span class="disc">{@render icon('keep')}</span>
        <span class="cap">keep</span>
      </button>
    </div>

    {#if wide && deck.current}
      {@const cur = deck.current}
      <aside class="side" aria-label="채널 분석" bind:this={sideEl}>
        <h2 class="sr-only">{cur.title}</h2>
        <ChannelInsight report={cur} {now} assessment={deck.assess(cur)} compact />
      </aside>
    {/if}
  </div>

  <!-- Keyboard hint: mouse/keyboard devices and landscape tablets (CSS decides). -->
  <p class="keys" aria-hidden="true">
    <span><kbd>←</kbd> 구독 취소</span>
    <span><kbd>→</kbd> keep</span>
    <span><kbd>↑</kbd> 나중에</span>
    <span><kbd>Z</kbd> 되돌리기</span>
    <span><kbd>Enter</kbd> 상세</span>
    <span><kbd>?</kbd> 도움말</span>
  </p>

  {#if coach && deck.current}
    {@const box = coachBox}
    {@const roomL = box ? box.l >= HINT_ROOM : false}
    {@const roomR = box ? box.vw - box.r >= HINT_ROOM : false}
    <!-- Below the card: dims the rest. The card stays on top and fully usable. -->
    <div class="coach-scrim" class:faded={dragging} aria-hidden="true"></div>
    <!-- Above the card: where each swipe goes, and the instructions in free space. -->
    <div class="coach-top" class:wide class:faded={dragging}>
      {#if box}
        {@const ty = box.t + (box.b - box.t) * 0.28}
        <span
          class="hint left"
          class:edge={!roomL}
          aria-hidden="true"
          style:left={roomL ? undefined : `${box.l}px`}
          style:right={roomL ? `${box.vw - box.l + 16}px` : undefined}
          style:top="{ty}px"
        >
          {@render arrow('left')} 구독 취소
        </span>
        <span
          class="hint right"
          class:edge={!roomR}
          aria-hidden="true"
          style:left={roomR ? `${box.r + 16}px` : `${box.r}px`}
          style:top="{ty}px"
        >
          keep {@render arrow('right')}
        </span>
        <span
          class="hint up"
          aria-hidden="true"
          style:left="{(box.l + box.r) / 2}px"
          style:top="{box.t}px"
        >
          {@render arrow('up')} 나중에
        </span>
      {/if}
      <div
        class="coach-panel modal-surface"
        class:beside={!wide && box !== null && box.l >= 340}
        class:below={!wide && box !== null && box.l < 340 && box.t < coachPanelH + 76}
        bind:offsetHeight={coachPanelH}
        role="note"
        aria-label="사용 방법"
      >
        <h2>카드를 밀어서 정리해요</h2>
        <ul class="legend">
          <li>
            <span class="dir unsub">{@render arrow('left')}</span>
            <span><b>구독 취소</b> <span class="muted">왼쪽으로 밀기</span></span>
          </li>
          <li>
            <span class="dir keep">{@render arrow('right')}</span>
            <span><b>keep</b> <span class="muted">오른쪽으로 밀기</span></span>
          </li>
          <li>
            <span class="dir skip">{@render arrow('up')}</span>
            <span><b>나중에</b> <span class="muted">위로 밀기</span></span>
          </li>
          <li>
            <span class="dir tap">
              <svg class="arrow" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="3.5" />
                <circle cx="12" cy="12" r="8.5" />
              </svg>
            </span>
            <span><b>상세 보기</b> <span class="muted">누르기</span></span>
          </li>
        </ul>
        <p class="coach-important">
          왼쪽으로 넘겨도 바로 취소되지 않아요. 다 고른 뒤 결과 화면에서 한 번에 취소해요.
        </p>
        <p class="coach-keys">키보드: ← 구독 취소 · → keep · ↑ 나중에 · Enter 상세 · ? 도움말</p>
        <button class="btn btn-primary coach-ok" type="button" onclick={endCoach}>알겠어요</button>
      </div>
    </div>
  {/if}

  <p id="deck-hint" class="sr-only">
    누르면 상세 보기. 오른쪽으로 밀면 keep, 왼쪽은 구독 취소, 위는 나중에. 키보드: 오른쪽 화살표
    keep, 왼쪽 화살표 구독 취소, 위쪽 화살표 나중에, Z로 되돌리기, Enter나 I로 상세 보기, 물음표로
    단축키 도움말.
  </p>
  <p class="sr-only" role="status" aria-live="polite">{announce}</p>
</section>

{#if detail}
  {@const info = extra?.(detail.channelId)}
  <CardDetail
    report={detail}
    {now}
    assessment={deck.assess(detail)}
    handle={info?.handle}
    description={info?.description}
    uploads={info?.recentUploads}
    onclose={() => (detail = null)}
  />
{/if}

{#if help}
  <dialog
    class="modal modal-surface"
    aria-labelledby="keys-title"
    {@attach modal}
    onclose={closeHelp}
    onclick={onBackdrop(closeHelp)}
  >
    <div class="modal-inner">
      <h2 id="keys-title">키보드 단축키</h2>
      <dl class="keymap">
        {#each KEYS as [k, what] (k)}
          <div>
            <dt><kbd>{k}</kbd></dt>
            <dd>{what}</dd>
          </div>
        {/each}
      </dl>
      <div class="modal-actions">
        <button class="btn" type="button" onclick={showCoach}>처음 안내 다시 보기</button>
        <button class="btn btn-primary" type="button" data-autofocus onclick={closeHelp}>
          닫기
        </button>
      </div>
    </div>
  </dialog>
{/if}

{#if nudge !== null}
  <dialog
    class="modal modal-surface"
    aria-labelledby="break-title"
    aria-describedby="break-body"
    {@attach modal}
    onclose={keepGoing}
    onclick={onBackdrop(keepGoing)}
  >
    <div class="modal-inner">
      <h2 id="break-title">잠깐 쉬어 갈까요?</h2>
      <div id="break-body">
        <p>
          이번에 카드 {count(nudge)}장을 정리했어요. 전체 {count(counts.total)}개 중
          {count(counts.decided)}개 완료, {count(counts.remaining)}개 남았어요. 결정은 자동
          저장돼요.
        </p>
      </div>
      <div class="modal-actions">
        <button class="btn" type="button" onclick={keepGoing}>계속하기</button>
        <button class="btn btn-primary" type="button" data-autofocus onclick={takeBreak}>
          쉬었다 올게요
        </button>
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
    gap: 1.25rem;
    width: min(100%, 1440px);
    min-height: 56px;
    margin: 0 auto;
  }
  .meta {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
  }
  .fraction {
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted);
    white-space: nowrap;
  }
  .fraction b {
    color: var(--fg);
    font-size: 1.0625rem;
    font-weight: 650;
    letter-spacing: -0.01em;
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
  .save {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.8125rem;
    color: var(--muted);
    white-space: nowrap;
    opacity: 0;
    transition: opacity 400ms ease-out;
  }
  .save.on {
    opacity: 1;
    transition-duration: var(--dur-fast);
  }
  .save.failed {
    color: var(--unsub);
    font-weight: 600;
  }
  .save svg,
  .settings svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .settings svg {
    stroke-width: 1.75;
  }
  .tally {
    display: flex;
    gap: 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 0.875rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .tally li {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .tally svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .tally .keep svg {
    color: var(--keep);
  }
  .tally .unsub svg {
    color: var(--unsub);
  }
  .tally .skip svg {
    color: var(--skip);
  }
  .settings {
    margin-right: -0.5rem;
    color: var(--muted);
  }

  /* ---- body: main area, plus the analysis panel on wide screens ---- */
  .body {
    min-height: 0;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    padding: 0 max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
  }
  .wide .body {
    width: min(100%, 1440px);
    margin-inline: auto;
    --side-w: clamp(380px, 32vw, 440px);
    grid-template-columns: minmax(0, 1fr) var(--side-w);
    column-gap: 1.5rem;
  }
  /* A plain secondary column: a hairline, no box. */
  .side {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 1.25rem 0.25rem 1.5rem 1.5rem;
    border-left: 1px solid var(--border);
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
    padding: 1.25rem 0 1.75rem;
    justify-content: center;
    align-items: start;
    column-gap: clamp(1.25rem, 6vw, 3rem);
    row-gap: 1rem;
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
      row-gap: 1.5rem;
      --card-w: min(460px, 100cqw - 2 * (5rem + clamp(1.5rem, 4vw, 3rem)));
    }
    .stage {
      grid-row: 1 / 3;
      align-self: center;
      height: min(100cqh - 1.5rem, var(--card-w) * 1.6, 960px);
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
    border-radius: var(--radius-lg);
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
    gap: 0.75rem;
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
    /* White is too faint on amber. */
    color: #231a05;
  }
  .wash svg {
    width: clamp(4.5rem, 22%, 7rem);
    height: auto;
    aspect-ratio: 1;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .wash-label {
    font-size: clamp(2rem, 8vw, 3rem);
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.025em;
  }

  /* ---- action buttons: one family, decision colour on the icon, instant press ---- */
  .act {
    --disc: 52px;
    --act-box: 64px;
    display: grid;
    grid-template-rows: var(--act-box) auto;
    justify-items: center;
    align-items: center;
    gap: 0.375rem;
    min-width: 4.5rem;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 500;
    letter-spacing: 0.005em;
    user-select: none;
    -webkit-user-select: none;
  }
  .act.primary {
    --disc: 64px;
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
  .disc svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .act.primary .disc svg {
    width: 28px;
    height: 28px;
    stroke-width: 2.25;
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
  .act.unsub .disc {
    color: var(--unsub);
  }
  .act.keep .disc {
    color: var(--keep);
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

  /* Labels outside the card's edges, pointing where each swipe goes. */
  .hint {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2.25rem;
    padding: 0 0.875rem;
    border-radius: var(--radius);
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-lg);
    color: var(--fg);
    font-size: 0.9375rem;
    font-weight: 600;
    white-space: nowrap;
    translate: 0 -50%;
  }
  .hint.edge,
  .hint.up {
    translate: -50% -50%;
  }
  .hint.left .arrow {
    color: var(--unsub);
    animation: nudge-left 1.6s var(--ease-out) infinite;
  }
  .hint.right .arrow {
    color: var(--keep);
    animation: nudge-right 1.6s var(--ease-out) infinite;
  }
  .hint.up .arrow {
    color: var(--skip);
    animation: nudge-up 1.6s var(--ease-out) infinite;
  }
  .arrow {
    width: 1.125rem;
    height: 1.125rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  @keyframes nudge-left {
    40% {
      transform: translateX(-4px);
    }
  }
  @keyframes nudge-right {
    40% {
      transform: translateX(4px);
    }
  }
  @keyframes nudge-up {
    40% {
      transform: translateY(-4px);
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
    padding: 1.25rem;
    pointer-events: auto;
  }
  .coach-panel h2 {
    margin: 0 0 1rem;
  }
  .legend {
    margin: 0 0 1rem;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 0.625rem;
    font-size: 0.9375rem;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 0.75rem;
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
  }
  .dir.keep {
    color: var(--keep);
  }
  .dir.skip {
    color: var(--skip);
  }
  .dir.tap {
    color: var(--muted);
  }
  .coach-important {
    font-size: 0.875rem;
    line-height: 1.5;
  }
  .coach-keys {
    display: none;
    margin-top: 0.5rem;
    font-size: 0.8125rem;
    color: var(--muted);
  }
  .coach-ok {
    width: 100%;
    margin-top: 1.25rem;
  }
  /* Wide: over the side panel column. Narrow landscape with room: left of the card. */
  .coach-top.wide .coach-panel {
    top: 4.5rem;
    left: auto;
    right: 1.5rem;
    translate: none;
  }
  /* No free space above or beside the card: below it (the card shrinks to make room). */
  .coach-panel.below {
    top: auto;
    bottom: max(1rem, env(safe-area-inset-bottom));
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
      gap: 0.25rem 1.25rem;
      padding: 0.25rem 1rem 0.75rem;
      font-size: 0.75rem;
      color: var(--muted);
    }
    .keys kbd {
      background: none;
      padding: 0;
      min-width: 0;
      margin-right: 0.125rem;
      color: var(--fg);
      opacity: 0.7;
    }
  }
  kbd {
    display: inline-block;
    min-width: 1.5em;
    padding: 0.0625rem 0.375rem;
    border-radius: 6px;
    background: var(--surface-2);
    font: inherit;
    font-size: 0.8125rem;
    font-weight: 600;
    text-align: center;
    color: var(--fg);
  }

  /* ---- modals: shortcut help, break nudge ---- */
  .modal {
    width: min(26rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    color: var(--fg);
  }
  .modal::backdrop {
    background: var(--scrim);
  }
  .modal-inner {
    padding: 1.5rem;
  }
  .modal h2 {
    margin: 0 0 1rem;
  }
  .modal p {
    line-height: 1.5;
  }
  .modal-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1.5rem;
  }
  .keymap {
    display: grid;
    margin: 0;
  }
  .keymap div {
    display: grid;
    grid-template-columns: 10rem 1fr;
    align-items: center;
    gap: 0.75rem;
    min-height: 2.5rem;
  }
  .keymap div + div {
    border-top: 1px solid var(--border);
  }
  .keymap dd {
    margin: 0;
    font-size: 0.9375rem;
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
    .arrow {
      animation: none !important;
    }
  }
</style>
