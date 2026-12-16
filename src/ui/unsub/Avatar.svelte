<script lang="ts">
  /** A channel's round avatar: its thumbnail when known and loadable, else its first letter on one of the eight profile colours (classic: a hue from the id). */
  import { avatarColor, hueOf, initial } from '../../lib/format'
  import { CLASSIC } from '../../lib/design'

  let {
    id,
    title,
    src = '',
    size = '2.5rem',
    class: cls = '',
  }: { id: string; title: string; src?: string; size?: string; class?: string } = $props()

  let broken = $state(false)
</script>

<span
  class="channel-avatar {cls}"
  style:--av={CLASSIC ? undefined : avatarColor(id)}
  style:--hue={CLASSIC ? hueOf(id) : undefined}
  style:--avatar-size={size}
  aria-hidden="true"
>
  {#if src && !broken}
    <img {src} alt="" loading="lazy" referrerpolicy="no-referrer" onerror={() => (broken = true)} />
  {:else}
    {initial(title)}
  {/if}
</span>
