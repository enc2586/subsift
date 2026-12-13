<script lang="ts">
  import { cn, type WithElementRef } from '$lib/utils'
  import type { HTMLAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props()
</script>

<div
  bind:this={ref}
  data-slot="alert-description"
  class={cn(
    'text-md font-normal text-current opacity-90 [&_a]:underline [&_a]:underline-offset-[0.2em]',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</div>
