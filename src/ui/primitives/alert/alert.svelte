<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { cn, tv, type WithElementRef } from '$lib/utils'

  export const alertVariants = tv({
    base: 'group/alert relative flex w-full items-start gap-2 rounded-lg border px-4 py-3 text-left text-md leading-snug font-[550] has-data-[slot=alert-action]:pr-16 [&>svg]:mt-0.5 [&>svg]:shrink-0',
    variants: {
      variant: {
        default: 'bg-card text-card-foreground',
        destructive: 'border-destructive/45 bg-destructive/8 text-destructive',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  })

  export type AlertVariant = VariantProps<typeof alertVariants>['variant']
</script>

<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    class: className,
    variant = 'default',
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    variant?: AlertVariant
  } = $props()
</script>

<div
  bind:this={ref}
  data-slot="alert"
  role="alert"
  class={cn(alertVariants({ variant }), className)}
  {...restProps}
>
  {@render children?.()}
</div>
