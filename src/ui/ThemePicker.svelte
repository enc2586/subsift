<script lang="ts">
  /**
   * Theme choice as three pressable preview tiles (auto · light · dark), each with a lip. Each
   * preview pins its own color-scheme, so the same tokens draw it in the scheme it stands for;
   * "auto" shows light and dark side by side. The chosen tile has a blue edge and lip. Arrow keys
   * move the choice.
   * Classic: no tile, like the appearance picker in iOS and macOS; the chosen preview gets an accent
   * ring and the previews shrink a little while pressed.
   */
  import type { Theme } from '../lib/theme'
  import { t } from '../lib/i18n.svelte'
  import { CLASSIC } from '../lib/design'
  import type { PlainKey } from '../lib/i18n.svelte'

  let { value, onchange }: { value: Theme; onchange: (v: Theme) => void } = $props()

  const OPTIONS: [Theme, PlainKey][] = [
    ['system', 'settings.themeSystem'],
    ['light', 'settings.themeLight'],
    ['dark', 'settings.themeDark'],
  ]

  let buttons: HTMLButtonElement[] = $state([])

  function onkeydown(e: KeyboardEvent) {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (!step) return
    e.preventDefault()
    const i = OPTIONS.findIndex(([v]) => v === value)
    const next = (i + step + OPTIONS.length) % OPTIONS.length
    onchange(OPTIONS[next]![0])
    buttons[next]?.focus()
  }
</script>

{#snippet mock()}
  <span class="mock">
    <span class="mock-card">
      <span class="mock-line"></span>
      <span class="mock-line short"></span>
    </span>
    <span class="mock-dots"><span class="mock-dot"></span><span class="mock-dot"></span></span>
  </span>
{/snippet}

<div class="picker" role="radiogroup" aria-label={t('settings.theme')} tabindex="-1" {onkeydown}>
  {#each OPTIONS as [v, k], i (v)}
    <button
      bind:this={buttons[i]}
      type="button"
      role="radio"
      aria-checked={v === value}
      tabindex={v === value ? 0 : -1}
      class={['choice', v === value && 'on']}
      data-press={CLASSIC ? undefined : ''}
      onclick={() => onchange(v)}
    >
      <span class={['preview', v !== 'system' && `scheme-pin pv-${v}`]} aria-hidden="true">
        {#if v === 'system'}
          <span class="half scheme-pin light-half">{@render mock()}</span>
          <span class="half scheme-pin dark-half">{@render mock()}</span>
        {:else}
          {@render mock()}
        {/if}
      </span>
      <span class="name">{t(k)}</span>
    </button>
  {/each}
</div>

<style>
  .picker {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 8rem));
    gap: var(--space-3);
  }
  .picker:focus {
    outline: none;
  }
  /* The tile: white, 2px line, a lip. The chosen one turns blue all round. */
  .choice {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-2) var(--space-2) var(--space-3);
    border: 2px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--ink-2);
    font: inherit;
    cursor: pointer;
    user-select: none;
  }
  .choice.on {
    --lip-c: var(--blue-lip);
    border-color: var(--blue);
    color: var(--link);
  }
  .choice:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: 3px;
  }
  .preview {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 11;
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: 0 0 0 2px var(--line);
  }
  .pv-light {
    color-scheme: light;
  }
  .pv-dark {
    color-scheme: dark;
  }
  .half {
    position: absolute;
    inset: 0;
  }
  .light-half {
    color-scheme: light;
    clip-path: inset(0 50% 0 0);
  }
  .dark-half {
    color-scheme: dark;
    clip-path: inset(0 0 0 50%);
  }
  /* A tiny screen: page, one card with two lines of text, two buttons */
  .mock {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 12%;
    padding: 14% 14% 0;
    background: var(--bg);
  }
  .mock-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2);
    border-radius: var(--radius-xs);
    background: var(--surface);
    box-shadow: 0 0 0 2px var(--line);
  }
  .mock-line {
    height: 0.25rem;
    border-radius: var(--radius-full);
    background: var(--ink);
  }
  .mock-line.short {
    width: 60%;
    background: var(--ink-3);
  }
  .mock-dots {
    display: flex;
    justify-content: center;
    gap: 18%;
  }
  .mock-dot {
    width: 0.875rem;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--border-strong);
  }
  .mock-dot + .mock-dot {
    background: var(--blue);
  }
  .name {
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
    text-align: center;
  }

  /* Classic design */
  :global([data-design='classic']) .picker {
    grid-template-columns: repeat(3, minmax(0, 7.5rem));
  }
  :global([data-design='classic']) .choice {
    align-items: center;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
  }
  :global([data-design='classic']) .choice.on {
    color: var(--fg);
  }
  :global([data-design='classic']) .choice:focus-visible {
    outline: none;
  }
  :global([data-design='classic']) .preview {
    box-shadow: 0 0 0 1px var(--border);
    transition:
      box-shadow var(--dur-fast) ease-out,
      transform var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .mock-card {
    box-shadow:
      var(--shadow),
      0 0 0 1px var(--border);
  }
  :global([data-design='classic']) .mock-line {
    opacity: 0.8;
  }
  :global([data-design='classic']) .mock-line.short {
    opacity: 0.6;
  }
  :global([data-design='classic']) .mock-dot + .mock-dot {
    background: var(--primary);
  }
  :global([data-design='classic']) .name {
    font-weight: 550;
    line-height: var(--leading-snug);
    transition: color var(--dur-fast) ease-out;
  }
  :global([data-design='classic']) .on .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
  }
  :global([data-design='classic']) .choice:focus-visible .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--ring);
  }
  :global([data-design='classic']) .on:focus-visible .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent),
      0 0 0 7px var(--ring);
  }
  :global([data-design='classic']) .choice:active .preview {
    transform: scale(0.97);
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .choice:active .preview {
      transform: none;
    }
  }
</style>
