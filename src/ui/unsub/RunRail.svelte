<script lang="ts">
  /**
   * The run's progress as a strip of avatars sliding left: the channel being unsubscribed sits
   * large in the middle, finished ones get a check (or an alert when it failed) and fade back.
   * Decorative: the count and the live text next to it carry the progress for screen readers.
   */
  import Icon from '../Icon.svelte'
  import Avatar from './Avatar.svelte'

  type Status = 'pending' | 'working' | 'done' | 'failed'

  let {
    ids,
    at,
    statusOf,
    titleOf,
    thumbOf,
  }: {
    ids: string[]
    /** Index of the channel in the middle. */
    at: number
    statusOf: (id: string) => Status
    titleOf: (id: string) => string
    thumbOf: (id: string) => string | undefined
  } = $props()
</script>

<div class="rail" aria-hidden="true">
  <ol class="rail-strip" style:--at={at}>
    {#each ids as id (id)}
      {@const s = statusOf(id)}
      <li class="rail-item" data-status={s}>
        <Avatar {id} title={titleOf(id)} src={thumbOf(id)} size="3.5rem" />
        {#if s === 'done' || s === 'failed'}
          <span class="rail-badge">
            <Icon name={s === 'done' ? 'check' : 'alert'} size={14} />
          </span>
        {/if}
      </li>
    {/each}
  </ol>
</div>

<style>
  .rail {
    --step: calc(3.5rem + var(--space-4));
    position: relative;
    height: 5rem;
    overflow: hidden;
    mask-image: linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent);
  }
  .rail-strip {
    position: absolute;
    top: 50%;
    left: 50%;
    display: flex;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    transform: translate(calc(var(--at) * var(--step) * -1 - 1.75rem), -50%);
    transition: transform 480ms var(--ease-out);
  }
  .rail-item {
    position: relative;
    flex: none;
    transition:
      transform 480ms var(--ease-out),
      opacity 480ms var(--ease-out);
    opacity: 0.45;
  }
  .rail-item[data-status='working'] {
    opacity: 1;
    transform: scale(1.25);
  }
  .rail-item[data-status='done'],
  .rail-item[data-status='failed'] {
    opacity: 0.8;
    transform: scale(0.85);
  }
  .rail-badge {
    position: absolute;
    right: -0.125rem;
    bottom: -0.125rem;
    display: grid;
    place-items: center;
    width: 1.375rem;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 2px solid var(--surface);
    background: var(--keep);
    color: var(--keep-fg);
    animation: badge-in 320ms var(--ease-out) both;
  }
  [data-status='failed'] .rail-badge {
    background: var(--unsub);
    color: var(--unsub-fg);
  }
  @keyframes badge-in {
    from {
      transform: scale(0.2);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rail-strip,
    .rail-item {
      transition: none;
    }
    .rail-badge {
      animation: none;
    }
  }
</style>
