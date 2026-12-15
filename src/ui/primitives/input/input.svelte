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
      'min-h-12 w-full min-w-0 rounded-md border-2 border-line bg-tint px-4 font-bold transition-[border-color] duration-(--dur-fast) ease-out outline-none file:mr-3 file:inline-flex file:border-0 file:bg-transparent file:text-md file:font-bold file:text-foreground focus-visible:border-blue focus-visible:bg-card focus-visible:outline-0 disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-red',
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
      'min-h-12 w-full min-w-0 rounded-md border-2 border-line bg-tint px-4 font-bold transition-[border-color] duration-(--dur-fast) ease-out outline-none file:mr-3 file:inline-flex file:border-0 file:bg-transparent file:text-md file:font-bold file:text-foreground focus-visible:border-blue focus-visible:bg-card focus-visible:outline-0 disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-red',
      className,
    )}
    {type}
    bind:value
    {...restProps}
  />
{/if}
