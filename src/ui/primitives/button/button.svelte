<script lang="ts" module>
  import type { VariantProps } from 'tailwind-variants'
  import { CLASSIC } from '$lib/design'
  import { cn, tv, type WithElementRef } from '$lib/utils'
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements'

  /**
   * The lip button (docs/DESIGN.md "턱"). Colour variants and `outline`/`secondary` carry a 4px lip
   * (3px for `sm` and `icon`) through `data-press`: pressing sinks the face onto it at once, and
   * letting go springs back (app.css `[data-press]`, lib/press.ts). `ghost`, `danger` and `link`
   * are text buttons: no lip, no sinking.
   *
   * Button text is Pretendard 800, never Jua. The visible box is 52px (48 for `sm`); an invisible
   * ::after makes sure the touch target is at least 48×48. Keep 8px between neighbouring buttons.
   */
  const arcadeVariants = tv({
    base: 'group/button relative inline-flex no-underline shrink-0 items-center justify-center gap-2 border-2 border-transparent leading-compact whitespace-nowrap select-none disabled:cursor-default disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 after:absolute after:top-1/2 after:left-1/2 after:size-full after:min-h-12 after:min-w-12 after:-translate-x-1/2 after:-translate-y-1/2',
    variants: {
      variant: {
        /** The one main action of a screen: blue. */
        default: 'bg-blue text-on-color [--lip-c:var(--blue-lip)]',
        /** 유지 */
        keep: 'bg-green text-on-color [--lip-c:var(--green-lip)]',
        /** 구독 취소 (also `destructive`) */
        unsub: 'bg-red text-on-color [--lip-c:var(--red-lip)]',
        destructive: 'bg-red text-on-color [--lip-c:var(--red-lip)]',
        /** White with a line: the default second button. */
        outline: 'border-line bg-card text-foreground',
        secondary: 'bg-tint text-foreground',
        ghost: 'bg-transparent text-link hover:bg-tint active:bg-tint',
        danger: 'bg-transparent text-red-ink hover:bg-red-soft active:bg-red-soft',
        link: 'min-h-0 after:hidden bg-transparent px-0 text-link underline-offset-[0.2em] hover:underline',
      },
      size: {
        default: 'min-h-13 rounded-lg px-5 text-lg font-extrabold',
        // Dense spots (toolbars, rows). 48px high, smaller lip and radius.
        sm: 'min-h-12 gap-2 rounded-md px-4 text-md font-bold',
        lg: 'min-h-14 rounded-lg px-6 text-lg font-extrabold',
        icon: 'size-12 rounded-md p-0',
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

  /**
   * The classic design: shadcn's flat button. Press feedback is instant (no transition while
   * :active) and scales to 0.97; the visible box (40px by default) is smaller than the 48px touch
   * target. It has no lip and no `keep`/`unsub` colours, so those fall back to the outline look.
   */
  const classicVariants = tv({
    base: 'group/button relative inline-flex no-underline shrink-0 items-center justify-center gap-2 rounded-md border border-input bg-card font-[550] tracking-snug whitespace-nowrap select-none [transition:background-color_var(--dur-fast)_ease-out,transform_var(--dur)_var(--ease-out),opacity_var(--dur-fast)_ease-out] hover:bg-accent active:bg-secondary active:transition-none not-disabled:not-aria-disabled:active:scale-[0.97] motion-reduce:active:scale-100 disabled:cursor-default disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 after:absolute after:top-1/2 after:left-1/2 after:size-full after:min-h-12 after:min-w-12 after:-translate-x-1/2 after:-translate-y-1/2',
    variants: {
      variant: {
        default:
          'border-primary bg-primary text-primary-foreground hover:bg-[color-mix(in_srgb,var(--primary)_88%,var(--bg))] active:bg-[color-mix(in_srgb,var(--primary)_85%,var(--bg))]',
        keep: '',
        unsub: '',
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

  export const buttonVariants: typeof arcadeVariants = CLASSIC
    ? (classicVariants as unknown as typeof arcadeVariants)
    : arcadeVariants

  /** Variants that have a lip (the others are plain text buttons). The classic design has none. */
  const LIP_VARIANTS = new Set(['default', 'keep', 'unsub', 'destructive', 'outline', 'secondary'])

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

  const lip = $derived(!CLASSIC && LIP_VARIANTS.has(variant ?? 'default'))
  const pressSize = $derived(size === 'sm' || size === 'icon' ? 'sm' : '')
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
    data-press={lip ? pressSize : undefined}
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
    data-press={lip ? pressSize : undefined}
    {...restProps}
  >
    {@render children?.()}
  </button>
{/if}
