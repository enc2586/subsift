<script lang="ts" module>
  export type CherryFace = 'base' | 'happy' | 'wave' | 'surprised' | 'proud'
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { reduced } from '$lib/motion'

  /**
   * 체리, the mascot: a sieve with a face (docs/DESIGN.md "체리"). Circles, half circles and rounded
   * rectangles on a 120 grid. The face is a data attribute and CSS shows the matching parts, so a
   * change is instant. The only loop is one blink every 5 to 7 seconds while on screen, and only
   * with `blinking`. `wave()` swings one hand ±20° three times (구독 취소); the pose follows `face`.
   *
   * The svg overflows its box a little to the right (the handle): the rim spans 10% to 90%.
   */
  let {
    size = 96,
    face = 'base',
    blinking = false,
    label = '',
    class: className = '',
  }: {
    size?: number
    face?: CherryFace
    /** Blink now and then while visible (first screen and result only). */
    blinking?: boolean
    /** A name for screen readers; empty means decorative. */
    label?: string
    class?: string
  } = $props()

  // One mesh pattern per mascot: the pattern id must be unique in the document.
  const uid = $props.id()
  let svg = $state<SVGSVGElement>()
  let eyes = $state<SVGGElement>()
  let hand = $state<SVGGElement>()

  const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)'

  /** One blink: the eyes squash to 10% and back in 140ms. */
  export function blink() {
    if (!eyes || reduced()) return
    eyes.animate(
      [
        { transform: 'scaleY(1)' },
        { transform: 'scaleY(0.1)', offset: 0.5 },
        { transform: 'scaleY(1)' },
      ],
      { duration: 140, easing: EASE_IN_OUT },
    )
  }

  /** 손 흔들기: one hand swings ±20° three times. Resolves when done. */
  export function wave(): Promise<void> {
    if (!hand || reduced()) return Promise.resolve()
    const a = (deg: number) => ({ transform: `rotate(${deg}deg)`, easing: EASE_IN_OUT })
    return hand
      .animate([a(0), a(-20), a(20), a(-20), a(20), a(-20), a(20), a(0)], {
        duration: 140 * 7,
      })
      .finished.then(() => {})
  }

  onMount(() => {
    if (!blinking || !svg) return
    let timer = 0
    let visible = false
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
    })
    io.observe(svg)
    const next = () => {
      timer = window.setTimeout(
        () => {
          if (visible && face !== 'happy' && face !== 'proud') blink()
          next()
        },
        5000 + Math.random() * 2000,
      )
    }
    next()
    return () => {
      clearTimeout(timer)
      io.disconnect()
    }
  })
</script>

<svg
  bind:this={svg}
  class={['cherry', className]}
  data-face={face}
  width={size}
  height={size}
  viewBox="0 0 120 120"
  role={label ? 'img' : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : 'true'}
  focusable="false"
>
  <defs>
    <pattern id="{uid}-dots" patternUnits="userSpaceOnUse" width="8" height="8">
      <circle class="c-dot" cx="4" cy="4" r="1.4" />
    </pattern>
  </defs>
  <g class="c-body">
    <rect
      class="c-lipfill"
      x="90"
      y="53"
      width="34"
      height="14"
      rx="7"
      transform="translate(0 4) rotate(18 60 60)"
    />
    <rect
      class="c-rimfill"
      x="90"
      y="53"
      width="34"
      height="14"
      rx="7"
      transform="rotate(18 60 60)"
    />
    <circle class="c-lipfill" cx="60" cy="64" r="48" />
    <circle class="c-rimfill" cx="60" cy="60" r="48" />
    <circle class="c-mesh" cx="60" cy="60" r="38" />
    <circle cx="60" cy="60" r="38" fill="url(#{uid}-dots)" />
    <g class="c-cheeks">
      <ellipse class="c-cheek" cx="34" cy="70" rx="6" ry="3.5" />
      <ellipse class="c-cheek" cx="86" cy="70" rx="6" ry="3.5" />
    </g>
    <g bind:this={eyes} class="e-open" data-on="base wave surprised">
      <ellipse class="c-white" cx="45" cy="56" rx="10" ry="12" />
      <ellipse class="c-white" cx="75" cy="56" rx="10" ry="12" />
      <circle class="c-pupil" cx="46" cy="58" r="5.5" />
      <circle class="c-pupil" cx="76" cy="58" r="5.5" />
      <circle class="c-white" cx="44.2" cy="55.8" r="1.8" />
      <circle class="c-white" cx="74.2" cy="55.8" r="1.8" />
    </g>
    <g class="c-line" data-on="happy">
      <path d="M37.5 59 Q45 49 52.5 59" />
      <path d="M67.5 59 Q75 49 82.5 59" />
    </g>
    <g class="c-line" data-on="proud">
      <path d="M37.5 55 Q45 62.5 52.5 55" />
      <path d="M67.5 55 Q75 62.5 82.5 55" />
    </g>
    <path class="c-line" data-on="base wave" d="M53 70 Q60 77 67 70" />
    <g data-on="happy">
      <path class="c-mouth" d="M50.5 68 H69.5 A9.5 9.5 0 0 1 50.5 68 Z" />
      <path class="c-tongue" d="M54 75 Q60 70.5 66 75 A9.5 9.5 0 0 1 54 75 Z" />
    </g>
    <ellipse class="c-mouth" data-on="surprised" cx="60" cy="73" rx="4.5" ry="5.5" />
    <path class="c-line" data-on="proud" d="M49.5 68 Q60 80 70.5 68" />
  </g>
  <g bind:this={hand} class="h-wave" data-on="wave">
    <circle class="c-lipfill" cx="105" cy="34" r="7" />
    <circle class="c-rimfill" cx="105" cy="31" r="7" />
  </g>
  <g class="h-up" data-on="proud">
    <circle class="c-lipfill" cx="16" cy="25" r="7" />
    <circle class="c-rimfill" cx="16" cy="22" r="7" />
    <circle class="c-lipfill" cx="104" cy="25" r="7" />
    <circle class="c-rimfill" cx="104" cy="22" r="7" />
  </g>
</svg>

<style>
  .cherry {
    overflow: visible;
  }
  .cherry :global(.c-rimfill) {
    fill: var(--blue);
  }
  .cherry :global(.c-lipfill) {
    fill: var(--blue-lip);
  }
  .cherry :global(.c-mesh) {
    fill: var(--blue-soft);
  }
  .cherry :global(.c-dot) {
    fill: var(--mesh-dot);
  }
  .cherry :global(.c-cheek),
  .cherry :global(.c-tongue) {
    fill: var(--cheek);
  }
  .cherry :global(.c-white) {
    fill: #fff;
  }
  /* The eyes sit on white in both themes, so the pupil stays dark. */
  .cherry :global(.c-pupil) {
    fill: #1b2430;
  }
  .cherry :global(.c-line) {
    fill: none;
    stroke: var(--ink);
    stroke-width: 3.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .cherry :global(.c-mouth) {
    fill: light-dark(#1b2430, #0a1015);
    stroke: light-dark(transparent, var(--ink));
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .cherry [data-on] {
    display: none;
  }
  .cherry[data-face='base'] [data-on~='base'],
  .cherry[data-face='happy'] [data-on~='happy'],
  .cherry[data-face='wave'] [data-on~='wave'],
  .cherry[data-face='surprised'] [data-on~='surprised'],
  .cherry[data-face='proud'] [data-on~='proud'] {
    display: inline;
  }
  .e-open {
    transform-box: fill-box;
    transform-origin: center;
  }
  .h-wave {
    transform-box: view-box;
    transform-origin: 96px 46px;
  }
</style>
