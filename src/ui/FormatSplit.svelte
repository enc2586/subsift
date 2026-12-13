<script lang="ts">
  import { SHORTS_MAX_SECONDS } from '../lib/analysis'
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
          <span class="label">{r.label}</span>
          <span class="nums">
            <span><i class="s"></i>{t('split.short', { n: r.short })}</span>
            <span><i class="l"></i>{t('split.long', { n: r.long })}</span>
            {#if unknown(r) > 0}<span class="muted">
                {t('split.unknown', { n: unknown(r) })}
              </span>{/if}
          </span>
          <span class="bar" aria-hidden="true">
            {#if known > 0}
              <span class="s" style:width="{(r.short / known) * 100}%"></span>
              <span class="l" style:width="{(r.long / known) * 100}%"></span>
            {/if}
          </span>
          {#if known > 0}<span class="sr-only">
              {t('split.ratio', { pct: pct(r.short / known) })}
            </span>{/if}
        </li>
      {/each}
    </ul>
    <p class="note">{t('split.rule', { n: SHORTS_MAX_SECONDS / 60 })}</p>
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
    margin: 0 0 var(--space-3);
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-3);
  }
  li {
    display: grid;
    gap: var(--space-2);
  }
  .label {
    font-size: var(--text-xs);
    color: var(--muted);
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }
  i {
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-right: var(--space-2);
    border-radius: 50%;
  }
  .muted,
  .note {
    color: var(--muted);
  }
  .bar {
    display: flex;
    gap: var(--space-half);
    height: 0.375rem;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--surface-2);
  }
  .s {
    background: var(--short);
  }
  .l {
    background: var(--long);
  }
  .note {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xs);
  }
</style>
