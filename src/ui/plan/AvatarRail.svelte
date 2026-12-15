<script lang="ts">
  /**
   * A still row of overlapping channel profiles that shows what a group holds, with "+N" for the
   * rest. As many as fit the row are drawn, so a big group never renders every channel.
   * Decorative: the group's name and count carry the meaning.
   */
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { l } from '../../lib/i18n.svelte'
  import { avatarColor, initial } from '../../lib/format'
  import type { ChannelReport } from '../../lib/types'

  let { channels }: { channels: ChannelReport[] } = $props()

  /** px: profile size, and the advance per profile (the rest overlaps the previous one). */
  const SIZE = 32
  const STEP = 24
  /** px kept free for the "+N" label. */
  const MORE = 48

  let width = $state(0)
  const failed = new SvelteSet<string>()
  const fit = $derived(Math.max(0, Math.floor((width - SIZE) / STEP) + 1))
  const count = $derived(
    channels.length <= fit
      ? channels.length
      : Math.max(0, Math.floor((width - MORE - SIZE) / STEP) + 1),
  )
  const shown = $derived(channels.slice(0, count))
  const more = $derived(channels.length - shown.length)
</script>

<div class="rail" data-overflow-ok bind:clientWidth={width} aria-hidden="true">
  {#each shown as c (c.channelId)}
    {@const thumb = channelInfo.get(c.channelId)?.thumbnailUrl}
    <span class="av" style:--av={avatarColor(c.channelId)}>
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
  {#if more > 0}<span class="more tnum">+{l().num(more)}</span>{/if}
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
</style>
