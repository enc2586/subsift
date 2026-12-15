<script lang="ts">
  /**
   * Before the first card: choose which suggestion groups to swipe and which to decide up front.
   * The suggested plan swipes only 뜸함 / 보통. The split bar follows every change on the
   * `fill` spring and the card count rolls, each group shows its channels as a row of profiles,
   * and (i) explains the group's rule. Nothing is unsubscribed here: decided groups only fill the lists
   * the result screen shows.
   */
  import { onMount } from 'svelte'
  import { slide } from 'svelte/transition'
  import { getSettings, putSettings } from '../../lib/db'
  import type { DeckState } from '../../lib/deck.svelte'
  import { l, t } from '../../lib/i18n.svelte'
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
  import { springFor } from '../../lib/motion'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { sortChannels } from '../../lib/stats'
  import type { SortMode } from '../../lib/stats'
  import type { Suggestion } from '../../lib/types'
  import { SUGGESTION_KEY } from '../Card.svelte'
  import Header from '../Header.svelte'
  import Icon from '../Icon.svelte'
  import Roll from '../Roll.svelte'
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'
  import AvatarRail from './AvatarRail.svelte'
  import CriteriaSheet from './CriteriaSheet.svelte'
  import Segmented from './Segmented.svelte'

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
  const ACTIONS: { value: GroupAction; label: string; tone: 'unsub' | 'sift' | 'keep' }[] =
    $derived([
      { value: 'unsub', label: t('verdict.unsub'), tone: 'unsub' },
      { value: 'sift', label: t('plan.siftShort'), tone: 'sift' },
      { value: 'keep', label: t('verdict.keep'), tone: 'keep' },
    ])

  function choose(next: PlanPreset) {
    mode = next
    if (next === 'recommended') plan = { ...RECOMMENDED_PLAN }
    else if (next === 'all') plan = { ...SIFT_ALL_PLAN }
  }

  function setAction(g: Suggestion, a: GroupAction) {
    plan = { ...plan, [g]: a }
    // Editing a group by hand is the 직접 설정 mode, whatever the preset was.
    mode = 'custom'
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

  // The bar's two inner boundaries and its filled end (fractions of its width) follow the plan on
  // the `fill` spring. All start at 0, so the split draws in once when the screen opens.
  const FILL = springFor('fill')
  const b1 = new SpringValue(0, FILL)
  const b2 = new SpringValue(0, FILL)
  const b3 = new SpringValue(0, FILL)
  $effect(() => {
    const n = Math.max(1, total)
    const instant = reducedMotion.current
    b1.set(totals.unsub / n, instant)
    b2.set((totals.unsub + totals.sift) / n, instant)
    b3.set(1, instant)
  })
  $effect(() => () => [b1, b2, b3].forEach((s) => s.stop()))

  let barWidth = $state(0)
  /** Four px between neighbouring segments: two off each side of an inner boundary. */
  const clips = $derived.by(() => {
    const W = barWidth
    const end = Math.max(0, b3.current * W)
    const x1 = Math.min(Math.max(0, b1.current * W), end)
    const x2 = Math.min(Math.max(x1, b2.current * W), end)
    const gap = (x: number) => (x > 0.5 && x < end - 0.5 ? 2 : 0)
    const clip = (left: number, right: number) =>
      right - left <= 0.5
        ? `inset(0 ${W / 2}px 0 ${W / 2}px)`
        : `inset(0 ${(W - right).toFixed(2)}px 0 ${left.toFixed(2)}px round 9999px)`
    return [
      clip(0, x1 - gap(x1)),
      clip(x1 + gap(x1), x2 - gap(x2)),
      clip(x2 + gap(x2), end),
    ] as const
  })

  /** The headline split around its number, which rolls (the rest of the sentence stays put). */
  const hero = $derived.by(() => {
    const n = totals.sift
    if (n === 0) {
      const text = t('plan.heroNone')
      return { before: text, after: '', figure: false, text }
    }
    const text = n >= total ? t('plan.heroAll', { n }) : t('plan.heroSome', { n })
    const figure = l().num(n)
    const at = text.indexOf(figure)
    if (at < 0) return { before: text, after: '', figure: false, text }
    return { before: text.slice(0, at), after: text.slice(at + figure.length), figure: true, text }
  })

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

  <section class="choose enter">
    <Segmented options={PRESETS} value={mode} onchange={choose} label={t('plan.presetLabel')} />
    {#key mode}
      <p class="hint">{t(HINT[mode])}</p>
    {/key}
  </section>

  <section class="key enter" style:--i="1" aria-labelledby="plan-hero">
    <h2 id="plan-hero" class="tnum font-display text-34 leading-tight">
      <span aria-hidden="true">
        {hero.before}{#if hero.figure}<span class="blue">
            <Roll value={totals.sift} from={0} format={(n) => l().num(n)} />
          </span>{/if}{hero.after}
      </span>
      <span class="sr-only" aria-live="polite">{hero.text}</span>
    </h2>
    <p class="of tnum">{t('plan.of', { n: total })}</p>
    <div
      class="bar"
      role="img"
      bind:clientWidth={barWidth}
      aria-label={t('plan.barLabel', {
        unsub: totals.unsub,
        sift: totals.sift,
        keep: totals.keep,
      })}
    >
      <span class="seg unsub" style:clip-path={clips[0]}></span>
      <span class="seg sift" style:clip-path={clips[1]}></span>
      <span class="seg keep" style:clip-path={clips[2]}></span>
    </div>
    <ul class="legend" aria-hidden="true">
      <li><span class="dot unsub"></span>{t('verdict.unsub')}<b class="tnum">{totals.unsub}</b></li>
      <li><span class="dot sift"></span>{t('plan.siftShort')}<b class="tnum">{totals.sift}</b></li>
      <li><span class="dot keep"></span>{t('verdict.keep')}<b class="tnum">{totals.keep}</b></li>
    </ul>
  </section>

  <section class="section enter" style:--i="2">
    <h2 class="section-title">{t('plan.groups')}</h2>
    <ul class="groups">
      {#each visible as g (g)}
        {@const name = t(SUGGESTION_KEY[g])}
        <li class="group">
          <div class="head">
            <span class="name font-display text-22 leading-snug">{name}</span>
            <span class="count tnum font-display text-22 leading-snug">{groups[g].length}</span>
            <button
              class="info"
              type="button"
              aria-label={t('plan.criteriaOf', { name })}
              onclick={() => (info = g)}
            >
              <Icon name="info" size={22} />
            </button>
            <div class="pick">
              <Segmented
                small
                options={ACTIONS}
                value={plan[g]}
                onchange={(a) => setAction(g, a)}
                label={t('plan.actionFor', { name })}
              />
            </div>
          </div>
          <AvatarRail channels={groups[g]} />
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

  <div class="footer">
    {#if totals.unsub > 0}
      <p class="reassure small">
        <Icon name="undo" size={16} />
        <span>{t('plan.reassure')}</span>
      </p>
    {/if}
    <Button block size="lg" onclick={start} disabled={busy}>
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
    color: var(--ink-2);
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    text-wrap: balance;
    word-break: keep-all;
    animation: hint-in var(--dur) var(--ease-out);
  }
  @keyframes hint-in {
    from {
      opacity: 0;
      transform: translate3d(0, 4px, 0);
    }
  }

  .key h2 {
    margin: 0;
    word-break: keep-all;
  }
  .blue {
    color: var(--blue);
  }
  .of {
    margin: var(--space-half) 0 0;
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }
  .bar {
    position: relative;
    height: 1rem;
    margin-top: var(--space-4);
  }
  .seg {
    position: absolute;
    inset: 0;
    border-radius: var(--radius-full);
    will-change: clip-path;
  }
  .seg.unsub,
  .dot.unsub {
    background: var(--red);
  }
  .seg.sift,
  .dot.sift {
    background: var(--blue);
  }
  .seg.keep,
  .dot.keep {
    background: var(--green);
  }
  .legend {
    list-style: none;
    margin: var(--space-3) 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    color: var(--ink-2);
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  .legend b {
    color: var(--ink);
    font-weight: 800;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }

  /* Reading cards: 2px line, no lip. */
  .groups {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .group {
    padding: var(--space-4);
    border: 2px solid var(--line);
    border-radius: var(--radius-xl);
    background: var(--surface);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin-bottom: var(--space-3);
  }
  .name {
    color: var(--ink);
    white-space: nowrap;
  }
  .count {
    margin-inline-start: var(--space-half);
    color: var(--ink-3);
  }
  /* 48px hit area around a 22px glyph, without making the row taller. */
  .info {
    display: grid;
    place-items: center;
    flex: none;
    width: 3rem;
    height: 3rem;
    margin: calc(var(--space-3) * -1) calc(var(--space-2) * -1);
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--ink-3);
    cursor: pointer;
  }
  .info:active {
    color: var(--ink-2);
  }
  .info:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: -6px;
  }
  /* Beside the name when there is room, otherwise a full row of its own. */
  .pick {
    flex: 1 1 13rem;
    min-width: 0;
  }

  .order label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    width: 100%;
  }
  .order .first {
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .first-rail {
    min-width: 0;
    flex: 1;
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
    z-index: 10;
    margin: 0 calc(-1 * max(1.25rem, env(safe-area-inset-right))) 0
      calc(-1 * max(1.25rem, env(safe-area-inset-left)));
    padding: var(--space-3) max(1.25rem, env(safe-area-inset-right))
      max(1.25rem, env(safe-area-inset-bottom)) max(1.25rem, env(safe-area-inset-left));
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    border-top: 2px solid var(--line);
    background: var(--bg);
  }
  .reassure {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: 0;
    color: var(--ink-2);
    line-height: var(--leading-normal);
  }
  .reassure :global(.icon) {
    flex: none;
    margin-top: var(--space-half);
  }
  @media (prefers-reduced-motion: reduce) {
    .hint,
    .first-rail {
      animation: none;
    }
  }
</style>
