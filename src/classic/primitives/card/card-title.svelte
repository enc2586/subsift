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
  data-slot="card-title"
  class={cn(
    'text-base leading-snug font-[650] tracking-snug group-data-[size=sm]/card:text-md',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</div>
