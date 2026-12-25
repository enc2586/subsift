<script lang="ts">
  /**
   * Before the first card: choose which suggestion groups to swipe and which to decide up front.
   * The suggested plan swipes only 뜸하게 봄 / 가끔 봄. The split bar follows every change on the
   * `fill` spring and the card count rolls, each group shows its channels as a row of profiles,
   * and (i) explains the group's rule. Nothing is unsubscribed here: decided groups only fill the lists
   * the result screen shows.
   * Classic: the bar and the card count follow plain springs, each group shows its outcome until
   * 직접 설정 opens its decision control below a drifting strip of avatars.
   */
  import { onMount, untrack } from 'svelte'
  import { slide } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { getSettings, putSettings } from '../../lib/db'
  import type { DeckState } from '../../lib/deck.svelte'
  import { CLASSIC } from '../../lib/design'
  import { l, t } from '../../lib/i18n.svelte'
  import { appToast } from '../../lib/app-toast.svelte'
  import type { PlainKey } from '../../lib/i18n.svelte'
  import {
    groupChannels,
    historyDays,
    PLAN_GROUPS,
    planFor,
    planTotals,
    presetOf,
    SHORT_HISTORY_DAYS,
    SIFT_ALL_PLAN,
  } from '../../lib/sift-plan'
  import type { GroupAction, PlanPreset, SiftPlan } from '../../lib/sift-plan'
  import { springFor } from '../../lib/motion'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { sortChannels } from '../../lib/stats'
  import type { SortMode } from '../../lib/stats'
  import type { Suggestion } from '../../lib/types'
  import { SUGGESTION_KEY } from '../../lib/assess'
  import Header from '../Header.svelte'
  import Icon from '../Icon.svelte'
  import type { IconName } from '../Icon.svelte'
  import Roll from '../Roll.svelte'
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { Alert, AlertDescription } from '$ui/primitives/alert'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'
  import AvatarRail from './AvatarRail.svelte'
  import CriteriaSheet from './CriteriaSheet.svelte'
  import Segmented from './Segmented.svelte'

  let {
    deck,
    firstAt,
    onback,
    onstarted,
    onsettings,
  }: {
    deck: DeckState
    /** First watch in the imported history (null without any). With `deck.now`, its span. */
    firstAt: number | null
    onback: () => void
    /** The plan is applied; go to the deck, or to the result when nothing is left to swipe. */
    onstarted: (next: 'deck' | 'result') => void
    onsettings: () => void
  } = $props()

  /** Days of history; a short one gets its own recommendation and a note at the top. */
  const days = $derived(historyDays(firstAt, deck.now))
  const short = $derived(days < SHORT_HISTORY_DAYS)
  const recommended = $derived(planFor(days))

  let plan = $state<SiftPlan>({ ...untrack(() => recommended) })
  /** The control's own selection: 'custom' stays open even when edits happen to match a preset. */
  let mode = $state<PlanPreset>('recommended')
  let busy = $state(false)
  let info = $state<Suggestion | null>(null)
  let sortMode = $state<SortMode>('suggestion')
  let seed = $state(0)

  onMount(() => {
    void getSettings().then((s) => {
      mode = presetOf(s.siftPlan)
      // A saved recommendation follows this history's length.
      plan = mode === 'recommended' ? { ...recommended } : s.siftPlan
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
  const ACTIONS: { value: GroupAction; label: string; tone?: 'unsub' | 'sift' | 'keep' }[] =
    $derived([
      { value: 'unsub', label: t('verdict.unsub'), tone: 'unsub' },
      { value: 'sift', label: t('plan.siftShort'), tone: CLASSIC ? undefined : 'sift' },
      { value: 'keep', label: t('verdict.keep'), tone: 'keep' },
    ])
  /** Classic: what a group's action does, shown beside its name outside 직접 설정. */
  const OUTCOME: Record<GroupAction, { icon: IconName; key: PlainKey }> = {
    unsub: { icon: 'x', key: 'classic.plan.toUnsub' },
    sift: { icon: 'cards', key: 'plan.sift' },
    keep: { icon: 'check', key: 'classic.plan.toKeep' },
  }

  function choose(next: PlanPreset) {
    mode = next
    if (next === 'recommended') plan = { ...recommended }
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
  // Classic: the three shares (in %) and the card count follow the default spring instead.
  const FILL = CLASSIC ? undefined : springFor('fill')
  const b1 = new SpringValue(0, FILL)
  const b2 = new SpringValue(0, FILL)
  const b3 = new SpringValue(0, FILL)
  /** Classic only: the card count in the headline. */
  const cards = new SpringValue(0)
  $effect(() => {
    const n = Math.max(1, total)
    const instant = reducedMotion.current
    if (CLASSIC) {
      b1.set((totals.unsub / n) * 100, instant)
      b2.set((totals.sift / n) * 100, instant)
      b3.set((totals.keep / n) * 100, instant)
      cards.set(totals.sift, instant)
      return
    }
    b1.set(totals.unsub / n, instant)
    b2.set((totals.unsub + totals.sift) / n, instant)
    b3.set(1, instant)
  })
  $effect(() => () => [b1, b2, b3, cards].forEach((s) => s.stop()))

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
  /** Classic: the headline for n cards; the shown number counts on the `cards` spring. */
  const classicHero = (n: number) =>
    n === 0
      ? t('plan.heroNone')
      : n >= total
        ? t('classic.plan.heroAll', { n })
        : t('classic.plan.heroSome', { n })
  const barLabel = $derived(
    t('plan.barLabel', { unsub: totals.unsub, sift: totals.sift, keep: totals.keep }),
  )

  async function start() {
    if (busy) return
    busy = true
    try {
      const s = await getSettings()
      await putSettings({ ...s, siftPlan: $state.snapshot(plan), sortMode, shuffleSeed: seed })
      deck.resort(sortMode, seed)
      await deck.applyPlan($state.snapshot(plan))
      onstarted(deck.done ? 'result' : 'deck')
    } catch {
      // Nothing was decided (the deck re-read what is stored): stay here so it can be tried again.
      appToast.show(t('decision.saveFailed'))
    } finally {
      busy = false
    }
  }
</script>

<main class="screen plan">
  <Header title={t('plan.title')} back={onback} backLabel={t('common.toSummary')} />

  {#if short}
    <Alert role={undefined} class="enter">
      <Icon name="info" size={16} />
      <AlertDescription class="tnum">{t('plan.shortHistory', { n: days })}</AlertDescription>
    </Alert>
  {/if}

  <section class="choose enter">
    <Segmented options={PRESETS} value={mode} onchange={choose} label={t('plan.presetLabel')} />
    {#key mode}
      <p class="hint">{t(HINT[mode])}</p>
    {/key}
  </section>

  {#snippet legend()}
    <ul class="legend" aria-hidden="true">
      <li><span class="dot unsub"></span>{t('verdict.unsub')}<b class="tnum">{totals.unsub}</b></li>
      <li>
        <span class="dot sift"></span>{t(CLASSIC ? 'plan.sift' : 'plan.siftShort')}<b class="tnum">
          {totals.sift}
        </b>
      </li>
      <li><span class="dot keep"></span>{t('verdict.keep')}<b class="tnum">{totals.keep}</b></li>
    </ul>
  {/snippet}

  {#if CLASSIC}
    <section class="hero" aria-labelledby="plan-hero">
      <p class="of muted small tnum">{t('plan.of', { n: total })}</p>
      <h2 id="plan-hero" class="tnum">
        <span aria-hidden="true">{classicHero(Math.round(cards.current))}</span>
        <span class="sr-only" aria-live="polite">{classicHero(totals.sift)}</span>
      </h2>
      <div class="bar" role="img" aria-label={barLabel}>
        <span class="seg unsub" style:width="{b1.current}%"></span>
        <span class="seg sift" style:width="{b2.current}%"></span>
        <span class="seg keep" style:width="{b3.current}%"></span>
      </div>
      {@render legend()}
    </section>
  {:else}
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
      <div class="bar" role="img" bind:clientWidth={barWidth} aria-label={barLabel}>
        <span class="seg unsub" style:clip-path={clips[0]}></span>
        <span class="seg sift" style:clip-path={clips[1]}></span>
        <span class="seg keep" style:clip-path={clips[2]}></span>
      </div>
      {@render legend()}
    </section>
  {/if}

  <section class="section enter" style:--i="2">
    <h2 class="section-title">{t('plan.groups')}</h2>
    <ul class={[CLASSIC && 'list', 'groups']}>
      {#each visible as g (g)}
        {@const name = t(SUGGESTION_KEY[g])}
        {#snippet pick()}
          <Segmented
            small
            options={ACTIONS}
            value={plan[g]}
            onchange={(a) => setAction(g, a)}
            label={t('plan.actionFor', { name })}
          />
        {/snippet}
        <li class={['group', CLASSIC && plan[g]]}>
          <div class="head">
            <span class={['name', !CLASSIC && 'font-display text-22 leading-snug']}>{name}</span>
            {#if CLASSIC}
              <span class="count muted tnum">{t('plan.count', { n: groups[g].length })}</span>
            {:else}
              <span class="count tnum font-display text-22 leading-snug">{groups[g].length}</span>
            {/if}
            <button
              class="info"
              type="button"
              aria-label={t('plan.criteriaOf', { name })}
              onclick={() => (info = g)}
            >
              <Icon name="info" size={CLASSIC ? 18 : 22} />
            </button>
            {#if !CLASSIC}
              <div class="pick">{@render pick()}</div>
            {:else if mode !== 'custom'}
              {@const out = OUTCOME[plan[g]]}
              <span class={['outcome', plan[g]]}>
                <Icon name={out.icon} size={16} />
                {t(out.key)}
              </span>
            {/if}
          </div>
          <AvatarRail channels={groups[g]} />
          {#if CLASSIC && mode === 'custom'}
            <div
              class="pick"
              transition:slide={{ duration: reducedMotion.current ? 0 : 220, easing: cubicOut }}
            >
              {@render pick()}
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

  <div class={['footer', CLASSIC && 'material']}>
    {#if totals.unsub > 0}
      <p class="reassure small">
        <Icon name="undo" size={16} />
        <span>{t('plan.reassure')}</span>
      </p>
    {/if}
    <Button block size={CLASSIC ? 'default' : 'lg'} onclick={start} disabled={busy}>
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
    transition:
      transform 160ms var(--ease-out),
      opacity 160ms var(--ease-out),
      background-color 160ms var(--ease-out);
  }
  .info:active {
    transform: scale(0.97);
    background: var(--tint);
    color: var(--ink-2);
    transition: none;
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
    .info:active {
      transform: none;
    }
  }

  /* Classic design */
  :global([data-design='classic']) .hint {
    text-wrap: wrap;
  }
  :global([data-design='classic']) .hero {
    padding: 0 var(--space-1);
  }
  :global([data-design='classic']) .of {
    margin: 0 0 var(--space-1);
    letter-spacing: var(--tracking-wide);
    line-height: inherit;
  }
  :global([data-design='classic']) .hero h2 {
    margin: 0 0 var(--space-4);
    font-size: clamp(1.625rem, 5.5vw, 2.125rem);
    font-weight: 700;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }
  :global([data-design='classic']) .bar {
    position: static;
    display: flex;
    height: 12px;
    margin-top: 0;
    border-radius: var(--radius-xs);
    overflow: hidden;
    background: var(--surface-2);
  }
  :global([data-design='classic']) .seg {
    position: static;
    flex: none;
    height: 100%;
    border-radius: 0;
    will-change: auto;
  }
  /* A hairline of background between neighbours, drawn inside so widths still add to 100%. */
  :global([data-design='classic']) .seg + .seg {
    box-shadow: inset 2px 0 0 var(--bg);
  }
  /* Muted like the summary's bars: decision colours, but not shouting. */
  :global([data-design='classic']) .seg.unsub,
  :global([data-design='classic']) .dot.unsub {
    background: color-mix(in srgb, var(--unsub) 80%, var(--surface));
  }
  :global([data-design='classic']) .seg.sift,
  :global([data-design='classic']) .dot.sift {
    background: color-mix(in srgb, var(--fg) 72%, var(--surface));
  }
  :global([data-design='classic']) .seg.keep,
  :global([data-design='classic']) .dot.keep {
    background: color-mix(in srgb, var(--keep) 80%, var(--surface));
  }
  :global([data-design='classic']) .legend {
    gap: var(--space-1) var(--space-5);
    font-weight: inherit;
    line-height: inherit;
  }
  :global([data-design='classic']) .legend b {
    font-weight: 600;
  }
  :global([data-design='classic']) .dot {
    width: 8px;
    height: 8px;
  }
  /* Rows of the inset list, separated by hairlines */
  :global([data-design='classic']) .groups {
    display: block;
  }
  :global([data-design='classic']) .groups > li.group {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-radius: 0;
    background: none;
  }
  :global([data-design='classic']) .groups > li.group + li.group {
    border-top: 1px solid var(--border);
  }
  :global([data-design='classic']) .head {
    gap: 0 var(--space-2);
    min-height: 32px;
    margin-bottom: 0;
  }
  :global([data-design='classic']) .name {
    font-weight: 600;
    white-space: normal;
  }
  :global([data-design='classic']) .count {
    margin-inline-start: 0;
    font-size: var(--text-md);
  }
  /* 48px hit area around an 18px glyph, without pushing the row taller. */
  :global([data-design='classic']) .info {
    flex: 0 1 auto;
    margin: calc(var(--space-2) * -1) calc(var(--space-3) * -1);
    border-radius: 50%;
  }
  :global([data-design='classic']) .info:active {
    opacity: 0.5;
  }
  :global([data-design='classic']) .info:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -8px;
  }
  :global([data-design='classic']) .outcome {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-md);
    font-weight: 550;
    color: var(--muted);
    animation: hint-in var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .outcome.unsub {
    color: var(--unsub);
  }
  :global([data-design='classic']) .outcome.keep {
    color: var(--keep);
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .outcome {
      animation: none;
    }
  }
  :global([data-design='classic']) .pick {
    flex: 0 1 auto;
    min-width: auto;
    padding-top: var(--space-1);
  }
  :global([data-design='classic']) .order > li:has(label) {
    padding-block: var(--space-2);
  }
  :global([data-design='classic']) .first-rail {
    flex: 0 1 auto;
  }
  :global([data-design='classic']) .footer {
    z-index: auto;
    margin: 0 calc(-1 * max(1rem, env(safe-area-inset-right))) 0
      calc(-1 * max(1rem, env(safe-area-inset-left)));
    padding: var(--space-3) max(1rem, env(safe-area-inset-right))
      max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
    border-top: 1px solid var(--border);
    background: var(--material);
  }
</style>
