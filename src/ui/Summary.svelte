<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import { classicParts } from '../lib/classic-parts'
  import type { DeckState } from '../lib/deck.svelte'
  import Icon from './Icon.svelte'
  import { l, t, tm } from '../lib/i18n.svelte'
  import Cherry from './Cherry.svelte'
  import Header from './Header.svelte'
  import Roll from './Roll.svelte'
  import { reducedMotion } from './onboarding/motion.svelte'
  import { Button } from '$ui/primitives/button'
  import { cloudSync } from '../lib/cloud-sync.svelte'
  import { SpringValue } from '../lib/spring-value.svelte'
  import { springFor } from '../lib/motion'
  import { modal, onBackdrop } from '../lib/modal'
  import { CLASSIC } from '../lib/design'

  let {
    deck,
    onstart,
    onreimport,
    onresult,
    onsettings,
    oninsights,
    onprivacy,
  }: {
    deck: DeckState
    onstart: () => void
    onreimport: () => void
    onresult: () => void
    onsettings: () => void
    oninsights?: () => void
    onprivacy?: () => void
  } = $props()

  /** The "coming soon" dialog behind the 다른 사람과 비교 tile. */
  let soonOpen = $state(false)

  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const progress = $derived(counts.total ? counts.decided / counts.total : 0)

  // The progress bar fills on the `fill` spring when the home opens (and again as it grows).
  // Classic's bar is drawn by SummaryBento, with a CSS animation.
  const fill = new SpringValue(0, springFor('fill'))
  if (!CLASSIC) {
    $effect(() => {
      fill.set(Math.min(1, Math.max(0, progress)), reducedMotion.current)
    })
    $effect(() => () => fill.stop())
  }

  /*
   * The tiles' pictures are made up, not the user's data: the home screen shouldn't have to load
   * every watch event. They are still, and aria-hidden (the only loop in the app is Cherry's blink).
   */

  /** 구독 정리: three white cards fanned out, in profile colours. */
  const FAN = ['av-0', 'av-2', 'av-3'] as const

  /** 내 시청 통계: weekday columns × four evening hours, five purple levels. */
  const HEAT_ART = [
    [0, 0, 1, 1, 1, 2, 2],
    [1, 1, 1, 2, 2, 3, 3],
    [1, 2, 2, 3, 3, 4, 4],
    [0, 1, 2, 2, 3, 4, 3],
  ].flat()

  /** 다른 사람과 비교: a faded bell of dots; the last column holds a darker "me". */
  const DOT_COLS = [1, 2, 3, 4, 5, 4, 3, 2, 1]
  const ME_COL = 6
  const range = (n: number) => Array.from({ length: n }, (_, k) => k)
  // Classic-only (src/classic): set by the classic entry, empty in the arcade design.
  const SummaryBento = classicParts.SummaryBento
</script>

<main class={CLASSIC ? 'screen' : 'screen home'}>
  {#if CLASSIC}
    <Header title="Subsift" />
    <SummaryBento
      {counts}
      {started}
      {progress}
      {onstart}
      {oninsights}
      oncompare={() => (soonOpen = true)}
    />
    {@render source()}
    {@render nav()}
  {:else}
    <div class="topbar enter">
      <h1 class="logo font-display text-22 leading-none">
        <Cherry size={28} />Subsift
      </h1>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('summary.settingsLabel')}
        onclick={onsettings}
      >
        <Icon name="settings" size={22} />
      </Button>
    </div>

    <div class="stage">
      <!-- The whole tile is the button; "시작하기" is its look, not a second control. -->
      <button
        class="tile tile-sift enter"
        style:--i="1"
        data-press
        onclick={onstart}
        disabled={counts.total === 0}
        aria-labelledby="tile-sift-title tile-sift-cta"
        aria-describedby="tile-sift-q"
      >
        <span class="sift-copy">
          <span id="tile-sift-title" class="tile-title">{t('summary.sift')}</span>
          <span class="sift-num">
            <Roll
              class="font-display text-64 leading-none"
              value={started ? counts.decided : counts.total}
              from={0}
              format={(n) => l().num(n)}
            />
            <span class="font-display text-22 leading-snug">
              {started ? t('summary.progressOf', { total: counts.total }) : t('summary.subsUnit')}
            </span>
          </span>
          <span id="tile-sift-q" class="sift-q">{t('summary.siftQuestion')}</span>
          {#if started}
            <span class="meter" aria-hidden="true"><span style:--p={fill.current}></span></span>
          {/if}
          <span id="tile-sift-cta" class="sift-cta">
            {started ? t('summary.continue') : t('summary.start')}
          </span>
        </span>
        <span class="sift-art" aria-hidden="true">
          <span class="art-box">
            {#each FAN as av, i (av)}
              <span class="fan f{i + 1}" style:--av="var(--{av})">
                <i class="fan-av"></i><i class="fan-line"></i><i class="fan-line short"></i>
              </span>
            {/each}
            <span class="holder"><Cherry size={88} face="happy" /></span>
            <i class="hand l"></i><i class="hand r"></i>
          </span>
        </span>
      </button>

      <div class="side">
        <div class="tile-row">
          <button
            class="tile tile-insights enter"
            style:--i="2"
            data-press
            onclick={oninsights}
            disabled={!oninsights}
            aria-labelledby="tile-insights"
            aria-describedby="tile-insights-desc"
          >
            <span id="tile-insights" class="tile-title">{t('nav.insights')}</span>
            <span id="tile-insights-desc" class="tile-sub">{t('summary.insightsDesc')}</span>
            <span class="heat-art" aria-hidden="true">
              {#each HEAT_ART as lv, i (i)}<i
                  style:background={lv
                    ? `var(--heat-${lv})`
                    : 'color-mix(in srgb, var(--ink) 6%, transparent)'}
                ></i>{/each}
            </span>
          </button>

          <!-- Reserved for the opt-in comparison with other people (docs/PATTERNS.md). Not built yet:
               tapping it says so in a dialog. No lip: it can't be opened yet. -->
          <button
            class="tile tile-compare enter"
            style:--i="3"
            onclick={() => (soonOpen = true)}
            aria-labelledby="tile-compare"
            aria-describedby="tile-compare-desc"
            aria-haspopup="dialog"
          >
            <span id="tile-compare" class="tile-title">{t('summary.compare')}</span>
            <span id="tile-compare-desc" class="tile-sub">
              <Icon name="lock" size={16} />{t('summary.soonShort')}
            </span>
            <span class="dot-art" aria-hidden="true">
              {#each DOT_COLS as n, c (c)}
                <span class="dot-col">
                  {#each range(n) as k (k)}<i class:me={c === ME_COL && k === n - 1}></i>{/each}
                </span>
              {/each}
            </span>
          </button>
        </div>

        {@render source()}
        {@render nav()}
      </div>
    </div>
  {/if}
  <AdSlot placement="summary" />
</main>

{#if soonOpen}
  <dialog
    class="modal-surface modal-dialog"
    aria-labelledby="soon-title"
    aria-describedby="soon-note"
    {@attach modal()}
    onclose={() => (soonOpen = false)}
    onclick={onBackdrop(() => (soonOpen = false))}
  >
    <div class="modal-inner">
      <h2 id="soon-title" class="text-xl leading-tight">{t('summary.soonTitle')}</h2>
      <p id="soon-note" class="mt-2 text-md text-muted-foreground">{t('summary.soonNote')}</p>
      <div class="modal-actions">
        <Button onclick={() => (soonOpen = false)}>{t('common.ok')}</Button>
      </div>
    </div>
  </dialog>
{/if}

{#snippet source()}
  {#if cloudSync.running || cloudSync.status}
    <section class="source small" aria-live="polite">
      {#if cloudSync.running}
        <p class="muted tnum">
          {t('summary.cloudLoading')}{cloudSync.percent != null ? ` · ${cloudSync.percent}%` : ''}
        </p>
      {:else}
        <p class="warn">{tm(cloudSync.status)}</p>
      {/if}
    </section>
  {/if}
{/snippet}

{#snippet nav()}
  <ul class={CLASSIC ? 'list nav' : 'list nav enter'} style:--i={CLASSIC ? undefined : 4}>
    <li>
      <button class="row-action" onclick={onreimport}>
        <Icon name="upload" size={CLASSIC ? 20 : 22} class="lead" />
        {t('summary.importOther')}
        {@render chev()}
      </button>
    </li>
    {#if started}
      <li>
        <button class="row-action" onclick={onresult}>
          <Icon name="list" size={CLASSIC ? 20 : 22} class="lead" />
          {t('nav.result')}
          {@render chev()}
        </button>
      </li>
    {/if}
    <!-- Arcade has the gear in the top bar. -->
    {#if CLASSIC}
      <li>
        <button class="row-action" onclick={onsettings}>
          <Icon name="sliders" size={20} class="lead" />
          {t('nav.settings')}
          {@render chev()}
        </button>
      </li>
    {/if}
    {#if onprivacy}
      <li>
        <button class="row-action" onclick={onprivacy}>
          <Icon name="lock" size={CLASSIC ? 20 : 22} class="lead" />
          {t('nav.privacy')}
          {@render chev()}
        </button>
      </li>
    {/if}
  </ul>
{/snippet}

{#snippet chev()}
  <Icon name="chevron-right" size={CLASSIC ? 16 : 20} class="chevron" />
{/snippet}

<style>
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 3.25rem;
  }
  .logo {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    color: var(--ink);
  }
  .stage,
  .side {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  /* Tablet landscape: the star on the left, the rest on the right. */
  @media (min-width: 62rem) {
    .home {
      max-width: 64rem;
    }
    .stage {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-8);
      align-items: stretch;
    }
    .stage .tile-sift {
      min-height: 30rem;
    }
  }

  /* Pressable tiles: the lip and the press come from [data-press] (app.css). */
  .tile {
    --lip-h: 4px;
    position: relative;
    display: flex;
    min-width: 0;
    padding: var(--space-5);
    border: 2px solid var(--tile-line);
    border-radius: var(--radius-xl);
    background: var(--tile-bg);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
    /* The mini cards stay inside the tile. */
    overflow: clip;
  }
  .tile:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .tile:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: 3px;
  }
  .tile-title,
  .tile-sub {
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  .tile-title {
    font-family: var(--font-display);
    font-size: var(--text-22);
    line-height: var(--leading-snug);
  }
  .tile-sub {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    margin-top: var(--space-half);
    color: var(--ink-2);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }

  /* ---- 구독 정리 ---- */
  .tile-sift {
    --tile-bg: var(--tile-sift);
    --tile-line: var(--tile-sift-line);
    --lip-c: var(--tile-sift-lip);
    min-height: 17.75rem;
  }
  .sift-copy {
    position: relative;
    z-index: 2;
    display: flex;
    flex: 1 1 11rem;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
  }
  .sift-num {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-1);
    margin-top: var(--space-3);
  }
  .sift-q {
    margin: var(--space-2) 0 var(--space-4);
    color: var(--ink-2);
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    word-break: keep-all;
  }
  .meter {
    width: 100%;
    height: 0.75rem;
    margin: calc(var(--space-2) * -1) 0 var(--space-4);
    border-radius: var(--radius-full);
    background: var(--tile-sift-line);
    overflow: hidden;
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--blue);
    /* Clipped rather than scaled, so the rounded end keeps its shape at any length. */
    clip-path: inset(0 calc((1 - var(--p)) * 100%) 0 0 round var(--radius-full));
  }
  .sift-cta {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 3.25rem;
    margin-top: auto;
    padding: 0 var(--space-6);
    /* Flat: the tile around it is the button and carries the only lip. */
    border-radius: var(--radius-full);
    background: var(--blue);
    color: var(--on-color);
    font-size: var(--text-lg);
    font-weight: 800;
    line-height: var(--leading-compact);
  }
  /* A fan of three white cards; 체리 holds them up. */
  .sift-art {
    position: relative;
    display: flex;
    /* As wide as the fan needs, so the copy beside it cannot squeeze it. */
    flex: 1 1 8rem;
    align-items: center;
    min-width: 0;
    margin: calc(var(--space-5) * -1) calc(var(--space-5) * -1) calc(var(--space-5) * -1) 0;
  }
  .art-box {
    position: relative;
    width: 100%;
    height: 17.5rem;
  }
  .fan {
    position: absolute;
    left: calc(50% - 31px);
    top: 64px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 62px;
    height: 86px;
    padding: var(--space-2);
    border: 2px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--raised);
    transform-origin: 50% 100%;
  }
  .fan i {
    display: block;
  }
  .fan-av {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--av);
  }
  .fan-line {
    height: 5px;
    border-radius: var(--radius-full);
    background: var(--line);
  }
  .fan-line.short {
    width: 60%;
  }
  .f1 {
    transform: translateX(-6px) rotate(-24deg);
  }
  .f2 {
    transform: translateY(-6px) rotate(-2deg);
  }
  .f3 {
    transform: translateX(6px) rotate(20deg);
  }
  .holder {
    position: absolute;
    left: calc(50% - 44px);
    top: 134px;
    width: 88px;
    height: 88px;
  }
  .hand {
    position: absolute;
    top: 138px;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: var(--blue);
    box-shadow: 0 2px 0 var(--blue-lip);
  }
  .hand.l {
    left: calc(50% - 24px);
  }
  .hand.r {
    left: calc(50% + 9px);
  }

  /* ---- the two small tiles ---- */
  .tile-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
  .tile-row .tile {
    flex-direction: column;
    min-height: 12.25rem;
    padding: var(--space-4);
  }
  .tile-insights {
    --tile-bg: var(--tile-insights);
    --tile-line: var(--tile-insights-line);
    --lip-c: var(--tile-insights-lip);
  }
  /* A locked tile has no lip: it can't be pressed yet. */
  .tile-compare {
    --tile-bg: var(--tile-compare);
    --tile-line: var(--tile-compare-line);
    margin-bottom: 0;
    transition:
      transform 160ms var(--ease-out),
      background-color 160ms var(--ease-out);
  }
  .tile-compare:active {
    transform: scale(0.97);
    background: color-mix(in srgb, var(--tile-line) 40%, var(--tile-bg));
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .tile-compare:active {
      transform: none;
    }
  }
  .heat-art {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: var(--space-1);
    margin-top: auto;
    padding-top: var(--space-3);
  }
  .heat-art i {
    aspect-ratio: 1;
    border-radius: var(--radius-2xs);
  }
  .dot-art {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    height: 4rem;
    margin-top: auto;
    padding-inline: var(--space-1);
  }
  .dot-col {
    display: flex;
    flex-direction: column-reverse;
    gap: var(--space-half);
  }
  .dot-col i {
    width: 0.5rem;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--orange);
    opacity: 0.35;
  }
  .dot-col i.me {
    width: 0.75rem;
    margin: 0 calc(var(--space-half) * -1);
    background: var(--orange-lip);
    opacity: 0.9;
  }

  .source {
    padding: 0 var(--space-1);
  }
  .source p {
    margin: 0;
  }
  .warn {
    color: var(--red-ink);
  }
  /* Rows are 56px: the shared row-action padding adds to its min-height, so trim both here. */
  .nav > li {
    padding: 0;
  }
  .nav :global(.row-action) {
    box-sizing: border-box;
    min-height: 3.5rem;
    margin: 0;
  }
  .list :global(.lead) {
    color: var(--ink-2);
    flex: none;
  }

  /* Classic design: the rows keep the shared list's size (src/classic/app.css). */
  :global([data-design='classic']) .nav > li {
    padding: var(--space-3) var(--space-4);
  }
  :global([data-design='classic']) .nav :global(.row-action) {
    box-sizing: content-box;
    min-height: 52px;
    margin: calc(var(--space-3) * -1) calc(var(--space-4) * -1);
  }
</style>
