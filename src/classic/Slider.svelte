<script lang="ts">
  /**
   * A thick slider in the style of iOS Control Center: the bar fills as the value grows. Dragging
   * moves the value relative to where the finger went down, so touching it alone changes nothing.
   * Past either end the bar stretches with rubber-band resistance and springs back on release.
   * A mark above the bar points at one value (the default); tapping its label returns to it.
   */
  import { buzz } from '../lib/haptics'
  import { rubberband, SHEET, advance } from '../lib/spring'
  import type { SpringState } from '../lib/spring'

  let {
    value = $bindable(),
    min,
    max,
    step = 1,
    detent = step,
    mark,
    markLabel,
    label,
    valuetext,
    haptics = true,
  }: {
    value: number
    min: number
    max: number
    step?: number
    /** A light pulse each time the value crosses a multiple of this. */
    detent?: number
    mark: number
    markLabel: string
    label: string
    valuetext?: string
    /** Pulse at detents, at the mark and at the ends. */
    haptics?: boolean
  } = $props()

  /** Finger travel before a press becomes a drag. */
  const SLOP = 4
  /** The value sticks to the mark within this many px. */
  const MAGNET = 8
  /** At most one pulse per this many ms, so a fast drag does not turn into a buzz. */
  const PULSE_GAP = 45

  const pos = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)))
  const snap = (v: number) =>
    Math.min(max, Math.max(min, min + Math.round((v - min) / step) * step))

  let track = $state<HTMLElement | null>(null)
  let pressed = $state(false)
  /** Rubber-band stretch in px: > 0 past the maximum, < 0 past the minimum. */
  let stretch = $state(0)
  let width = $state(1)
  let labelWidth = $state(0)
  let drag: { id: number; x0: number; y0: number; p0: number; live: boolean } | null = null
  let lastPulse = 0
  let raf = 0

  function pulse() {
    if (!haptics) return
    const now = performance.now()
    if (now - lastPulse < PULSE_GAP) return
    lastPulse = now
    buzz()
  }

  /** Sets the value and pulses when it lands on an end or the mark, or crosses a detent. */
  function change(next: number) {
    const prev = value
    if (next === prev) return
    value = next
    const crossed = (x: number) => (prev < x && next >= x) || (prev > x && next <= x)
    const k = (x: number) => (next > prev ? Math.floor(x / detent) : Math.ceil(x / detent))
    if (next === min || next === max || crossed(mark) || k(prev) !== k(next)) pulse()
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || !track) return
    cancelAnimationFrame(raf)
    width = track.getBoundingClientRect().width || 1
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, p0: pos(value), live: false }
    pressed = true
    track.setPointerCapture(e.pointerId)
  }

  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x0
    if (!drag.live) {
      if (Math.abs(dx) < SLOP) return
      drag.live = true
    }
    const raw = drag.p0 + dx / width
    stretch =
      raw > 1
        ? rubberband((raw - 1) * width, width, 0.2)
        : raw < 0
          ? -rubberband(-raw * width, width, 0.2)
          : 0
    const p = Math.min(1, Math.max(0, raw))
    const m = pos(mark)
    const markInRange = mark >= min && mark <= max
    change(markInRange && Math.abs(p - m) * width < MAGNET ? mark : snap(min + p * (max - min)))
  }

  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return
    drag = null
    pressed = false
    settle()
  }

  /** Springs the stretch back to zero, critically damped. */
  function settle() {
    if (stretch === 0) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stretch = 0
      return
    }
    let s: SpringState = { position: stretch, velocity: 0, target: 0 }
    let last = performance.now()
    const frame = (now: number) => {
      const r = advance(s, SHEET, (now - last) / 1000)
      last = now
      s = r.state
      stretch = s.position
      if (!r.done) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
  }

  function key(e: KeyboardEvent) {
    const by: Record<string, number> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: detent,
      PageDown: -detent,
    }
    let next: number | null = null
    if (e.key in by) next = snap(Math.min(max, Math.max(min, value)) + by[e.key]!)
    else if (e.key === 'Home') next = min
    else if (e.key === 'End') next = max
    if (next === null) return
    e.preventDefault()
    change(next)
  }

  $effect(() => () => cancelAnimationFrame(raf))
</script>

<div
  class="slider-box"
  style:--p={pos(value)}
  style:--m={pos(mark)}
  style:--label-half="{labelWidth / 2}px"
>
  <div class="mark-row">
    <button
      bind:offsetWidth={labelWidth}
      type="button"
      class="mark-label tabular-nums"
      class:at-mark={value === mark}
      onclick={() => change(mark)}
    >
      {markLabel}
    </button>
    <span class="mark-pointer" aria-hidden="true"></span>
  </div>
  <div
    bind:this={track}
    class="track"
    class:pressed
    role="slider"
    tabindex="0"
    aria-label={label}
    aria-valuemin={min}
    aria-valuemax={Math.max(max, value)}
    aria-valuenow={value}
    aria-valuetext={valuetext}
    style:scale="{1 + Math.abs(stretch) / width} 1"
    style:transform-origin={stretch < 0 ? 'right center' : 'left center'}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={key}
  >
    <div class="fill"></div>
  </div>
</div>

<style>
  .slider-box {
    position: relative;
  }

  /* The label is centred over the pointer, which is exactly over the value; only near an end does
     it stop at the bar's edge instead. */
  .mark-row {
    position: relative;
    height: 2.25rem;
  }
  .mark-label {
    position: absolute;
    top: 0;
    left: clamp(var(--label-half), var(--m) * 100%, 100% - var(--label-half));
    translate: -50% 0;
    padding-inline: var(--space-1);
    font-size: var(--text-sm);
    line-height: var(--leading-snug);
    font-weight: 550;
    white-space: nowrap;
    color: var(--accent);
  }
  /* 48px hit area */
  .mark-label::after {
    content: '';
    position: absolute;
    inset: calc(var(--space-4) * -1) calc(var(--space-2) * -1) calc(var(--space-2) * -1);
  }
  .mark-label:active {
    opacity: 0.6;
  }
  .mark-label.at-mark {
    color: var(--muted);
  }
  .mark-pointer {
    position: absolute;
    bottom: var(--space-1);
    left: calc(var(--m) * 100%);
    width: 0.625rem;
    height: 0.375rem;
    translate: -50% 0;
    background: var(--muted);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
  }

  .track {
    position: relative;
    height: 2.75rem;
    overflow: hidden;
    border-radius: var(--radius-xl);
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--border);
    cursor: grab;
    touch-action: pan-y;
    user-select: none;
    transition: transform var(--dur) var(--ease-out);
  }
  /* Grows a little the moment it is touched, as in Control Center */
  .track.pressed {
    transform: scaleY(1.08);
    cursor: grabbing;
    transition: none;
  }
  .track:focus-visible {
    outline-offset: 3px;
  }
  .fill {
    width: calc(var(--p) * 100%);
    height: 100%;
    background: var(--accent);
  }
  @media (prefers-reduced-motion: reduce) {
    .track,
    .track.pressed {
      transform: none;
      transition: none;
    }
  }
</style>
