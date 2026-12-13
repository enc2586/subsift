<script lang="ts">
  /** What puts a channel in a suggestion group: a timeline sketch and the rule with its numbers. */
  import { l, t } from '../../lib/i18n.svelte'
  import { INACTIVE_DAYS } from '../../lib/stats'
  import type { Thresholds } from '../../lib/stats'
  import type { Suggestion } from '../../lib/types'
  import { Button } from '$ui/primitives/button'
  import { SUGGESTION_KEY } from '../Card.svelte'
  import CriteriaArt from './CriteriaArt.svelte'

  let {
    group,
    count,
    thresholds,
    asOf,
    onclose,
    onsettings,
  }: {
    group: Suggestion
    count: number
    thresholds: Thresholds
    /** Reference time of the stats (the last day of the watch history). */
    asOf: number
    onclose: () => void
    onsettings: () => void
  } = $props()

  const rule = $derived.by(() => {
    switch (group) {
      case 'never':
        return t('crit.never')
      case 'stale':
        return t('crit.stale', { days: thresholds.staleDays })
      case 'inactive':
        return t('crit.inactive', { days: INACTIVE_DAYS })
      case 'rare':
        return t('crit.rare', { n: thresholds.rareMax })
      case 'neutral':
        return t('crit.neutral')
      case 'frequent':
        return t('crit.frequent', {
          n: thresholds.frequent90d,
          p: Math.round(thresholds.frequentTopRatio * 100),
        })
    }
  })

  function modal(node: HTMLDialogElement) {
    if (!node.open) node.showModal()
    node.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      if (node.open) node.close()
    }
  }
</script>

<dialog
  class="crit modal-surface"
  aria-labelledby="crit-title"
  aria-describedby="crit-rule"
  {@attach modal}
  {onclose}
  onclick={(e) => {
    if (e.target === e.currentTarget) onclose()
  }}
>
  <div class="inner">
    <h2 id="crit-title">
      {t(SUGGESTION_KEY[group])}
      <span class="muted tnum">{t('plan.count', { n: count })}</span>
    </h2>
    <div class="figure">
      {#key group}<CriteriaArt {group} {thresholds} />{/key}
    </div>
    <p id="crit-rule" class="rule">{rule}</p>
    <p class="muted small">{t('crit.asOf', { date: l().date(asOf) })}</p>
    <div class="actions">
      <Button variant="outline" onclick={onsettings}>{t('crit.edit')}</Button>
      <Button data-autofocus onclick={onclose}>{t('common.close')}</Button>
    </div>
  </div>
</dialog>

<style>
  .crit {
    width: min(26rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    color: var(--fg);
  }
  .crit::backdrop {
    background: var(--scrim);
  }
  .inner {
    padding: var(--space-6);
  }
  h2 {
    margin: 0;
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    font-size: var(--text-xl);
    letter-spacing: var(--tracking-snug);
    line-height: var(--leading-tight);
  }
  h2 .muted {
    font-size: var(--text-base);
    font-weight: 500;
  }
  .figure {
    margin: var(--space-6) 0 var(--space-4);
  }
  .rule {
    margin: 0 0 var(--space-2);
    line-height: var(--leading-normal);
  }
  .small {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-6);
  }
</style>
