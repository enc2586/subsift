<script lang="ts">
  import { pct } from '../lib/format'
  import { LEAN_KEY, summarizeFormatSplit } from '../lib/format-split'
  import type { FormatSplitRow } from '../lib/format-split'
  import { t } from '../lib/i18n.svelte'

  interface Props {
    /** The first row with a classified watch decides the headline. */
    rows: FormatSplitRow[]
    /** Compact card style used inside Insights (arcade). */
    card?: boolean
  }

  let { rows, card = false }: Props = $props()

  const summary = $derived(summarizeFormatSplit(rows))
</script>

<div class="split" class:card>
  {#if summary}
    <p class="headline">
      {t('split.headline', { label: summary.lead.label, lean: t(LEAN_KEY[summary.lean]) })}
    </p>
    <ul>
      {#each summary.rows as r (r.label)}
        <li>
          <div class="top">
            <span class="label">{r.label}</span>
            {#if r.shortRatio !== null}
              <span class="ratio">{t('split.ratio', { pct: pct(r.shortRatio) })}</span>
            {/if}
          </div>
          <span class="bar" aria-hidden="true">
            {#if r.short > 0}<span class="seg s" style:flex={r.short}></span>{/if}
            {#if r.long > 0}<span class="seg l" style:flex={r.long}></span>{/if}
          </span>
          <span class="nums">
            <span><i class="dot s"></i>{t('split.short', { n: r.short })}</span>
            <span><i class="dot l"></i>{t('split.long', { n: r.long })}</span>
            {#if r.unknown > 0}<span class="muted">
                {t('split.unknown', { n: r.unknown })}
              </span>{/if}
          </span>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="note">{t('split.noLengths')}</p>
  {/if}
</div>

<style>
  .split {
    margin: 0 0 var(--space-6);
    font-size: var(--text-md);
    font-variant-numeric: tabular-nums;
  }
  .split.card {
    margin: 0;
  }
  .headline {
    margin: 0 0 var(--space-5);
    font-family: var(--font-display);
    font-size: var(--text-22);
    line-height: var(--leading-snug);
    font-weight: 400;
    text-wrap: balance;
  }
  .card .headline {
    margin: 0 0 var(--space-4);
    font-family: inherit;
    font-size: var(--text-base);
    font-weight: 700;
    line-height: var(--leading-snug);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-5);
  }
  li {
    display: grid;
    gap: var(--space-2);
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-3);
  }
  .card .top {
    font-size: var(--text-sm);
    font-weight: 700;
  }
  .label {
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .card .label {
    color: inherit;
  }
  .ratio {
    font-size: var(--text-base);
    font-weight: 800;
  }
  .card .ratio {
    font-size: var(--text-sm);
    font-weight: 700;
    color: var(--ink-2);
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    font-size: var(--text-sm);
  }
  .card .nums {
    color: var(--ink-2);
    font-weight: 600;
  }
  .card .nums > span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .dot {
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-right: var(--space-2);
    border-radius: 50%;
  }
  .card .dot {
    width: 0.625rem;
    height: 0.625rem;
    margin-right: 0;
  }
  .muted,
  .note {
    color: var(--muted);
  }
  .card .note {
    font-size: var(--text-base);
  }
  .bar {
    display: flex;
    gap: var(--space-1);
    height: 1rem;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--tint);
  }
  .card .bar {
    overflow: visible;
    border-radius: 0;
    background: none;
  }
  .seg {
    display: block;
    border-radius: var(--radius-full);
    transform-origin: 0 50%;
  }
  .card .seg {
    min-width: 0.5rem;
  }
  .seg.s,
  .dot.s {
    background: var(--orange);
  }
  .seg.l,
  .dot.l {
    background: var(--blue);
  }

  /* Classic design */
  :global([data-design='classic']) .headline {
    font-family: inherit;
    font-size: var(--text-xl);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
    font-weight: 700;
  }
  :global([data-design='classic']) .ratio {
    font-weight: 650;
  }
  :global([data-design='classic']) .bar {
    gap: var(--space-half);
    height: 0.75rem;
  }
  :global([data-design='classic']) .seg.s,
  :global([data-design='classic']) .dot.s {
    background: var(--short);
  }
  :global([data-design='classic']) .seg.l,
  :global([data-design='classic']) .dot.l {
    background: var(--long);
  }
  :global([data-design='classic']) .seg {
    border-radius: 0;
  }
</style>
