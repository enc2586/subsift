<script lang="ts">
  /**
   * The run's progress as a strip of avatars sliding left: the channel being unsubscribed sits
   * in the middle at full size, finished ones get a neutral check (or an alert when it failed)
   * and fade back. The strip follows `at` on a spring, so quick answers from the API carry the
   * motion on instead of restarting it. Avatars are drawn at the large size and scaled down, never
   * up, so thumbnails stay sharp.
   * Decorative: the count and the live text next to it carry the progress for screen readers.
   */
  import Icon from '../Icon.svelte'
  import Avatar from './Avatar.svelte'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { reducedMotion } from '../onboarding/motion.svelte'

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

  const offset = new SpringValue(0)
  let placed = false
  $effect(() => {
    offset.set(at, !placed || reducedMotion.current)
    placed = true
  })
  $effect(() => () => offset.stop())
</script>

<div class="rail" aria-hidden="true">
  <ol class="rail-strip" style:--at={offset.current}>
    {#each ids as id (id)}
      {@const s = statusOf(id)}
      <li class="rail-item" data-status={s}>
        <Avatar {id} title={titleOf(id)} src={thumbOf(id)} size="4.375rem" />
        {#if s === 'done' || s === 'failed'}
          <span class="rail-badge">
            <Icon name={s === 'done' ? 'check' : 'alert'} size={18} />
          </span>
        {/if}
      </li>
    {/each}
  </ol>
</div>

<style>
  .rail {
    --size: 4.375rem;
    --step: calc(var(--size) + var(--space-2));
    position: relative;
    height: 5rem;
    overflow: hidden;
  }
  .rail-strip {
    position: absolute;
    top: 50%;
    left: 50%;
    display: flex;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    transform: translate(calc(var(--at) * var(--step) * -1 - var(--size) / 2), -50%);
  }
  .rail-item {
    position: relative;
    flex: none;
    opacity: 0.45;
    transform: scale(0.8);
    transition:
      transform var(--dur) var(--ease-out),
      opacity var(--dur) var(--ease-out);
  }
  .rail-item[data-status='working'] {
    opacity: 1;
    transform: none;
  }
  .rail-item[data-status='done'],
  .rail-item[data-status='failed'] {
    opacity: 0.8;
    transform: scale(0.68);
  }
  .rail-badge {
    position: absolute;
    right: -0.125rem;
    bottom: -0.125rem;
    display: grid;
    place-items: center;
    width: 1.75rem;
    aspect-ratio: 1;
    border-radius: 50%;
    border: 3px solid var(--float);
    /* Done on YouTube is not a decision: neutral blue, not the keep colour. */
    background: var(--blue);
    color: var(--on-color);
    animation: badge-in var(--dur) var(--ease-out) both;
  }
  .rail :global(.channel-avatar) {
    box-shadow:
      0 0 0 3px var(--float),
      0 0 0 5px var(--line);
  }
  [data-status='failed'] .rail-badge {
    background: var(--orange);
    /* Orange is bright in both themes, so the mark is the dark ink in both. */
    color: light-dark(var(--ink), var(--on-color));
  }
  @keyframes badge-in {
    from {
      transform: scale(0.4);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rail-item {
      transition: opacity var(--dur-fast) var(--ease-out);
    }
    .rail-badge {
      animation-name: badge-fade;
    }
  }
  @keyframes badge-fade {
    from {
      opacity: 0;
    }
  }

  /* Classic design */
  :global([data-design='classic']) .rail {
    mask-image: linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent);
  }
  :global([data-design='classic']) .rail-badge {
    background: var(--primary);
    color: var(--primary-fg);
  }
  :global([data-design='classic']) .rail :global(.channel-avatar) {
    box-shadow: none;
  }
  :global([data-design='classic']) [data-status='failed'] .rail-badge {
    background: var(--unsub);
    color: var(--unsub-fg);
  }
</style>
