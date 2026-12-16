<script lang="ts">
  import { CLASSIC } from '$lib/design'
  import { cn, type WithElementRef } from '$lib/utils'
  import type { HTMLAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    class: className,
    children,
    size = 'default',
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & { size?: 'default' | 'sm' } = $props()
</script>

<div
  bind:this={ref}
  data-slot="card"
  data-size={size}
  class={cn(
    'group/card flex flex-col gap-3 bg-card py-(--card-spacing) text-card-foreground [--card-spacing:--spacing(5)] data-[size=sm]:[--card-spacing:--spacing(4)]',
    CLASSIC ? 'rounded-lg border shadow-xs' : 'rounded-xl border-2',
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</div>
