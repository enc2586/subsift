<script lang="ts">
  /**
   * The decision of one channel as a 32px circle: a red X while it is on the 구독 취소 pile, a
   * green check once it is kept. A change swaps them and the new one pops in (`pop` spring; under
   * reduced motion `play` only fades). Decorative: the row's text says which one it is.
   */
  import { play } from '../../lib/motion'
  import Icon from '../Icon.svelte'

  let { kept }: { kept: boolean } = $props()

  let cross = $state<HTMLElement>()
  let check = $state<HTMLElement>()
  let first = true
  $effect(() => {
    const k = kept
    if (first) {
      first = false
      return
    }
    const el = k ? check : cross
    if (el) {
      play(
        el,
        [
          { transform: 'scale(0.6)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ],
        'pop',
      )
    }
  })
</script>

<span class="mark" class:kept aria-hidden="true">
  <span class="x" bind:this={cross}><Icon name="x" size={18} /></span>
  <span class="c" bind:this={check}><Icon name="check" size={18} /></span>
</span>

<style>
  .mark {
    position: relative;
    display: grid;
    flex: none;
    width: 32px;
    height: 32px;
  }
  .mark > span {
    grid-area: 1 / 1;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--on-color);
  }
  .mark :global(.icon) {
    stroke-width: 3;
  }
  .x {
    background: var(--red);
  }
  .c {
    background: var(--green);
    opacity: 0;
    transform: scale(0.6);
  }
  .kept .x {
    opacity: 0;
  }
  .kept .c {
    opacity: 1;
    transform: none;
  }
</style>
