<script lang="ts">
  import { CLASSIC } from '$lib/design'
  import { cn, type WithElementRef } from '$lib/utils'
  import Icon from '$ui/Icon.svelte'
  import type { HTMLSelectAttributes } from 'svelte/elements'

  /**
   * The platform <select> (native picker on touch), styled like Input. Pass <option>s as
   * children. Not shadcn's custom Select: on a tablet the system picker is the better control.
   *
   * The browser's own arrow sits flush against the right edge, so it is hidden and replaced by
   * a chevron. Its 16px box has 4px of empty space each side; classic's `right-2` puts the drawn
   * stroke 12px from the edge, the same as the text's left padding (`px-3`), and `pr-8` leaves
   * 12px between the text and the stroke. Arcade matches its Input (`px-4`). `class` goes on the
   * <select>; `chevron={false}` drops the arrow.
   */
  let {
    ref = $bindable(null),
    value = $bindable(),
    class: className,
    chevron = true,
    children,
    ...restProps
  }: WithElementRef<HTMLSelectAttributes> & { chevron?: boolean } = $props()
</script>

<span data-slot="native-select-wrapper" class="relative inline-flex max-w-full min-w-0">
  <select
    bind:this={ref}
    bind:value
    data-slot="native-select"
    class={cn(
      'peer w-full min-w-0 appearance-none transition-[border-color] duration-(--dur-fast) ease-out outline-none disabled:cursor-not-allowed disabled:opacity-45',
      CLASSIC
        ? 'min-h-10 rounded-sm border border-input bg-card px-3 focus-visible:border-highlight focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/55'
        : 'min-h-12 rounded-md border-2 border-line bg-tint px-4 font-bold focus-visible:border-blue focus-visible:bg-card focus-visible:outline-0',
      chevron && (CLASSIC ? 'pr-8' : 'pr-10'),
      className,
    )}
    {...restProps}
  >
    {@render children?.()}
  </select>
  {#if chevron}
    <Icon
      name="chevron-down"
      size={16}
      class={cn(
        'pointer-events-none absolute top-1/2 -translate-y-1/2 peer-disabled:opacity-45',
        CLASSIC ? 'right-2 text-muted-foreground' : 'right-4 text-ink-2',
      )}
    />
  {/if}
</span>
