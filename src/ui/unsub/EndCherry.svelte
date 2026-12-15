<script lang="ts">
  /**
   * 체리 at the end of a bulk run, in the dialog: happy and one hop when it all went through,
   * surprised when some channels are left or YouTube could not be reached, calm when the user
   * stopped it. Plays once on mount; under reduced motion only the face shows.
   */
  import { onMount } from 'svelte'
  import { kick } from '../../lib/motion'
  import Cherry from '../Cherry.svelte'
  import type { CherryFace } from '../Cherry.svelte'

  let { pose }: { pose: 'success' | 'sorry' | 'error' | 'stopped' } = $props()

  const FACES: Record<typeof pose, CherryFace> = {
    success: 'happy',
    sorry: 'surprised',
    error: 'surprised',
    stopped: 'base',
  }
  // svelte-ignore state_referenced_locally
  const face = FACES[pose]

  let box = $state<HTMLElement>()
  onMount(() => {
    const el = box
    if (!el || pose !== 'success') return
    void kick('hop', 12, (v) => (el.style.translate = `0 ${-v}px`)).then(() => {
      el.style.translate = ''
    })
  })
</script>

<div class="end" bind:this={box}>
  <Cherry size={96} {face} />
</div>

<style>
  .end {
    display: grid;
    place-items: center;
    margin-bottom: var(--space-2);
  }
</style>
