<script lang="ts">
  import { pct } from '../lib/format'
  import { formatLean, LEAN_KEY } from '../lib/format-split'
  import { t } from '../lib/i18n.svelte'
  import type { FormatCounts } from '../lib/types'

  interface Props {
    /** The first row with a classified watch decides the headline. */
    rows: (FormatCounts & { label: string; total: number })[]
  }

  let { rows }: Props = $props()

  const lead = $derived(rows.find((r) => r.short + r.long > 0))
  const lean = $derived(lead ? formatLean(lead) : null)
  const unknown = (r: Props['rows'][number]) => r.total - r.short - r.long
</script>

<div class="split">
  {#if lead && lean}
    <p class="headline">{t('split.headline', { label: lead.label, lean: t(LEAN_KEY[lean]) })}</p>
    <ul>
      {#each rows as r (r.label)}
        {@const known = r.short + r.long}
        <li>
          <div class="top">
            <span class="label">{r.label}</span>
            {#if known > 0}
              <span class="ratio">{t('split.ratio', { pct: pct(r.short / known) })}</span>
            {/if}
          </div>
          <span class="bar" aria-hidden="true">
            {#if known > 0}
              <span class="s" style:width="{(r.short / known) * 100}%"></span>
              <span class="l" style:width="{(r.long / known) * 100}%"></span>
            {/if}
          </span>
          <span class="nums">
            <span><i class="s"></i>{t('split.short', { n: r.short })}</span>
            <span><i class="l"></i>{t('split.long', { n: r.long })}</span>
            {#if unknown(r) > 0}<span class="muted">
                {t('split.unknown', { n: unknown(r) })}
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
  .headline {
    margin: 0 0 var(--space-5);
    font-family: var(--font-display);
    font-size: var(--text-22);
    line-height: var(--leading-snug);
    font-weight: 400;
    text-wrap: balance;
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
  .label {
    font-size: var(--text-sm);
    color: var(--muted);
  }
  .ratio {
    font-size: var(--text-base);
    font-weight: 800;
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    font-size: var(--text-sm);
  }
  i {
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-right: var(--space-2);
    border-radius: 50%;
  }
  i.s {
    background: var(--orange);
  }
  i.l {
    background: var(--blue);
  }
  .muted,
  .note {
    color: var(--muted);
  }
  .bar {
    display: flex;
    gap: var(--space-1);
    height: 1rem;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--tint);
  }
  .bar .s {
    background: var(--orange);
    border-radius: var(--radius-full);
  }
  .bar .l {
    background: var(--blue);
    border-radius: var(--radius-full);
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
  :global([data-design='classic']) .s {
    background: var(--short);
  }
  :global([data-design='classic']) .l {
    background: var(--long);
  }
  :global([data-design='classic']) .bar .s,
  :global([data-design='classic']) .bar .l {
    border-radius: 0;
  }
</style>
