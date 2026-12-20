<script lang="ts">
  /**
   * Review before the bulk run: every channel picked for unsubscribing, as a grid of avatars or a
   * list. Tapping one flips it between 구독 취소 and 유지 (a real decision change); flipped ones
   * stay in place so they can be flipped back. 구독 취소 is the default here, so it stays neutral;
   * only 유지 is marked (the keep mark and a dimmed face). Channels the sift plan put in carry a
   * small "정리 방식" line (`isAuto`).
   */
  import { onMount } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { getSettings } from '../../lib/db'
  import { buzz } from '../../lib/haptics'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import Icon from '../../ui/Icon.svelte'
  import { reducedMotion } from '../../ui/onboarding/motion.svelte'
  import { leave } from '../../ui/result/motion'
  import Avatar from '../../ui/unsub/Avatar.svelte'

  let {
    channels,
    isUnsub,
    isAuto = () => false,
    ontoggle,
    view,
    disabled = false,
  }: {
    channels: ChannelReport[]
    isUnsub: (id: string) => boolean
    /** The decision came from the sift plan (`auto: true`), not a swipe. */
    isAuto?: (id: string) => boolean
    ontoggle: (id: string) => void
    view: 'grid' | 'list'
    disabled?: boolean
  } = $props()

  let haptics = false
  onMount(() => {
    void getSettings().then((s) => (haptics = s.haptics))
  })
  function toggle(id: string) {
    if (haptics) buzz()
    ontoggle(id)
  }
  const move = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
</script>

{#snippet avatar(ch: ChannelReport, size: string)}
  <Avatar
    id={ch.channelId}
    title={ch.title}
    src={channelInfo.get(ch.channelId)?.thumbnailUrl}
    {size}
    class="pick-avatar"
  />
{/snippet}

{#snippet state(on: boolean)}
  <span class="pick-state small">
    {#key on}
      <span class="pick-mark" class:keep={!on} transition:fade={{ duration: 120 }}>
        <Icon name={on ? 'x' : 'check'} size={16} />
        {on ? t('verdict.unsub') : t('verdict.keep')}
      </span>
    {/key}
  </span>
{/snippet}

{#if view === 'grid'}
  <ul class="picks-grid">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      <li animate:flip={move} out:leave>
        <button
          type="button"
          class="pick-tile"
          class:kept={!on}
          aria-pressed={on}
          {disabled}
          onclick={() => toggle(ch.channelId)}
        >
          {@render avatar(ch, '3.5rem')}
          <span class="pick-name">{ch.title}</span>
          {@render state(on)}
          {#if on && isAuto(ch.channelId)}
            <span class="pick-auto small">{t('picks.auto')}</span>
          {/if}
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <ul class="list">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      <li class="pick-li" animate:flip={move} out:leave>
        <button
          type="button"
          class="row-action pick-row"
          class:kept={!on}
          aria-pressed={on}
          {disabled}
          onclick={() => toggle(ch.channelId)}
        >
          {@render avatar(ch, '2.5rem')}
          <span class="pick-fill flex flex-col">
            <span class="pick-name">{ch.title}</span>
            {#if on && isAuto(ch.channelId)}
              <span class="pick-auto small">{t('picks.auto')}</span>
            {/if}
          </span>
          {@render state(on)}
        </button>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .picks-grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
    gap: var(--space-2);
  }
  .pick-tile {
    width: 100%;
    height: 100%;
    min-height: 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-4) var(--space-2) var(--space-3);
    color: inherit;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    transition:
      transform var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }
  .pick-tile:active:not(:disabled) {
    transform: scale(0.97);
    background: var(--surface-2);
    transition: none;
  }
  :global(.pick-avatar) {
    --avatar-font: var(--text-lg);
    transition: opacity var(--dur) var(--ease-out);
  }
  .kept :global(.pick-avatar) {
    opacity: 0.4;
  }
  .pick-name {
    font-size: var(--text-md);
    font-weight: 500;
    line-height: var(--leading-snug);
    word-break: keep-all;
    overflow-wrap: anywhere;
    text-wrap: balance;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  /* Two lines held open, so every tile's state sits on the same line. */
  .pick-tile .pick-name {
    min-height: calc(2lh);
    text-align: center;
  }
  .pick-fill {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  /* The old and new mark crossfade in one cell. */
  .pick-state {
    display: grid;
    flex: none;
    margin-top: auto;
    color: var(--muted);
    font-weight: 500;
  }
  .pick-mark {
    grid-area: 1 / 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
  }
  .pick-row .pick-state {
    margin-top: 0;
  }
  .pick-row .pick-mark {
    justify-content: flex-end;
  }
  .pick-auto {
    color: var(--muted);
  }
  .pick-mark.keep {
    color: var(--keep);
  }
  .list > .pick-li {
    padding-block: var(--space-2);
  }
  .pick-row:disabled,
  .pick-tile:disabled {
    cursor: default;
  }
  @media (prefers-reduced-motion: reduce) {
    .pick-tile,
    :global(.pick-avatar) {
      transition: none;
    }
  }
</style>
