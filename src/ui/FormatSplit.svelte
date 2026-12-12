<script lang="ts">
  import { SHORTS_MAX_SECONDS } from '../lib/analysis'
  import { count, pct } from '../lib/format'
  import { formatLean, LEAN_LABEL } from '../lib/format-split'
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
    <p class="headline">{lead.label}에는 {LEAN_LABEL[lean]}.</p>
    <ul>
      {#each rows as r (r.label)}
        {@const known = r.short + r.long}
        <li>
          <span class="label">{r.label}</span>
          <span class="nums">
            <span><i class="s"></i>숏폼 {count(r.short)}회</span>
            <span><i class="l"></i>롱폼 {count(r.long)}회</span>
            {#if unknown(r) > 0}<span class="muted">모름 {count(unknown(r))}회</span>{/if}
          </span>
          <span class="bar" aria-hidden="true">
            {#if known > 0}
              <span class="s" style:width="{(r.short / known) * 100}%"></span>
              <span class="l" style:width="{(r.long / known) * 100}%"></span>
            {/if}
          </span>
          {#if known > 0}<span class="sr-only">숏폼 비율 {pct(r.short / known)}</span>{/if}
        </li>
      {/each}
    </ul>
    <p class="note">{SHORTS_MAX_SECONDS / 60}분 이하 영상을 숏폼으로 세요.</p>
  {:else}
    <p class="note">
      영상 길이를 몰라서 숏폼과 롱폼을 나눌 수 없어요. API 키로 상세 분석을 하면 나와요.
    </p>
  {/if}
</div>

<style>
  .split {
    margin: 0 0 1.5rem;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  .headline {
    margin: 0 0 0.75rem;
    font-weight: 600;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  li {
    display: grid;
    gap: 0.375rem;
  }
  .label {
    font-size: 0.75rem;
    color: var(--muted);
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }
  i {
    display: inline-block;
    width: 0.5rem;
    height: 0.5rem;
    margin-right: 0.375rem;
    border-radius: 50%;
  }
  .muted,
  .note {
    color: var(--muted);
  }
  .bar {
    display: flex;
    gap: 2px;
    height: 0.375rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--surface-2);
  }
  .s {
    background: var(--accent);
  }
  .l {
    background: var(--muted);
  }
  .note {
    margin: 0.5rem 0 0;
    font-size: 0.75rem;
  }
</style>
