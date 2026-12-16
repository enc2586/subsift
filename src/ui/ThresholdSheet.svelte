<script lang="ts">
  /** Dialog that adjusts one suggestion threshold: a slider with the default marked, or typing. */
  import { t } from '../lib/i18n.svelte'
  import { clampValue, defaultValue, shownValue, withValue } from '../lib/threshold-fields'
  import type { ThresholdField } from '../lib/threshold-fields'
  import type { Thresholds } from '../lib/stats'
  import type { Suggestion } from '../lib/types'
  import { Button } from '$ui/primitives/button'
  import { Input } from '$ui/primitives/input'
  import { SUGGESTION_KEY } from './Card.svelte'
  import Icon from './Icon.svelte'
  import Slider from './Slider.svelte'
  import { CLASSIC } from '../lib/design'

  let {
    field,
    thresholds,
    count,
    haptics = true,
    onsave,
    onclose,
  }: {
    field: ThresholdField
    /** The stored thresholds. */
    thresholds: Thresholds
    /** How many channels fall into a group under some thresholds. */
    count: (t: Thresholds, group: Suggestion) => number
    /** The vibration setting: pulse as the slider moves. */
    haptics?: boolean
    onsave: (t: Thresholds) => void
    onclose: () => void
  } = $props()

  // The dialog is mounted for one field and edits a copy of its value.
  // svelte-ignore state_referenced_locally
  const start = shownValue(thresholds, field)
  /** What the input holds; null while it is empty. */
  let typed = $state<number | null>(start)
  const value = $derived(clampValue(field, typed, start))
  const draft = $derived(withValue(thresholds, field, value))

  const group = $derived(t(SUGGESTION_KEY[field.group]))
  const unit = $derived(t(field.unit))
  const before = $derived(count(thresholds, field.group))
  const after = $derived(count(draft, field.group))
  const fallback = $derived(defaultValue(field))
  const ends = $derived(
    (['lower', 'higher'] as const).map((side) => ({
      side,
      label: t(side === 'lower' ? 'settings.lower' : 'settings.higher'),
      effect: t(field.growsWhen === side ? 'settings.more' : 'settings.fewer', { group }),
    })),
  )

  function modal(node: HTMLDialogElement) {
    if (!node.open) node.showModal()
    // Not the number field: that would open the on-screen keyboard right away.
    node.focus()
    return () => {
      if (node.open) node.close()
    }
  }
</script>

<dialog
  class="modal-surface modal-dialog"
  tabindex="-1"
  aria-labelledby="th-title"
  aria-describedby="th-measure"
  {@attach modal}
  {onclose}
  onclick={(e) => {
    if (e.target === e.currentTarget) onclose()
  }}
>
  <form
    class="modal-inner"
    novalidate
    onsubmit={(e) => (e.preventDefault(), onsave(draft), onclose())}
  >
    <h2
      id="th-title"
      class={CLASSIC ? 'text-xl leading-tight' : 'font-display text-22 leading-snug'}
    >
      {t('settings.sheetTitle', { group })}
    </h2>
    <p id="th-measure" class="mt-6 mb-2 text-center text-md text-ink-3">
      {t(field.measure)}
    </p>

    <label class="entry">
      <Input
        class={[
          'w-32 [appearance:textfield] text-center tabular-nums [&::-webkit-inner-spin-button]:appearance-none',
          CLASSIC ? 'h-12 text-2xl font-semibold' : 'h-14 font-display text-3xl',
        ]}
        type="number"
        inputmode="numeric"
        min={field.lowest}
        max={field.highest}
        aria-label={t('settings.typeValue')}
        bind:value={typed}
        onfocus={(e) => (e.currentTarget as HTMLInputElement).select()}
        onblur={() => (typed = value)}
      />
      <span class={['text-lg text-ink-2', !CLASSIC && 'font-bold']}>{unit}</span>
    </label>

    <Slider
      bind:value={() => value, (v) => (typed = v)}
      min={field.min}
      max={field.max}
      step={field.step}
      detent={field.detent}
      mark={fallback}
      markLabel={t('settings.defaultMark', { v: `${fallback}${unit}` })}
      label={t('settings.value')}
      valuetext="{value}{unit}"
      {haptics}
    />

    <dl class="ends">
      {#each ends as end (end.side)}
        <div class={['end', end.side]}>
          <dt>
            <Icon name={end.side === 'lower' ? 'arrow-left' : 'arrow-right'} size={16} />
            <span class="sr-only">{end.label}</span>
          </dt>
          <dd>{end.effect}</dd>
        </div>
      {/each}
    </dl>

    <div class="impact" role="status">
      <span class={['text-sm text-ink-2', !CLASSIC && 'font-semibold']}>
        {t('settings.impactLabel', { group })}
      </span>
      <span class="impact-count font-display tabular-nums">
        {#if before !== after}
          <span class="was">{before}</span>
          <Icon name="arrow-right" size={20} />
        {/if}
        <span>{t('plan.count', { n: after })}</span>
      </span>
      <span class="text-sm text-ink-3">
        {before === after
          ? t('settings.impactSame')
          : t(after > before ? 'settings.impactMore' : 'settings.impactFewer', {
              n: Math.abs(after - before),
            })}
      </span>
    </div>

    <div class="modal-actions">
      <Button variant="outline" onclick={onclose}>{t('common.cancel')}</Button>
      <Button type="submit">{t('settings.save')}</Button>
    </div>
  </form>
</dialog>

<style>
  .modal-dialog:focus-visible {
    outline: none;
  }
  .entry {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: var(--space-2);
    margin: 0 0 var(--space-4);
  }

  /* Which way does what: an arrow for the direction, then its effect */
  .ends {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
    margin: var(--space-3) 0 0;
    font-size: var(--text-sm);
    line-height: var(--leading-snug);
    word-break: keep-all;
  }
  .end {
    display: flex;
    align-items: flex-start;
    gap: var(--space-1);
  }
  .end.higher {
    flex-direction: row-reverse;
    text-align: right;
  }
  .end dt {
    flex: none;
    display: flex;
    padding-top: var(--space-half);
    color: var(--ink);
  }
  .end dd {
    margin: 0;
    color: var(--ink-3);
  }

  /* What the change does to the group: a filled card with the count large */
  .impact {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin-top: var(--space-5);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  .impact-count {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-3xl);
    font-weight: 400;
    line-height: var(--leading-none);
  }
  .impact-count :global(.icon) {
    color: var(--ink-3);
  }
  .was {
    color: var(--ink-3);
  }

  /* Classic design */
  :global([data-design='classic']) .impact-count {
    font-weight: 700;
    letter-spacing: var(--tracking-tight);
    line-height: var(--leading-tight);
  }
  :global([data-design='classic']) .was {
    font-weight: 600;
  }
</style>
