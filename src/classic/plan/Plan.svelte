<script lang="ts">
  /**
   * Before the first card: choose which suggestion groups to swipe and which to decide up front.
   * The suggested plan swipes only 뜸함 / 보통. The split bar and the card count follow every
   * change on a spring, each group shows its channels as a drifting strip of avatars, and (i)
   * explains the group's rule. Nothing is unsubscribed here: decided groups only fill the lists
   * the result screen shows.
   */
  import { onMount } from 'svelte'
  import { slide } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { getSettings, putSettings } from '../../lib/db'
  import type { DeckState } from '../../lib/deck.svelte'
  import { t } from '../../lib/i18n.svelte'
  import type { PlainKey } from '../../lib/i18n.svelte'
  import {
    groupChannels,
    PLAN_GROUPS,
    planTotals,
    presetOf,
    RECOMMENDED_PLAN,
    SIFT_ALL_PLAN,
  } from '../../lib/sift-plan'
  import type { GroupAction, PlanPreset, SiftPlan } from '../../lib/sift-plan'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { sortChannels } from '../../lib/stats'
  import type { SortMode } from '../../lib/stats'
  import type { Suggestion } from '../../lib/types'
  import { SUGGESTION_KEY } from '../../ui/Card.svelte'
  import Header from '../../ui/Header.svelte'
  import Icon from '../../ui/Icon.svelte'
  import type { IconName } from '../../ui/Icon.svelte'
  import { reducedMotion } from '../../ui/onboarding/motion.svelte'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'
  import AvatarRail from './AvatarRail.svelte'
  import CriteriaSheet from './CriteriaSheet.svelte'
  import Segmented from '../../ui/plan/Segmented.svelte'

  let {
    deck,
    onback,
    onstarted,
    onsettings,
  }: {
    deck: DeckState
    onback: () => void
    /** The plan is applied; go to the deck, or to the result when nothing is left to swipe. */
    onstarted: (next: 'deck' | 'result') => void
    onsettings: () => void
  } = $props()

  let plan = $state<SiftPlan>({ ...RECOMMENDED_PLAN })
  /** The control's own selection: 'custom' stays open even when edits happen to match a preset. */
  let mode = $state<PlanPreset>('recommended')
  let busy = $state(false)
  let info = $state<Suggestion | null>(null)
  let sortMode = $state<SortMode>('suggestion')
  let seed = $state(0)

  onMount(() => {
    void getSettings().then((s) => {
      plan = s.siftPlan
      mode = presetOf(s.siftPlan)
      sortMode = s.sortMode
      seed = s.shuffleSeed
    })
  })

  const SORTS: [SortMode, PlainKey][] = [
    ['suggestion', 'settings.sortSuggestion'],
    ['most', 'settings.sortMost'],
    ['name', 'settings.sortName'],
    ['random', 'settings.sortRandom'],
  ]

  function changeSort() {
    // A fresh shuffle each time 랜덤 is picked here, as in 설정.
    if (sortMode === 'random') seed = crypto.getRandomValues(new Uint32Array(1))[0]!
  }

  const PRESETS: { value: PlanPreset; label: string }[] = $derived([
    { value: 'recommended', label: t('plan.recommended') },
    { value: 'all', label: t('plan.all') },
    { value: 'custom', label: t('plan.custom') },
  ])
  const HINT: Record<PlanPreset, PlainKey> = {
    recommended: 'plan.recommendedHint',
    all: 'plan.allHint',
    custom: 'plan.customHint',
  }
  const ACTIONS: { value: GroupAction; label: string; tone?: 'unsub' | 'keep' }[] = $derived([
    { value: 'unsub', label: t('verdict.unsub'), tone: 'unsub' },
    { value: 'sift', label: t('plan.siftShort') },
    { value: 'keep', label: t('verdict.keep'), tone: 'keep' },
  ])
  const OUTCOME: Record<GroupAction, { icon: IconName; key: PlainKey }> = {
    unsub: { icon: 'x', key: 'classic.plan.toUnsub' },
    sift: { icon: 'cards', key: 'plan.sift' },
    keep: { icon: 'check', key: 'classic.plan.toKeep' },
  }

  function choose(next: PlanPreset) {
    mode = next
    if (next === 'recommended') plan = { ...RECOMMENDED_PLAN }
    else if (next === 'all') plan = { ...SIFT_ALL_PLAN }
  }

  function setAction(g: Suggestion, a: GroupAction) {
    plan = { ...plan, [g]: a }
  }

  const groups = $derived(groupChannels(deck.channels))
  const visible = $derived(PLAN_GROUPS.filter((g) => groups[g].length > 0))
  const total = $derived(deck.channels.length)
  const totals = $derived(planTotals(deck.channels, plan, deck.decisions))
  /** The cards the deck will open with, in the chosen order: a preview of what sorting does. */
  const firstCards = $derived.by(() => {
    const left = deck.channels.filter((c) => {
      const d = deck.decisions.get(c.channelId)?.decision
      return plan[c.suggestion] === 'sift' && d !== 'keep' && d !== 'unsub'
    })
    return sortChannels(left, sortMode, seed).slice(0, 8)
  })

  // The bar's three shares (in %) and the card count follow the plan on springs. They start
  // empty so the split draws in once when the screen opens.
  const unsubW = new SpringValue(0)
  const siftW = new SpringValue(0)
  const keepW = new SpringValue(0)
  const cards = new SpringValue(0)
  $effect(() => {
    const n = Math.max(1, total)
    const instant = reducedMotion.current
    unsubW.set((totals.unsub / n) * 100, instant)
    siftW.set((totals.sift / n) * 100, instant)
    keepW.set((totals.keep / n) * 100, instant)
    cards.set(totals.sift, instant)
  })
  $effect(() => () => [unsubW, siftW, keepW, cards].forEach((s) => s.stop()))

  const shownCards = $derived(Math.round(cards.current))
  const hero = (n: number) =>
    n === 0
      ? t('plan.heroNone')
      : n >= total
        ? t('classic.plan.heroAll', { n })
        : t('classic.plan.heroSome', { n })

  async function start() {
    if (busy) return
    busy = true
    try {
      const s = await getSettings()
      await putSettings({ ...s, siftPlan: $state.snapshot(plan), sortMode, shuffleSeed: seed })
      deck.resort(sortMode, seed)
      await deck.applyPlan($state.snapshot(plan))
      onstarted(deck.done ? 'result' : 'deck')
    } finally {
      busy = false
    }
  }
</script>

<main class="screen plan">
  <Header title={t('plan.title')} back={onback} backLabel={t('common.toSummary')} />

  <section class="choose">
    <Segmented options={PRESETS} value={mode} onchange={choose} label={t('plan.presetLabel')} />
    {#key mode}
      <p class="hint muted">{t(HINT[mode])}</p>
    {/key}
  </section>

  <section class="hero" aria-labelledby="plan-hero">
    <p class="of muted small tnum">{t('plan.of', { n: total })}</p>
    <h2 id="plan-hero" class="tnum">
      <span aria-hidden="true">{hero(shownCards)}</span>
      <span class="sr-only" aria-live="polite">{hero(totals.sift)}</span>
    </h2>
    <div
      class="bar"
      role="img"
      aria-label={t('plan.barLabel', {
        unsub: totals.unsub,
        sift: totals.sift,
        keep: totals.keep,
      })}
    >
      <span class="seg unsub" style:width="{unsubW.current}%"></span>
      <span class="seg sift" style:width="{siftW.current}%"></span>
      <span class="seg keep" style:width="{keepW.current}%"></span>
    </div>
    <ul class="legend" aria-hidden="true">
      <li><span class="dot unsub"></span>{t('verdict.unsub')}<b class="tnum">{totals.unsub}</b></li>
      <li><span class="dot sift"></span>{t('plan.sift')}<b class="tnum">{totals.sift}</b></li>
      <li><span class="dot keep"></span>{t('verdict.keep')}<b class="tnum">{totals.keep}</b></li>
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">{t('plan.groups')}</h2>
    <ul class="list groups">
      {#each visible as g (g)}
        {@const name = t(SUGGESTION_KEY[g])}
        {@const out = OUTCOME[plan[g]]}
        <li class={['group', plan[g]]}>
          <div class="head">
            <span class="name">{name}</span>
            <span class="count muted tnum">{t('plan.count', { n: groups[g].length })}</span>
            <button
              class="info"
              type="button"
              aria-label={t('plan.criteriaOf', { name })}
              onclick={() => (info = g)}
            >
              <Icon name="info" size={18} />
            </button>
            {#if mode !== 'custom'}
              <span class={['outcome', plan[g]]}>
                <Icon name={out.icon} size={16} />
                {t(out.key)}
              </span>
            {/if}
          </div>
          <AvatarRail channels={groups[g]} />
          {#if mode === 'custom'}
            <div
              class="pick"
              transition:slide={{ duration: reducedMotion.current ? 0 : 220, easing: cubicOut }}
            >
              <Segmented
                small
                options={ACTIONS}
                value={plan[g]}
                onchange={(a) => setAction(g, a)}
                label={t('plan.actionFor', { name })}
              />
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  </section>

  {#if totals.sift > 0}
    <section class="section" transition:slide={{ duration: reducedMotion.current ? 0 : 220 }}>
      <h2 class="section-title">{t('plan.order')}</h2>
      <ul class="list order">
        <li>
          <label>
            <span>{t('settings.sorting')}</span>
            <NativeSelect bind:value={sortMode} onchange={changeSort}>
              {#each SORTS as [v, k] (v)}<option value={v}>{t(k)}</option>{/each}
            </NativeSelect>
          </label>
        </li>
        <li class="first">
          <span class="muted small">{t('plan.firstCards')}</span>
          {#key `${sortMode}:${seed}:${firstCards.map((c) => c.channelId).join()}`}
            <div class="first-rail"><AvatarRail channels={firstCards} /></div>
          {/key}
        </li>
      </ul>
    </section>
  {/if}

  <div class="footer material">
    {#if totals.unsub > 0}
      <p class="reassure small muted">
        <Icon name="undo" size={16} />
        <span>{t('classic.plan.reassure')}</span>
      </p>
    {/if}
    <Button block onclick={start} disabled={busy}>
      {totals.sift > 0 ? t('plan.start', { n: totals.sift }) : t('plan.startNone')}
    </Button>
  </div>
</main>

{#if info}
  <CriteriaSheet
    group={info}
    count={groups[info].length}
    thresholds={deck.thresholds}
    asOf={deck.now}
    onclose={() => (info = null)}
    onsettings={() => {
      info = null
      onsettings()
    }}
  />
{/if}

<style>
  .plan {
    padding-bottom: 0;
  }
  .choose {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .hint {
    margin: 0;
    padding: 0 var(--space-1);
    font-size: var(--text-base);
    animation: hint-in var(--dur) var(--ease-out);
  }
  @keyframes hint-in {
    from {
      opacity: 0;
      transform: translate3d(0, 4px, 0);
    }
  }

  .hero {
    padding: 0 var(--space-1);
  }
  .of {
    margin: 0 0 var(--space-1);
    letter-spacing: var(--tracking-wide);
  }
  .hero h2 {
    margin: 0 0 var(--space-4);
    font-size: clamp(1.625rem, 5.5vw, 2.125rem);
    font-weight: 700;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }
  .bar {
    display: flex;
    height: 12px;
    border-radius: var(--radius-xs);
    overflow: hidden;
    background: var(--surface-2);
  }
  .seg {
    flex: none;
    height: 100%;
  }
  /* A hairline of background between neighbours, drawn inside so widths still add to 100%. */
  .seg + .seg {
    box-shadow: inset 2px 0 0 var(--bg);
  }
  /* Muted like the summary's bars: decision colours, but not shouting. */
  .seg.unsub,
  .dot.unsub {
    background: color-mix(in srgb, var(--unsub) 80%, var(--surface));
  }
  .seg.sift,
  .dot.sift {
    background: color-mix(in srgb, var(--fg) 72%, var(--surface));
  }
  .seg.keep,
  .dot.keep {
    background: color-mix(in srgb, var(--keep) 80%, var(--surface));
  }
  .legend {
    list-style: none;
    margin: var(--space-3) 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-5);
    font-size: var(--text-md);
    color: var(--muted);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .legend b {
    color: var(--fg);
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
  }

  .groups > li.group {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    padding-block: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0 var(--space-2);
    min-height: 32px;
  }
  .name {
    font-weight: 600;
  }
  .count {
    font-size: var(--text-md);
  }
  /* 48px hit area around an 18px glyph, without pushing the row taller. */
  .info {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    margin: calc(var(--space-2) * -1) calc(var(--space-3) * -1);
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted);
    border-radius: 50%;
    cursor: pointer;
  }
  .info:active {
    opacity: 0.5;
  }
  .info:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -8px;
  }
  .outcome {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-md);
    font-weight: 550;
    color: var(--muted);
    animation: hint-in var(--dur) var(--ease-out);
  }
  .outcome.unsub {
    color: var(--unsub);
  }
  .outcome.keep {
    color: var(--keep);
  }
  .pick {
    padding-top: var(--space-1);
  }
  .order label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    width: 100%;
  }
  .order > li:has(label) {
    padding-block: var(--space-2);
  }
  .order .first {
    justify-content: space-between;
    flex-wrap: wrap;
  }
  /* The new order arrives as one quick cross-fade, left to right. */
  .first-rail {
    min-width: 0;
    animation: order-in var(--dur) var(--ease-out);
  }
  @keyframes order-in {
    from {
      opacity: 0;
      transform: translate3d(-6px, 0, 0);
    }
  }

  .footer {
    position: sticky;
    bottom: 0;
    margin: 0 calc(-1 * max(1rem, env(safe-area-inset-right))) 0
      calc(-1 * max(1rem, env(safe-area-inset-left)));
    padding: var(--space-3) max(1rem, env(safe-area-inset-right))
      max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .reassure {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    line-height: var(--leading-normal);
  }
  .reassure :global(.icon) {
    flex: none;
    margin-top: var(--space-half);
  }
  @media (prefers-reduced-motion: reduce) {
    .hint,
    .outcome,
    .first-rail {
      animation: none;
    }
  }
</style>
