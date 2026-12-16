<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { CLASSIC } from '$lib/design'
  import { cn, tv, type WithElementRef } from '$lib/utils'

  const arcadeVariants = tv({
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

  /** The classic design: small square-cornered tags in a 12% tint of the colour. */
  const classicVariants = tv({
    base: 'inline-flex h-[1.375rem] w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-xs px-2 text-xs font-[550] whitespace-nowrap [&>svg]:pointer-events-none',
    variants: {
      variant: {
        default: 'bg-secondary text-muted-foreground',
        keep: 'bg-keep/12 text-keep',
        unsub: 'bg-unsub/12 text-unsub',
        skip: 'bg-skip/14 text-skip',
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

  export const badgeVariants = CLASSIC ? classicVariants : arcadeVariants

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
