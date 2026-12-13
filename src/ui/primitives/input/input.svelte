<script lang="ts">
  import { cn, type WithElementRef } from '$lib/utils'
  import type { HTMLInputAttributes, HTMLInputTypeAttribute } from 'svelte/elements'

  type InputType = Exclude<HTMLInputTypeAttribute, 'file'>

  type Props = WithElementRef<
    Omit<HTMLInputAttributes, 'type'> &
      ({ type: 'file'; files?: FileList | null } | { type?: InputType; files?: undefined })
  >

  let {
    ref = $bindable(null),
    value = $bindable(),
    type,
    files = $bindable(),
    class: className,
    'data-slot': dataSlot = 'input',
    ...restProps
  }: Props = $props()
</script>

{#if type === 'file'}
  <input
    bind:this={ref}
    data-slot={dataSlot}
    class={cn(
      'min-h-10 w-full min-w-0 rounded-sm border border-input bg-card px-3 transition-[border-color] duration-(--dur-fast) ease-out outline-none file:mr-3 file:inline-flex file:border-0 file:bg-transparent file:text-md file:font-[550] file:text-foreground focus-visible:border-highlight focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/55 disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-destructive',
      className,
    )}
    type="file"
    bind:files
    bind:value
    {...restProps}
  />
{:else}
  <input
    bind:this={ref}
    data-slot={dataSlot}
    class={cn(
      'min-h-10 w-full min-w-0 rounded-sm border border-input bg-card px-3 transition-[border-color] duration-(--dur-fast) ease-out outline-none file:mr-3 file:inline-flex file:border-0 file:bg-transparent file:text-md file:font-[550] file:text-foreground focus-visible:border-highlight focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring/55 disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-destructive',
      className,
    )}
    {type}
    bind:value
    {...restProps}
  />
{/if}
