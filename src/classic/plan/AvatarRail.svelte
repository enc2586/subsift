<script lang="ts">
  /**
   * A narrow strip of overlapping channel avatars that drifts sideways in an endless loop, so a
   * group shows what is in it without a carousel. Two copies of the set scroll by exactly one set
   * width, which makes the loop seamless. It only moves when the set is wider than the strip;
   * reduced motion, a hidden tab or an off-screen strip stop it (pauseWhenHidden).
   * Decorative: the group's name and count carry the meaning.
   */
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { hueOf, initial } from '../../lib/format'
  import type { ChannelReport } from '../../lib/types'
  import { pauseWhenHidden, reducedMotion } from '../../ui/onboarding/motion.svelte'

  let { channels, reverse = false }: { channels: ChannelReport[]; reverse?: boolean } = $props()

  /**
   * Avatars per set: at least MIN, and always a few more than the strip can hold, so a big group
   * overflows (and drifts) on any screen without rendering every channel.
   */
  const MIN = 20
  const SPARE = 4
  /** px: avatar size, and the advance per avatar (the rest overlaps the previous one). */
  const SIZE = 36
  const STEP = 24
  /** px per second: slow enough to read faces, not a ticker. */
  const SPEED = 12

  let width = $state(0)
  const failed = new SvelteSet<string>()
  const shown = $derived(channels.slice(0, Math.max(MIN, Math.ceil(width / STEP) + SPARE)))
  const setWidth = $derived(shown.length * STEP)
  const moving = $derived(!reducedMotion.current && width > 0 && setWidth + SIZE - STEP > width)
  const copies = $derived(moving ? [0, 1] : [0])
</script>

<div
  class="rail"
  data-overflow-ok
  class:moving
  bind:clientWidth={width}
  {@attach pauseWhenHidden}
  aria-hidden="true"
>
  <div
    class="track"
    class:reverse
    style:--set="{setWidth}px"
    style:--loop="{Math.max(1, setWidth / SPEED)}s"
  >
    {#each copies as copy (copy)}
      {#each shown as c (c.channelId)}
        {@const thumb = channelInfo.get(c.channelId)?.thumbnailUrl}
        <span class="av" style:--hue={hueOf(c.channelId)}>
          {#if thumb && !failed.has(c.channelId)}
            <img
              src={thumb}
              alt=""
              loading="lazy"
              decoding="async"
              referrerpolicy="no-referrer"
              onerror={() => failed.add(c.channelId)}
            />
          {:else}
            {initial(c.title)}
          {/if}
        </span>
      {/each}
    {/each}
  </div>
</div>

<style>
  .rail {
    overflow: hidden;
    /* Room for the 2px ring so it is not clipped. */
    padding-block: var(--space-half);
    contain: paint;
  }
  /* Faces fade in and out at the ends instead of being cut by a hard edge. */
  .rail.moving {
    mask-image: linear-gradient(
      to right,
      transparent,
      #000 3rem,
      #000 calc(100% - 3rem),
      transparent
    );
  }
  .track {
    display: flex;
    width: max-content;
    /* The last avatar's overlap is not part of the loop distance. */
    padding-inline-end: calc(36px - 24px);
  }
  .moving .track {
    padding-inline-end: 0;
    animation: drift var(--loop) linear infinite;
  }
  .moving .track.reverse {
    animation-direction: reverse;
  }
  @keyframes drift {
    to {
      transform: translate3d(calc(-1 * var(--set)), 0, 0);
    }
  }
  .rail:global([data-paused]) .track {
    animation-play-state: paused;
  }
  @media (hover: hover) {
    .rail:hover .track {
      animation-play-state: paused;
    }
  }
  .av {
    flex: none;
    box-sizing: border-box;
    width: 36px;
    height: 36px;
    margin-inline-end: calc(24px - 36px);
    border-radius: 50%;
    border: 2px solid var(--surface);
    display: grid;
    place-items: center;
    overflow: hidden;
    background: hsl(var(--hue) 12% 46%);
    color: #fff;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: var(--leading-none);
  }
  .av img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
