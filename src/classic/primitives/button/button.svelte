<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { cn, tv, type WithElementRef } from '$lib/utils'
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements'

  /**
   * Same look as the shared .btn classes in app.css. Press feedback is instant (no transition
   * while :active); hover comes from Tailwind's `hover:`, which only applies on hover devices.
   *
   * The visible box (40px by default) is smaller than the touch target. An invisible ::after,
   * centred on the button, grows the hit area to at least 48×48 (Material's 40dp button in a
   * 48dp target; Apple's 44pt minimum). Keep about 8px between neighbouring buttons so those
   * areas don't overlap.
   */
  export const buttonVariants = tv({
    base: 'group/button relative inline-flex no-underline shrink-0 items-center justify-center gap-2 rounded-md border border-input bg-card font-[550] tracking-snug whitespace-nowrap select-none [transition:background-color_var(--dur-fast)_ease-out,transform_var(--dur)_var(--ease-out),opacity_var(--dur-fast)_ease-out] hover:bg-accent active:bg-secondary active:transition-none not-disabled:not-aria-disabled:active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-default disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 after:absolute after:top-1/2 after:left-1/2 after:size-full after:min-h-12 after:min-w-12 after:-translate-x-1/2 after:-translate-y-1/2',
    variants: {
      variant: {
        default:
          'border-primary bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary)_88%,var(--bg))] active:bg-[color-mix(in_srgb,var(--primary)_85%,var(--bg))]',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: '',
        ghost: 'border-transparent bg-transparent',
        destructive:
          'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80',
        danger: 'text-unsub',
        link: 'min-h-0 border-transparent after:hidden bg-transparent px-0 text-highlight underline-offset-[0.2em] hover:bg-transparent hover:underline active:bg-transparent',
      },
      size: {
        // Heights step on the 8px grid (32 · 40 · 48); horizontal padding is about 0.4× the height.
        default: 'min-h-10 px-4 text-base',
        // Dense spots (toolbars, table rows). Its 32px box still gets the 48px hit area.
        sm: 'min-h-8 gap-2 px-3 text-md',
        lg: 'min-h-12 px-5 text-lg',
        icon: 'size-10 p-0',
      },
      block: {
        true: 'w-full',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  })

  export type ButtonVariant = VariantProps<typeof buttonVariants>['variant']
  export type ButtonSize = VariantProps<typeof buttonVariants>['size']

  export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
    WithElementRef<HTMLAnchorAttributes> & {
      variant?: ButtonVariant
      size?: ButtonSize
      /** Full width (.btn-block). */
      block?: boolean
    }
</script>

<script lang="ts">
  let {
    class: className,
    variant = 'default',
    size = 'default',
    block = false,
    ref = $bindable(null),
    href = undefined,
    type = 'button',
    disabled,
    children,
    ...restProps
  }: ButtonProps = $props()
</script>

{#if href}
  <a
    bind:this={ref}
    data-slot="button"
    data-variant={variant}
    data-size={size}
    class={cn(buttonVariants({ variant, size, block }), className)}
    href={disabled ? undefined : href}
    aria-disabled={disabled}
    role={disabled ? 'link' : undefined}
    tabindex={disabled ? -1 : undefined}
    {...restProps}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    bind:this={ref}
    data-slot="button"
    data-variant={variant}
    data-size={size}
    class={cn(buttonVariants({ variant, size, block }), className)}
    {type}
    {disabled}
    {...restProps}
  >
    {@render children?.()}
  </button>
{/if}
