<script lang="ts">
  /**
   * Theme choice as three small previews (auto · light · dark), like the appearance picker in
   * iOS and macOS. Each preview pins its own color-scheme, so the same tokens draw it in the
   * scheme it stands for; "auto" shows light and dark side by side. Arrow keys move the choice.
   */
  import type { Theme } from '../lib/theme'
  import { t } from '../lib/i18n.svelte'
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
    grid-template-columns: repeat(3, minmax(0, 7.5rem));
    gap: var(--space-3);
  }
  .picker:focus {
    outline: none;
  }
  .choice {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    cursor: pointer;
    user-select: none;
  }
  .choice:focus-visible {
    outline: none;
  }
  .preview {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 11;
    border-radius: var(--radius-md);
    overflow: hidden;
    box-shadow: 0 0 0 1px var(--border);
    transition:
      box-shadow var(--dur-fast) ease-out,
      transform var(--dur) var(--ease-out);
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
    box-shadow:
      var(--shadow),
      0 0 0 1px var(--border);
  }
  .mock-line {
    height: 0.25rem;
    border-radius: var(--radius-full);
    background: var(--fg);
    opacity: 0.8;
  }
  .mock-line.short {
    width: 60%;
    background: var(--muted);
    opacity: 0.6;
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
    background: var(--primary);
  }
  .name {
    font-size: var(--text-md);
    font-weight: 550;
    line-height: var(--leading-snug);
    text-align: center;
    transition: color var(--dur-fast) ease-out;
  }
  .on {
    color: var(--fg);
  }
  .on .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent);
  }
  .choice:focus-visible .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--ring);
  }
  .on:focus-visible .preview {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--accent),
      0 0 0 7px var(--ring);
  }
  .choice:active .preview {
    transform: scale(0.97);
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .choice:active .preview {
      transform: none;
    }
  }
</style>
