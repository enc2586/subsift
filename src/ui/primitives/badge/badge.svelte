<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { cn, tv, type WithElementRef } from '$lib/utils'

  export const badgeVariants = tv({
    base: 'inline-flex h-6 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full px-3 text-xs font-extrabold whitespace-nowrap [&>svg]:pointer-events-none',
    variants: {
      variant: {
        default: 'bg-tint text-ink-2',
        keep: 'bg-green-soft text-green-ink',
        unsub: 'bg-red-soft text-red-ink',
        skip: 'bg-yellow-soft text-yellow-ink',
        /** Filled yellow: the busiest month on a chart. */
        gold: 'bg-yellow text-skip-foreground',
        short: 'bg-orange-soft text-orange-lip',
        long: 'bg-blue-soft text-link',
        outline: 'border-2 border-line text-foreground',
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
