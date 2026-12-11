<script lang="ts">
  import { tick, untrack } from 'svelte'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ChannelReport } from '../lib/types'
  import { count } from '../lib/format'
  import {
    DECISION_OF,
    flyOutOffset,
    isDrag,
    progress,
    resolveSwipe,
    rotationFor,
    stampOpacity,
    type SwipeDir,
  } from '../lib/swipe'
  import Card from './Card.svelte'
  import CardDetail from './CardDetail.svelte'

  interface ChannelExtra {
    thumbnailUrl?: string
    subscriberCount?: number
  }

  interface Props {
    deck: DeckState
    /** Reference time (meta.now = latest watch in history) for relative dates. */
    now: number
    /** When true, subscriber counts from `extra` are shown (M4). */
    apiKeyPresent?: boolean
    /** Optional per-channel API data (M4): thumbnail and subscriber count. */
    extra?: (channelId: string) => ChannelExtra | undefined
    onfinish: () => void
    onsettings?: () => void
  }

  let { deck, now, apiKeyPresent = false, extra, onfinish, onsettings }: Props = $props()

  const FLY_MS = 260
  const RETURN_MS = 340
  const ENTER_MS = 300

  type Phase = 'idle' | 'drag' | 'return' | 'fly' | 'enter-start' | 'enter'

  let phase = $state<Phase>('idle')
  let dx = $state(0)
  let dy = $state(0)
  let size = $state({ width: 400, height: 600 })
  let detail = $state<ChannelReport | null>(null)
  let announce = $state('')
  /** Set while a card is coming back from undo: where it comes from, and the card it covers. */
  let entering = $state<{ dir: SwipeDir | null; prevTop: string | null } | null>(null)

  let stageEl: HTMLElement
  /** Directions of decisions made in this session, so undo can bring a card back from its side. */
  const dirStack: SwipeDir[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let pendingFly: { card: ChannelReport; dir: SwipeDir } | null = null
  let undoing = false

  const stack = $derived(deck.current ? [deck.current, ...deck.upcoming.slice(0, 2)] : [])
  const counts = $derived(deck.counts)
  const stamps = $derived(stampOpacity(dx, dy, size.width, size.height))
  const lean = $derived.by(() => {
    if (phase !== 'drag' && phase !== 'fly') return 0
    const p = progress(dx, dy, size.width, size.height)
    return Math.min(1, Math.max(p.left, p.right, p.up))
  })

  $effect(() => {
    if (deck.done) untrack(() => onfinish())
  })

  const VERB: Record<SwipeDir, string> = { right: 'keep', left: '구독 취소', up: '나중에' }

  const reduced = (): boolean =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  const topEl = (): HTMLElement | null =>
    stageEl?.querySelector<HTMLElement>('.slot[data-top]') ?? null

  function measure() {
    const el = topEl()
    if (el && el.offsetWidth > 0) size = { width: el.offsetWidth, height: el.offsetHeight }
  }

  function offscreen(dir: SwipeDir): { x: number; y: number } {
    return flyOutOffset(dir, size, { width: innerWidth, height: innerHeight }, { dx, dy })
  }

  // ---- transforms ---------------------------------------------------------------------------

  function topStyle(id: string): { transform: string; transition: string; opacity: string } {
    if (entering && phase === 'enter-start' && id !== entering.prevTop) {
      if (!entering.dir) return { transform: 'scale(0.9)', transition: 'none', opacity: '0' }
      const o = flyOutOffset(
        entering.dir,
        size,
        { width: innerWidth, height: innerHeight },
        { dx: 0, dy: 0 },
      )
      const r = rotationFor(o.x, size.width)
      return {
        transform: `translate(${o.x}px, ${o.y}px) rotate(${r}deg)`,
        transition: 'none',
        opacity: '1',
      }
    }
    const transition =
      phase === 'drag'
        ? 'none'
        : phase === 'fly'
          ? `transform ${FLY_MS}ms cubic-bezier(0.5, 0, 0.9, 0.6)`
          : phase === 'return'
            ? `transform ${RETURN_MS}ms cubic-bezier(0.2, 1.35, 0.4, 1)`
            : `transform ${ENTER_MS}ms cubic-bezier(0.2, 0.8, 0.3, 1), opacity ${ENTER_MS}ms`
    return {
      transform: `translate(${dx}px, ${dy}px) rotate(${rotationFor(dx, size.width)}deg)`,
      transition,
      opacity: '1',
    }
  }

  function behindTransform(depth: number): string {
    const d = Math.max(0, depth - lean)
    return `translateY(${d * 14}px) scale(${1 - d * 0.045})`
  }

  // ---- decisions ----------------------------------------------------------------------------

  function settle() {
    clearTimeout(timer)
    if (pendingFly) finalize(pendingFly.card, pendingFly.dir)
    if (phase === 'enter' || phase === 'enter-start' || phase === 'return') {
      if (!undoing) entering = null
      phase = 'idle'
    }
  }

  function commit(dir: SwipeDir) {
    if (detail || undoing) return
    settle()
    const card = deck.current
    if (!card) return
    if (reduced()) {
      finalize(card, dir)
      return
    }
    measure()
    const o = offscreen(dir)
    phase = 'fly'
    dx = o.x
    dy = o.y
    pendingFly = { card, dir }
    timer = setTimeout(() => finalize(card, dir), FLY_MS)
  }

  function finalize(card: ChannelReport, dir: SwipeDir) {
    clearTimeout(timer)
    pendingFly = null
    const hadFocus = !!stageEl?.contains(document.activeElement)
    phase = 'idle'
    dx = 0
    dy = 0
    if (deck.current?.channelId !== card.channelId) return
    dirStack.push(dir)
    announce = `${VERB[dir]}: ${card.title}`
    deck.decide(DECISION_OF[dir]).catch((err: unknown) => {
      console.error(err)
      announce = `저장하지 못했습니다: ${card.title}`
    })
    if (hadFocus) void tick().then(() => topEl()?.focus())
  }

  async function undo() {
    if (!deck.canUndo || undoing || detail) return
    settle()
    undoing = true
    const dir = dirStack.pop() ?? null
    entering = { dir, prevTop: deck.current?.channelId ?? null }
    phase = reduced() ? 'idle' : 'enter-start'
    let back: ChannelReport | null = null
    try {
      back = await deck.undo()
    } catch (err) {
      console.error(err)
    }
    undoing = false
    if (!back) {
      entering = null
      phase = 'idle'
      if (dir) dirStack.push(dir)
      announce = '되돌리지 못했습니다'
      return
    }
    announce = `되돌림: ${back.title}`
    await tick()
    topEl()?.focus({ preventScroll: true })
    if (phase !== 'enter-start') {
      entering = null
      return
    }
    // Two frames so the off-screen start position is painted before transitioning in.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (phase !== 'enter-start') return
        phase = 'enter'
        timer = setTimeout(() => {
          if (phase === 'enter') phase = 'idle'
          entering = null
        }, ENTER_MS)
      }),
    )
  }

  // ---- pointer gestures ---------------------------------------------------------------------

  interface Track {
    id: number
    x: number
    y: number
    lastX: number
    lastY: number
    lastT: number
    vx: number
    vy: number
    dragging: boolean
  }
  let ptr: Track | null = null
  let suppressClick = false

  function onpointerdown(e: PointerEvent) {
    if (ptr || detail || undoing) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (phase === 'fly' || phase === 'enter-start' || phase === 'enter') return
    suppressClick = false
    const el = e.currentTarget as HTMLElement
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic/inactive pointer (e.g. tests): dragging still works while over the card.
    }
    ptr = {
      id: e.pointerId,
      x: e.clientX - dx,
      y: e.clientY - dy,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: e.timeStamp,
      vx: 0,
      vy: 0,
      dragging: phase === 'return',
    }
    if (ptr.dragging) phase = 'drag'
  }

  function onpointermove(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    const mx = e.clientX - p.x
    const my = e.clientY - p.y
    if (!p.dragging) {
      if (!isDrag(mx, my)) return
      p.dragging = true
      measure()
      phase = 'drag'
    }
    const dt = e.timeStamp - p.lastT
    if (dt > 0) {
      p.vx = 0.7 * ((e.clientX - p.lastX) / dt) + 0.3 * p.vx
      p.vy = 0.7 * ((e.clientY - p.lastY) / dt) + 0.3 * p.vy
    }
    p.lastX = e.clientX
    p.lastY = e.clientY
    p.lastT = e.timeStamp
    dx = mx
    dy = my
  }

  function springBack() {
    phase = 'return'
    dx = 0
    dy = 0
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (phase === 'return') phase = 'idle'
    }, RETURN_MS)
  }

  function onpointerup(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (!p.dragging) return // a tap: the click handler opens the detail
    suppressClick = true
    const stale = e.timeStamp - p.lastT > 80
    const dir = resolveSwipe(dx, dy, size.width, size.height, stale ? 0 : p.vx, stale ? 0 : p.vy)
    if (dir) commit(dir)
    else springBack()
  }

  function onpointercancel(e: PointerEvent) {
    const p = ptr
    if (!p || e.pointerId !== p.id) return
    ptr = null
    if (p.dragging) springBack()
  }

  function onclick() {
    if (suppressClick) {
      suppressClick = false
      return
    }
    if (phase === 'idle' || phase === 'return') openDetail()
  }

  function openDetail() {
    if (deck.current && !undoing) detail = deck.current
  }

  // ---- keyboard -----------------------------------------------------------------------------

  function isTyping(t: EventTarget | null): boolean {
    if (!(t instanceof HTMLElement)) return false
    return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
  }

  function onkeydown(e: KeyboardEvent) {
    if (detail || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    if (isTyping(e.target)) return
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
    if ((e.key === 'Enter' || e.key === ' ') && !onControl) {
      e.preventDefault()
      openDetail()
    }
  }

  const pctDone = $derived(counts.total > 0 ? (counts.decided / counts.total) * 100 : 0)
</script>

<svelte:window {onkeydown} />

<section class="deck" aria-label="카드 덱">
  <header class="bar">
    <div class="progress">
      <p class="fraction">
        <b>{count(counts.decided)}</b> / {count(counts.total)}
      </p>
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
    </div>
    <ul class="tally" aria-label="결정 현황">
      <li class="keep" aria-label="keep {counts.keep}개">✓ {count(counts.keep)}</li>
      <li class="unsub" aria-label="취소 {counts.unsub}개">✕ {count(counts.unsub)}</li>
      <li class="skip" aria-label="나중에 {counts.skip}개">↑ {count(counts.skip)}</li>
    </ul>
    {#if onsettings}
      <button class="icon-btn" type="button" aria-label="설정" onclick={() => onsettings?.()}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2" />
          <path
            d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </button>
    {/if}
  </header>

  <div class="main">
    <div class="stage" bind:this={stageEl}>
      {#each stack as c, i (c.channelId)}
        {@const top = i === 0}
        {@const st = top ? topStyle(c.channelId) : null}
        {@const info = extra?.(c.channelId)}
        <!-- Enter/Space on the focused card is handled by the window keydown listener. -->
        <div
          class="slot"
          class:top
          data-top={top ? '' : undefined}
          role="button"
          tabindex={top ? 0 : -1}
          aria-haspopup={top ? 'dialog' : undefined}
          aria-describedby={top ? 'deck-hint' : undefined}
          aria-hidden={top ? undefined : 'true'}
          inert={!top}
          style:z-index={10 - i}
          style:transform={st ? st.transform : behindTransform(i)}
          style:transition={st
            ? st.transition
            : phase === 'drag'
              ? 'none'
              : 'transform 240ms ease-out'}
          style:opacity={st ? st.opacity : undefined}
          onpointerdown={top ? onpointerdown : undefined}
          onpointermove={top ? onpointermove : undefined}
          onpointerup={top ? onpointerup : undefined}
          onpointercancel={top ? onpointercancel : undefined}
          onlostpointercapture={top ? onpointercancel : undefined}
          onclick={top ? onclick : undefined}
        >
          <Card
            report={c}
            {now}
            thumbnailUrl={info?.thumbnailUrl}
            subscriberCount={apiKeyPresent ? info?.subscriberCount : undefined}
          />
          {#if top}
            <span class="stamp keep" style:opacity={stamps.right} aria-hidden="true">KEEP</span>
            <span class="stamp unsub" style:opacity={stamps.left} aria-hidden="true">UNSUB</span>
            <span class="stamp skip" style:opacity={stamps.up} aria-hidden="true">나중에</span>
          {/if}
        </div>
      {/each}
    </div>

    <button
      class="act unsub"
      type="button"
      aria-label="구독 취소 (왼쪽 화살표)"
      disabled={!deck.current}
      onclick={() => commit('left')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
      <span class="cap">취소</span>
    </button>
    <button
      class="act undo"
      type="button"
      aria-label="되돌리기 (Z)"
      disabled={!deck.canUndo}
      onclick={() => void undo()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 14L4 9l5-5" />
        <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
      </svg>
      <span class="cap">되돌리기</span>
    </button>
    <button
      class="act skip"
      type="button"
      aria-label="나중에 (위쪽 화살표)"
      disabled={!deck.current}
      onclick={() => commit('up')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20V5M5 11l7-7 7 7" />
      </svg>
      <span class="cap">나중에</span>
    </button>
    <button
      class="act keep"
      type="button"
      aria-label="keep (오른쪽 화살표)"
      disabled={!deck.current}
      onclick={() => commit('right')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 12.5l5 5L20 6.5" />
      </svg>
      <span class="cap">keep</span>
    </button>
  </div>

  <p id="deck-hint" class="sr-only">
    누르면 상세 보기. 오른쪽으로 밀면 keep, 왼쪽은 구독 취소, 위는 나중에. 키보드: 왼쪽·오른쪽·위
    화살표, Z로 되돌리기.
  </p>
  <p class="sr-only" role="status" aria-live="polite">{announce}</p>
</section>

{#if detail}
  <CardDetail report={detail} {now} onclose={() => (detail = null)} />
{/if}

<style>
  .deck {
    --peek: 28px;
    box-sizing: border-box;
    height: 100vh;
    height: 100dvh;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    overflow: clip;
    padding: 0 max(0.75rem, env(safe-area-inset-right)) env(safe-area-inset-bottom)
      max(0.75rem, env(safe-area-inset-left));
    color: var(--fg, CanvasText);
  }

  /* ---- top bar ---- */
  .bar {
    display: flex;
    align-items: center;
    gap: 1rem;
    width: min(100%, 960px);
    margin: 0 auto;
    padding: max(0.6rem, env(safe-area-inset-top)) 0 0.6rem;
  }
  .progress {
    flex: 1;
    min-width: 0;
  }
  .fraction {
    margin: 0 0 0.3rem;
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
    color: var(--muted, GrayText);
  }
  .fraction b {
    color: var(--fg, CanvasText);
    font-size: 1.125rem;
  }
  .track {
    height: 4px;
    border-radius: 999px;
    background: var(--surface-2, rgb(128 128 128 / 0.2));
    overflow: hidden;
  }
  .fill {
    height: 100%;
    background: var(--accent, Highlight);
    transition: width 240ms ease-out;
  }
  .tally {
    display: flex;
    gap: 0.75rem;
    margin: 0;
    padding: 0;
    list-style: none;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .tally .keep {
    color: var(--keep, green);
  }
  .tally .unsub {
    color: var(--unsub, red);
  }
  .tally .skip {
    color: var(--skip, orange);
    font-size: 0.8125rem;
    font-weight: 500;
    align-self: center;
  }
  .icon-btn {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--muted, GrayText);
  }

  /* ---- main area: stage + buttons (portrait: buttons in a row below) ---- */
  .main {
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(4, auto);
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-areas:
      'stage stage stage stage'
      'unsub undo skip keep';
    justify-content: center;
    align-items: center;
    column-gap: clamp(0.75rem, 5vw, 2rem);
    padding-bottom: 0.75rem;
  }
  .stage {
    grid-area: stage;
    position: relative;
    align-self: stretch;
    min-height: 0;
    width: min(440px, calc(100vw - 1.5rem));
    justify-self: center;
    margin-bottom: 0.75rem;
  }

  /* Landscape: unsub/undo on the left, keep/skip on the right, so thumbs reach them. */
  @media (orientation: landscape) and (min-width: 560px) {
    .main {
      grid-template-columns: 1fr auto 1fr;
      grid-template-rows: 1fr 1fr;
      grid-template-areas:
        'unsub stage keep'
        'undo  stage skip';
      column-gap: clamp(1rem, 4vw, 3rem);
      row-gap: 1rem;
    }
    .slot {
      margin: auto 0;
    }
    .stage {
      grid-row: 1 / 3;
      margin-bottom: 0;
      width: min(440px, 56vw);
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
    max-height: 760px;
    /* Sit just above the buttons (portrait); centred beside them in landscape. */
    margin: auto 0 0;
    border-radius: var(--radius, 20px);
    will-change: transform;
    transform-origin: 50% 100%;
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
  .slot:focus-visible {
    outline: 3px solid var(--accent, Highlight);
    outline-offset: 4px;
  }

  .stamp {
    position: absolute;
    top: 1.5rem;
    padding: 0.2rem 0.75rem;
    border: 4px solid currentColor;
    border-radius: 10px;
    font-size: clamp(1.5rem, 5vw, 2.25rem);
    font-weight: 800;
    letter-spacing: 0.06em;
    background: color-mix(in srgb, var(--surface, Canvas) 70%, transparent);
    pointer-events: none;
    opacity: 0;
  }
  .stamp.keep {
    left: 1.25rem;
    color: var(--keep, green);
    transform: rotate(-14deg);
  }
  .stamp.unsub {
    right: 1.25rem;
    color: var(--unsub, red);
    transform: rotate(14deg);
  }
  .stamp.skip {
    top: auto;
    bottom: 30%;
    left: 50%;
    color: var(--skip, orange);
    transform: translateX(-50%) rotate(-4deg);
  }

  /* ---- action buttons ---- */
  .act {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted, GrayText);
    cursor: pointer;
    font-size: 0.75rem;
  }
  .act svg {
    box-sizing: border-box;
    width: 56px;
    height: 56px;
    padding: 15px;
    border-radius: 50%;
    background: var(--surface, Canvas);
    border: 1px solid var(--border, rgb(128 128 128 / 0.3));
    box-shadow: var(--shadow, 0 2px 8px rgb(0 0 0 / 0.15));
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform 120ms ease-out;
  }
  .act.unsub svg,
  .act.keep svg {
    width: 68px;
    height: 68px;
    padding: 18px;
    stroke-width: 2.8;
  }
  .act.unsub {
    grid-area: unsub;
    color: var(--unsub, red);
  }
  .act.undo {
    grid-area: undo;
  }
  .act.skip {
    grid-area: skip;
    color: var(--skip, orange);
  }
  .act.keep {
    grid-area: keep;
    color: var(--keep, green);
  }
  .act:active:not(:disabled) svg {
    transform: scale(0.92);
  }
  .act:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .act:focus-visible {
    outline: none;
  }
  .act:focus-visible svg {
    outline: 3px solid var(--accent, Highlight);
    outline-offset: 3px;
  }
  .cap {
    color: var(--muted, GrayText);
  }

  /* Short viewports (phone landscape): tighter chrome. */
  @media (max-height: 480px) {
    .deck {
      --peek: 16px;
    }
    .bar {
      padding-block: 0.3rem;
    }
    .fraction {
      margin: 0 0 0.15rem;
    }
    .cap {
      display: none;
    }
    .act svg,
    .act.unsub svg,
    .act.keep svg {
      width: 56px;
      height: 56px;
      padding: 15px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .slot,
    .fill,
    .act svg {
      transition: none !important;
    }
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
