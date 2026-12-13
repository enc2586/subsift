<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { cn, tv, type WithElementRef } from '$lib/utils'

  export const badgeVariants = tv({
    base: 'inline-flex h-[1.375rem] w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-xs px-2 text-xs font-[550] whitespace-nowrap [&>svg]:pointer-events-none',
    variants: {
      variant: {
        default: 'bg-secondary text-muted-foreground',
        keep: 'bg-keep/12 text-keep',
        unsub: 'bg-unsub/12 text-unsub',
        skip: 'bg-skip/14 text-skip',
        /** Filled amber: the busiest month on a chart. */
        gold: 'bg-skip text-skip-foreground',
        short: 'bg-short/12 text-short',
        long: 'bg-long/12 text-long',
        outline: 'border border-border text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  })

  export type BadgeVariant = VariantProps<typeof badgeVariants>['variant']
</script>

<script lang="ts">
  import type { HTMLAnchorAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    href,
    class: className,
    variant = 'default',
    children,
    ...restProps
  }: WithElementRef<HTMLAnchorAttributes> & {
    variant?: BadgeVariant
  } = $props()
</script>

<svelte:element
  this={href ? 'a' : 'span'}
  bind:this={ref}
  data-slot="badge"
  {href}
  class={cn(badgeVariants({ variant }), className)}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
