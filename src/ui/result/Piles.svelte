<script lang="ts">
  /**
   * The stage of the result screen (docs/DESIGN.md "정리 결과"): 체리 holds a heap of channel
   * profiles in her sieve and shakes it. The ones with a red rim (구독 취소) fall through, hide
   * behind her, and hop into the red tray below; the ones with a green rim (유지) hop once and
   * settle in the gaps. Then the numbers count up and 체리 looks proud.
   *
   * Everything is placed on one 350 × 416 grid (positions copied from design/a/board.js) and only
   * `translate`, `transform` and `opacity` move. `replay()` plays it again. Reduced motion: no
   * shaking or falling; the profiles fade into place, only 체리's face changes.
   * The scene shows at most 4 red and 6 green profiles; the counts are the real ones and follow
   * later changes on the `pop` spring.
   */
  import { onMount, tick, untrack } from 'svelte'
  import { Button } from '$ui/primitives/button'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { t } from '../../lib/i18n.svelte'
  import { kick, play, reduced } from '../../lib/motion'
  import { SPRINGS } from '../../lib/spring'
  import { kickVelocity } from '../../lib/spring-css'
  import type { SpringName } from '../../lib/spring'
  import type { ChannelReport } from '../../lib/types'
  import Cherry from '../Cherry.svelte'
  import type { CherryFace } from '../Cherry.svelte'
  import Icon from '../Icon.svelte'
  import Roll from '../Roll.svelte'
  import Avatar from '../unsub/Avatar.svelte'
  import YouTubeAttribution from '../YouTubeAttribution.svelte'
  import { glide, put } from './motion'
  import type { Point } from './motion'

  let {
    keep,
    unsub,
    remaining,
    red,
    green,
    oncontinue,
  }: {
    keep: number
    unsub: number
    /** Cards still in the deck (skipped ones included). */
    remaining: number
    /** Channels picked for unsubscribing, in deck order (the scene shows the first four). */
    red: ChannelReport[]
    /** Channels kept, in deck order (the scene shows the first six). */
    green: ChannelReport[]
    oncontinue: () => void
  } = $props()

  const W = 350
  const H = 416
  const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)'

  // Geometry in scene px. 체리 is 160px at (95,150): rim centre (175,230), radius 64.
  // The heap sits in the bowl as a 4-3-2-1 pyramid of 40px profiles.
  const HEAP: Point[] = [
    [121, 176],
    [157, 158],
    [193, 158],
    [229, 176],
    [139, 132],
    [175, 124],
    [211, 132],
    [157, 94],
    [193, 94],
    [175, 58],
  ]
  // Red rims sit where a straight drop stays hidden behind the rim, left to right so they never
  // cross on the way to the tray; FALL_DELAY drops the lowest first, 70ms apart.
  const FALL_SLOTS = [4, 1, 8, 6]
  const FALL_DELAY = [70, 0, 210, 140]
  const BELOW = 318 // just under 체리, where a dropped profile comes out
  const TRAY: Point[] = [0, 1, 2, 3].map((k) => [44 + k * 50, 372])
  // Green rims and where each settles once the holes open.
  const STAY_SLOTS = [0, 2, 3, 5, 7, 9]
  const KEEP_PILE: Point[] = [
    [137, 165],
    [175, 156],
    [213, 165],
    [194, 128],
    [156, 128],
    [175, 92],
  ]
  // Paint order: the bottom row behind 체리's hands, the upper rows above the row under them.
  const KEEP_Z = [2, 2, 2, 3, 3, 5]

  type Piece = { ch: ChannelReport; kind: 'u' | 'k'; n: number }
  const castOf = (): Piece[] => [
    ...red.slice(0, 4).map((ch, n): Piece => ({ ch, kind: 'u', n })),
    ...green.slice(0, 6).map((ch, n): Piece => ({ ch, kind: 'k', n })),
  ]
  const startOf = (p: Piece): Point => HEAP[(p.kind === 'u' ? FALL_SLOTS : STAY_SLOTS)[p.n]]
  const endOf = (p: Piece): Point => (p.kind === 'u' ? TRAY : KEEP_PILE)[p.n]

  let cast = $state.raw<Piece[]>([])
  const fromYouTube = $derived(channelInfo.hasPicture([...red, ...green].map((c) => c.channelId)))
  let ready = $state(false)
  let face = $state<CherryFace>('proud')
  let shownU = $state(untrack(() => unsub))
  let shownK = $state(untrack(() => keep))
  let settled = $state(true)
  let rollSpring = $state<SpringName>('count')
  const outer = $state<HTMLElement[]>([])
  const inner = $state<HTMLElement[]>([])
  const body = $state<HTMLElement[]>([])
  let box = $state<HTMLElement>()
  let avail = $state(W)
  const fit = $derived(Math.min(1, avail / W))

  let token = 0
  let lastKeep = untrack(() => keep)
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  function placeStart() {
    cast.forEach((p, i) => {
      const [x, y] = startOf(p)
      put(outer[i], 'x', x)
      put(inner[i], 'y', y)
    })
  }
  function placeEnd() {
    cast.forEach((p, i) => {
      const [x, y] = endOf(p)
      put(outer[i], 'x', x)
      put(inner[i], 'y', y)
    })
  }

  /** The whole scene, from the heap to the proud face. A newer call stops an older one. */
  export async function replay() {
    const mine = ++token
    const live = () => mine === token
    settled = false
    rollSpring = 'count'
    shownU = 0
    shownK = 0
    face = 'base'
    ready = false
    box?.getAnimations().forEach((a) => a.cancel())
    if (box) box.style.translate = ''
    cast = castOf()
    await tick()
    if (!live()) return
    for (const el of body) el?.getAnimations().forEach((a) => a.cancel())
    placeStart()
    ready = true

    if (reduced()) {
      // No shaking or falling: the profiles fade into place and only the face changes.
      await wait(200)
      if (!live()) return
      placeEnd()
      for (const el of outer) if (el) play(el, [{ opacity: 0 }, { opacity: 1 }], 'sheet')
      shownU = unsub
      shownK = keep
      face = 'proud'
      lastKeep = keep
      settled = true
      rollSpring = 'pop'
      return
    }

    await wait(420)
    if (!live()) return
    // 1. 체리 shakes the sieve three times, ±8°, 120ms a swing; the heap jiggles along.
    const swing = [0, 8, -8, 8, -8, 8, 0].map((d) => ({
      transform: `rotate(${d}deg)`,
      easing: EASE_IN_OUT,
    }))
    box?.animate(swing, { duration: 120 * 6 })
    const jiggle = [0, 5, -5, 5, -5, 5, 0].map((d) => ({
      translate: `${d}px 0`,
      easing: EASE_IN_OUT,
    }))
    for (const el of body) el?.animate(jiggle, { duration: 120 * 6 })
    await wait(120 * 6)
    if (!live()) return

    // 2. Red rims drop straight through, hidden behind 체리, then hop into the tray (70ms apart).
    cast.forEach((p, i) => {
      if (p.kind !== 'u') return
      const [sx, sy] = startOf(p)
      const [tx, ty] = endOf(p)
      setTimeout(() => {
        if (!live()) return
        glide(inner[i], 'y', sy, BELOW, 'fly', { speed: 1200 })
        setTimeout(() => {
          if (!live()) return
          glide(outer[i], 'x', sx, tx, 'hop')
          glide(inner[i], 'y', BELOW, ty, 'hop')
        }, 200)
      }, FALL_DELAY[p.n])
    })

    // 3. Green rims hop once and settle into the gaps.
    await wait(160)
    if (!live()) return
    const up = -kickVelocity(SPRINGS.hop, 16)
    cast.forEach((p, i) => {
      if (p.kind !== 'k') return
      const [sx, sy] = startOf(p)
      const [tx, ty] = endOf(p)
      setTimeout(() => {
        if (!live()) return
        glide(outer[i], 'x', sx, tx, 'hop')
        glide(inner[i], 'y', sy, ty, 'hop', { speed: up })
      }, p.n * 40)
    })

    // 4. The numbers count up, red first.
    await wait(260)
    if (!live()) return
    shownU = unsub
    await wait(160)
    if (!live()) return
    shownK = keep
    await wait(560)
    if (!live()) return

    // 5. A proud face and one hop.
    face = 'proud'
    lastKeep = keep
    settled = true
    rollSpring = 'pop'
    const el = box
    if (el) {
      void kick('hop', 10, (v) => (el.style.translate = `0 ${-v}px`)).then(() => {
        el.style.translate = ''
      })
    }
  }

  onMount(() => {
    void replay()
    return () => {
      token++
    }
  })

  // After the scene has played, the numbers follow decisions changed in the list below. Keeping
  // one more makes 체리 look surprised for a moment.
  $effect(() => {
    const u = unsub
    const k = keep
    if (!settled) return
    shownU = u
    shownK = k
    if (k > lastKeep && untrack(() => face) === 'proud') {
      face = 'surprised'
      setTimeout(() => {
        if (face === 'surprised') face = 'proud'
      }, 900)
    }
    lastKeep = k
  })
</script>

<section class="piles" aria-label={t('result.pilesLabel', { unsub, keep })}>
  <!-- Outside the aria-hidden scene so it stays a real link; it sits in the empty corner opposite
       the 유지 count, on its line (the scene is scaled by `fit`; the icon is not, so it stays 12px). -->
  {#if fromYouTube}
    <span class="source" style:top="{40 * fit}px"><YouTubeAttribution /></span>
  {/if}
  <div class="fit" bind:clientWidth={avail} style:height="{H * fit}px" aria-hidden="true">
    <div class="stage" style:scale={fit} class:ready>
      <p class="label k">
        {t('verdict.keep')}
        <b class="tnum font-display text-44"><Roll value={shownK} spring={rollSpring} /></b>
      </p>
      <div class="tray">
        <p class="label u">
          {t('verdict.unsub')}
          <b class="tnum font-display text-44"><Roll value={shownU} spring={rollSpring} /></b>
        </p>
      </div>
      <div class="cherry" bind:this={box}>
        <Cherry size={160} {face} blinking />
      </div>
      {#each cast as p, i (p.kind + p.ch.channelId)}
        <span class="piece" bind:this={outer[i]} style:z-index={p.kind === 'k' ? KEEP_Z[p.n] : 2}>
          <span class="piece" bind:this={inner[i]}>
            <span class="piece" bind:this={body[i]}>
              <Avatar
                id={p.ch.channelId}
                title={p.ch.title}
                src={channelInfo.get(p.ch.channelId)?.thumbnailUrl}
                size="2.5rem"
                class="sieve-av {p.kind === 'u' ? 'rim-u' : 'rim-k'}"
              />
            </span>
          </span>
        </span>
      {/each}
    </div>
  </div>
  {#if remaining > 0}
    <p class="left">
      <Icon name="clock" size={16} class="text-yellow-ink" />{t('result.remaining', {
        n: remaining,
      })}
    </p>
    <Button block onclick={oncontinue}>{t('result.continue')}</Button>
  {/if}
</section>

<style>
  .piles {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .fit {
    position: relative;
  }
  .source {
    position: absolute;
    right: 0;
    z-index: 3;
  }
  .stage {
    position: relative;
    width: 350px;
    height: 416px;
    margin-inline: auto;
    transform-origin: 0 0;
    visibility: hidden;
  }
  .stage.ready {
    visibility: visible;
  }
  .cherry {
    position: absolute;
    z-index: 4;
    top: 150px;
    left: 95px;
    width: 160px;
    height: 160px;
    transform-origin: 50% 70%;
  }
  .cherry :global(.cherry) {
    display: block;
    overflow: visible;
  }
  /* Three nested layers: x, y, and the jiggle each have their own `translate`. */
  .piece {
    position: absolute;
    top: 0;
    left: 0;
    will-change: translate;
  }
  .piece .piece .piece {
    top: -20px;
    left: -20px;
  }
  :global(.sieve-av.rim-u) {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 5px var(--red);
  }
  :global(.sieve-av.rim-k) {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 5px var(--green);
  }
  .label {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 800;
    line-height: var(--leading-compact);
  }
  .label b {
    display: block;
    font-weight: 400;
    line-height: var(--leading-tight);
  }
  .label.k {
    position: absolute;
    top: 40px;
    left: 0;
    color: var(--green-ink);
  }
  .tray {
    position: absolute;
    z-index: 1;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    height: 88px;
    padding: 0 var(--space-5);
    border: 2px solid color-mix(in srgb, var(--red) 45%, transparent);
    border-radius: var(--radius-xl);
    background: var(--red-soft);
  }
  .label.u {
    color: var(--red-ink);
    text-align: right;
  }
  .left {
    margin: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-1);
    color: var(--ink-2);
    font-weight: 700;
  }
</style>
