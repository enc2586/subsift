<script lang="ts">
  /**
   * A still row of overlapping channel profiles that shows what a group holds, with "+N" for the
   * rest. As many as fit the row are drawn, so a big group never renders every channel.
   * Decorative: the group's name and count carry the meaning.
   *
   * Classic: a strip that drifts sideways in an endless loop instead, with no "+N". Two copies of
   * the set scroll by exactly one set width, which makes the loop seamless. It only moves when the
   * set is wider than the strip; reduced motion, a hidden tab or an off-screen strip stop it
   * (pauseWhenHidden).
   */
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { CLASSIC } from '../../lib/design'
  import { l } from '../../lib/i18n.svelte'
  import { avatarColor, hueOf, initial } from '../../lib/format'
  import type { ChannelReport } from '../../lib/types'
  import { pauseWhenHidden, reducedMotion } from '../onboarding/motion.svelte'

  let {
    channels,
    reverse = false,
  }: {
    channels: ChannelReport[]
    /** Classic: drift the other way. */
    reverse?: boolean
  } = $props()

  /** px: profile size, and the advance per profile (the rest overlaps the previous one). */
  const SIZE = CLASSIC ? 36 : 32
  const STEP = 24
  /** px kept free for the "+N" label. */
  const MORE = 48
  /**
   * Classic: profiles per set, at least MIN and always a few more than the strip can hold, so a
   * big group overflows (and drifts) on any screen without rendering every channel.
   */
  const MIN = 20
  const SPARE = 4
  /** Classic: px per second, slow enough to read faces, not a ticker. */
  const SPEED = 12

  let width = $state(0)
  const failed = new SvelteSet<string>()
  const fit = $derived(Math.max(0, Math.floor((width - SIZE) / STEP) + 1))
  const count = $derived(
    CLASSIC
      ? Math.max(MIN, Math.ceil(width / STEP) + SPARE)
      : channels.length <= fit
        ? channels.length
        : Math.max(0, Math.floor((width - MORE - SIZE) / STEP) + 1),
  )
  const shown = $derived(channels.slice(0, count))
  const more = $derived(CLASSIC ? 0 : channels.length - shown.length)
  const setWidth = $derived(shown.length * STEP)
  const moving = $derived(
    CLASSIC && !reducedMotion.current && width > 0 && setWidth + SIZE - STEP > width,
  )
</script>

{#snippet avatars()}
  {#each shown as c (c.channelId)}
    {@const thumb = channelInfo.get(c.channelId)?.thumbnailUrl}
    <span
      class="av"
      style:--av={CLASSIC ? `hsl(${hueOf(c.channelId)} 12% 46%)` : avatarColor(c.channelId)}
    >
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
{/snippet}

<div
  class="rail"
  data-overflow-ok
  class:moving
  bind:clientWidth={width}
  {@attach CLASSIC && pauseWhenHidden}
  aria-hidden="true"
>
  {#if CLASSIC}
    <div
      class="track"
      class:reverse
      style:--set="{setWidth}px"
      style:--loop="{Math.max(1, setWidth / SPEED)}s"
    >
      {@render avatars()}
      {#if moving}{@render avatars()}{/if}
    </div>
  {:else}
    {@render avatars()}
    {#if more > 0}<span class="more tnum">+{l().num(more)}</span>{/if}
  {/if}
</div>

<style>
  .rail {
    display: flex;
    align-items: center;
    min-height: 2.25rem;
    /* Room for the 2px ring. */
    padding-block: var(--space-half);
  }
  .av {
    flex: none;
    box-sizing: border-box;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    overflow: hidden;
    border-radius: 50%;
    background: var(--av, var(--av-7));
    box-shadow: 0 0 0 2px var(--surface);
    color: #fff;
    font-family: var(--font-display);
    font-size: var(--text-md);
    line-height: var(--leading-none);
  }
  .av + .av {
    margin-inline-start: calc(var(--space-2) * -1);
  }
  .av img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .more {
    margin-inline-start: var(--space-3);
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-compact);
  }

  /* Classic design: the drifting strip */
  :global([data-design='classic']) .rail {
    display: block;
    min-height: 0;
    overflow: hidden;
    contain: paint;
  }
  /* Faces fade in and out at the ends instead of being cut by a hard edge. */
  :global([data-design='classic']) .rail.moving {
    mask-image: linear-gradient(
      to right,
      transparent,
      #000 3rem,
      #000 calc(100% - 3rem),
      transparent
    );
  }
  :global([data-design='classic']) .track {
    display: flex;
    width: max-content;
    /* The last profile's overlap is not part of the loop distance. */
    padding-inline-end: calc(36px - 24px);
  }
  :global([data-design='classic']) .moving .track {
    padding-inline-end: 0;
    animation: drift var(--loop) linear infinite;
  }
  :global([data-design='classic']) .moving .track.reverse {
    animation-direction: reverse;
  }
  @keyframes drift {
    to {
      transform: translate3d(calc(-1 * var(--set)), 0, 0);
    }
  }
  :global([data-design='classic']) .rail:global([data-paused]) .track {
    animation-play-state: paused;
  }
  @media (hover: hover) {
    :global([data-design='classic']) .rail:hover .track {
      animation-play-state: paused;
    }
  }
  :global([data-design='classic']) .av {
    width: 36px;
    height: 36px;
    margin-inline-end: calc(24px - 36px);
    border: 2px solid var(--surface);
    box-shadow: none;
    font-family: inherit;
    font-weight: 600;
  }
  :global([data-design='classic']) .av + .av {
    margin-inline-start: 0;
  }
</style>
