<script lang="ts">
  /**
   * Review before the bulk run: every channel picked for unsubscribing, as a grid of avatars or a
   * list. Tapping one flips it between 구독 취소 and 유지 (a real decision change); flipped ones
   * stay in place so they can be flipped back.
   */
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import Icon from '../Icon.svelte'
  import Avatar from './Avatar.svelte'

  let {
    channels,
    isUnsub,
    ontoggle,
    view,
    disabled = false,
  }: {
    channels: ChannelReport[]
    isUnsub: (id: string) => boolean
    ontoggle: (id: string) => void
    view: 'grid' | 'list'
    disabled?: boolean
  } = $props()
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
  <span class="pick-state small" class:on>
    <Icon name={on ? 'minus' : 'check'} size={14} />
    {on ? t('verdict.unsub') : t('verdict.keep')}
  </span>
{/snippet}

{#if view === 'grid'}
  <ul class="picks-grid">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      <li>
        <button
          type="button"
          class="pick-tile"
          class:kept={!on}
          aria-pressed={on}
          {disabled}
          onclick={() => ontoggle(ch.channelId)}
        >
          {@render avatar(ch, '3.5rem')}
          <span class="pick-name">{ch.title}</span>
          {@render state(on)}
        </button>
      </li>
    {/each}
  </ul>
{:else}
  <ul class="list">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      <li class="pick-li">
        <button
          type="button"
          class="row-action pick-row"
          class:kept={!on}
          aria-pressed={on}
          {disabled}
          onclick={() => ontoggle(ch.channelId)}
        >
          {@render avatar(ch, '2.5rem')}
          <span class="pick-name grow">{ch.title}</span>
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
  .pick-tile.kept {
    background: var(--surface-2);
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
    font-weight: 600;
    line-height: var(--leading-snug);
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .pick-tile .pick-name {
    text-align: center;
  }
  .kept .pick-name {
    color: var(--muted);
  }
  .grow {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  .pick-state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--keep);
    font-weight: 600;
    flex: none;
  }
  .pick-state.on {
    color: var(--unsub);
  }
  .small {
    font-size: var(--text-sm);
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
