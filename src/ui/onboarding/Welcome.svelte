<script lang="ts">
  /**
   * The first screen without data. New users see what the app does (a live miniature of the
   * deck), the privacy promise and one way forward. Someone who already asked Google for the
   * export and left to wait for the email sees "메일이 왔나요?" instead.
   *
   * The first buttons are also the agreement to the terms and the privacy policy (lib/consent):
   * the line right above them says so, and App records it on the first press.
   */
  import Icon from '../Icon.svelte'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'
  import Cherry from '../Cherry.svelte'
  import { CLASSIC } from '../../lib/design'
  import {
    clearProgress,
    deviceHomeScreenTip,
    isWaiting,
    loadProgress,
    since,
  } from '../../lib/onboarding'
  import { l, LOCALE_NAMES, LOCALES, locale, setLocalePref, slot, t } from '../../lib/i18n.svelte'
  import type { Locale } from '../../lib/i18n.svelte'
  import DemoDeck from './DemoDeck.svelte'
  // Classic's demo is a different component (a CSS keyframe loop of four cards), kept on its own.
  import { classicParts } from '../../lib/classic-parts'
  import GuideArt from './GuideArt.svelte'
  import LegalText from '../LegalText.svelte'
  import { reducedMotion } from './motion.svelte'

  let {
    agreed = true,
    onguide,
    onupload,
    onprivacy,
  }: {
    /** Already agreed to the current terms: the returning screen can skip the consent line. */
    agreed?: boolean
    onguide: () => void
    onupload: () => void
    onprivacy?: () => void
  } = $props()

  const now = Date.now()
  const progress = loadProgress()
  let waiting = $state(isWaiting(progress, now))
  const requestedAt = progress.exportRequestedAt
  const justNow = requestedAt !== null && now - requestedAt < 60_000

  function pickLocale(e: Event & { currentTarget: HTMLSelectElement }) {
    void setLocalePref(e.currentTarget.value as Locale)
  }

  function restart() {
    clearProgress()
    waiting = false
  }
  // Classic-only (src/classic): set by the classic entry, empty in the arcade design.
  const ClassicDemoDeck = classicParts.DemoDeck
</script>

<main class="welcome" class:waiting>
  <header class="brand enter">
    {#if CLASSIC}
      <img src="/favicon.svg" alt="" width="28" height="28" />
      <span>Subsift</span>
    {:else}
      <span class="logo">
        <Cherry size={28} />
        <span class="font-display text-22 leading-none">Subsift</span>
      </span>
    {/if}
    <!-- First-time visitors need this before Settings exists. -->
    {#if CLASSIC}
      <label class="lang">
        <Icon name="globe" size={16} />
        <span class="sr-only">Language / 언어</span>
        <NativeSelect
          class="min-h-0 cursor-pointer appearance-none rounded-sm border-0 bg-transparent px-0 py-3 text-inherit focus-visible:outline-offset-2 focus-visible:outline-ring"
          chevron={false}
          value={locale()}
          onchange={pickLocale}
        >
          {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
              {LOCALE_NAMES[loc]}
            </option>{/each}
        </NativeSelect>
      </label>
    {:else}
      <label
        class="lang relative inline-flex min-h-12 items-center gap-1 rounded-md border-2 border-line bg-card px-3 text-md font-bold text-ink-2 [--lip-c:var(--lip)]"
        data-press="sm"
      >
        <Icon name="globe" size={20} />
        <span aria-hidden="true">{LOCALE_NAMES[locale()]}</span>
        <span class="sr-only">Language / 언어</span>
        <select
          class="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
          value={locale()}
          onchange={pickLocale}
        >
          {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
              {LOCALE_NAMES[loc]}
            </option>{/each}
        </select>
      </label>
    {/if}
  </header>

  {#if waiting}
    <div class="intro enter" style:--i="1">
      <h1 class={CLASSIC ? undefined : 'font-display text-30 leading-snug'}>
        {t('welcome.mailTitle')}
      </h1>
      <p>
        {justNow || requestedAt === null
          ? t('welcome.requestedJustNow')
          : t('welcome.requested', { since: since(requestedAt, now, l()) })}
      </p>
    </div>
    <div class="art enter" style:--i="2">
      <GuideArt step="email" playing={!reducedMotion.current} />
    </div>
    <div class="actions enter flex flex-col gap-2" style:--i="3">
      {#if !agreed}{@render consent()}{/if}
      <Button
        block
        size={CLASSIC ? undefined : 'lg'}
        class="text-center whitespace-normal"
        type="button"
        onclick={onupload}
      >
        {t('welcome.pickReceived')}
      </Button>
    </div>
    <ul class="list more enter" style:--i="4">
      <li>
        <button class="row-action" type="button" onclick={onguide}>
          {t('welcome.guideAgain')}
          <Icon name="chevron-right" size={16} class="chevron" />
        </button>
      </li>
      <li>
        <details class="wait">
          <summary class="row-action">
            {t('welcome.noMail')}
            <Icon name="chevron-down" size={16} class="chevron" />
          </summary>
          <p class={CLASSIC ? 'muted small' : 'small'}>
            {t('welcome.noMailBody')}
            {deviceHomeScreenTip(l())}
          </p>
        </details>
      </li>
    </ul>
    <div class="restart enter" style:--i="5">
      <Button
        variant="ghost"
        class={CLASSIC ? 'px-1 text-muted-foreground' : 'px-1 text-ink-3'}
        type="button"
        onclick={restart}
      >
        {t('welcome.restart')}
      </Button>
    </div>
  {:else}
    <div class="intro enter" style:--i="1">
      {#if CLASSIC}
        <h1>
          {#each t('classic.welcome.title').split('\n') as line, i (i)}{#if i > 0}<br
              />{/if}{line}{/each}
        </h1>
      {:else}
        <h1 class="hero font-display leading-tight tracking-snug">{t('welcome.title')}</h1>
      {/if}
      <p>{t(CLASSIC ? 'classic.welcome.body' : 'welcome.body')}</p>
    </div>
    <div class="art enter" style:--i="2">
      {#if CLASSIC}<ClassicDemoDeck />{:else}<DemoDeck />{/if}
    </div>
    <div class="actions enter flex flex-col {CLASSIC ? 'gap-2' : 'gap-3'}" style:--i="3">
      {#if onprivacy}
        <button
          class={CLASSIC ? 'privacy muted small' : 'privacy'}
          type="button"
          onclick={onprivacy}
        >
          <Icon name="lock" size={CLASSIC ? 14 : 18} />
          <span>{t(CLASSIC ? 'classic.welcome.privacy' : 'welcome.privacy')}</span>
          <Icon name="chevron-right" size={14} />
        </button>
      {:else}
        <p class={CLASSIC ? 'privacy muted small' : 'privacy'}>
          <Icon name="lock" size={CLASSIC ? 14 : 18} />
          <span>{t(CLASSIC ? 'classic.welcome.privacy' : 'welcome.privacy')}</span>
        </p>
      {/if}
      {@render consent()}
      <Button
        block
        size={CLASSIC ? undefined : 'lg'}
        class="text-center whitespace-normal"
        type="button"
        onclick={onguide}
      >
        {t('summary.start')}
      </Button>
      <Button
        variant="ghost"
        block
        class={CLASSIC ? 'text-center whitespace-normal' : '-mt-1 text-center whitespace-normal'}
        type="button"
        onclick={onupload}
      >
        {t(CLASSIC ? 'classic.welcome.haveFile' : 'welcome.haveFile')}
      </Button>
    </div>
    <!-- What the app does with Google data, for anyone (and OAuth review) reading the home page. -->
    <p class="about enter" style:--i="4">{t('welcome.about')}</p>
  {/if}
</main>

{#snippet consent()}
  <p class="consent">
    <LegalText text={t('consent.line', { terms: slot('terms'), privacy: slot('privacy') })} />
  </p>
{/snippet}

<style>
  .welcome {
    max-width: 35rem;
    min-height: 100dvh;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding: max(1rem, env(safe-area-inset-top)) max(1.25rem, env(safe-area-inset-right))
      max(1.25rem, env(safe-area-inset-bottom)) max(1.25rem, env(safe-area-inset-left));
    text-align: center;
  }
  .brand {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 3rem;
  }
  .logo {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--ink);
  }
  .logo :global(.font-display) {
    padding-top: var(--space-half);
  }
  .lang:has(select:focus-visible) {
    outline: 3px solid var(--blue);
    outline-offset: var(--space-1);
  }
  .intro {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-top: var(--space-2);
  }
  .hero {
    font-size: var(--text-40);
    word-break: keep-all;
  }
  .intro p {
    color: var(--ink-2);
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    text-wrap: balance;
    word-break: keep-all;
    overflow-wrap: break-word;
  }
  /* The demo takes the free height and sits in the middle of it; the buttons stay at the bottom. */
  .art {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .privacy {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: 3rem;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-3);
    font: inherit;
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }
  button.privacy {
    cursor: pointer;
    border-radius: var(--radius-md);
  }
  button.privacy:active {
    color: var(--ink);
  }
  .consent,
  .about {
    margin: 0;
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-normal);
    word-break: keep-all;
    overflow-wrap: break-word;
  }
  .consent {
    text-wrap: balance;
  }
  .consent :global(a) {
    color: var(--ink-2);
  }
  .about {
    text-wrap: pretty;
  }

  /* Returning */
  .waiting {
    text-align: left;
  }
  .waiting .intro {
    margin-top: var(--space-4);
  }
  .waiting .art {
    flex: none;
  }
  .more {
    text-align: left;
  }
  .more li {
    display: block;
    padding: 0;
  }
  .more .row-action {
    margin: 0;
    box-sizing: border-box;
  }
  .wait summary {
    list-style: none;
    cursor: pointer;
  }
  .wait summary::-webkit-details-marker {
    display: none;
  }
  .wait :global(.chevron) {
    transition: transform var(--dur) var(--ease-out);
  }
  .wait[open] :global(.chevron) {
    transform: rotate(180deg);
  }
  .wait p {
    padding: 0 var(--space-4) var(--space-4);
    color: var(--ink-2);
    line-height: var(--leading-normal);
  }
  .restart {
    align-self: flex-start;
    margin-top: auto;
  }

  /* Tablets, tall enough for the big title. */
  @media (min-width: 40rem) and (min-height: 60rem) {
    .hero {
      font-size: var(--text-56);
    }
  }
  /* Short screens: a smaller gap, so the buttons stay in view. */
  @media (max-height: 700px) {
    .welcome {
      gap: var(--space-4);
    }
  }
  /* Phones held sideways: text and buttons beside the demo. */
  @media (orientation: landscape) and (max-height: 520px) {
    .welcome {
      max-width: 52rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: auto auto 1fr auto;
      column-gap: var(--space-8);
      row-gap: var(--space-4);
    }
    .brand,
    .intro,
    .actions,
    .about,
    .more,
    .restart {
      grid-column: 1;
    }
    .art {
      grid-column: 2;
      grid-row: 1 / span 5;
      align-self: center;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .wait :global(.chevron) {
      transition: none;
    }
  }

  /* Classic design: the favicon and a quiet language picker, a left-aligned 4xl title, the privacy
     line as small muted text. */
  :global([data-design='classic']) .welcome {
    max-width: 30rem;
    padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
      max(1.25rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
    text-align: start;
  }
  :global([data-design='classic']) .brand {
    justify-content: normal;
    gap: var(--space-2);
    min-height: 2.5rem;
    padding: 0 var(--space-1);
    font-weight: 650;
    font-size: var(--text-lg);
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .brand img {
    border-radius: var(--radius-xs);
  }
  /* Small and quiet: the native picker does the work; the whole chip is the touch target. */
  :global([data-design='classic']) .lang {
    position: relative;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 48px;
    padding: 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-md);
    font-weight: 500;
    letter-spacing: var(--tracking-normal);
  }
  :global([data-design='classic']) .lang:has(select:focus-visible) {
    outline: none;
  }
  :global([data-design='classic']) .lang:active {
    color: var(--fg);
  }
  :global([data-design='classic']) .intro,
  :global([data-design='classic']) .waiting .intro {
    margin-top: 0;
    padding: 0 var(--space-1);
  }
  :global([data-design='classic']) h1 {
    font-size: var(--text-4xl);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
    word-break: keep-all;
  }
  :global([data-design='classic']) .intro p {
    line-height: var(--leading-relaxed);
    text-wrap: wrap;
  }
  :global([data-design='classic']) .privacy {
    align-items: flex-start;
    justify-content: normal;
    min-height: auto;
    margin: 0 0 var(--space-2);
    padding: 0 var(--space-1);
    line-height: var(--leading-normal);
    text-align: left;
  }
  :global([data-design='classic']) .privacy :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }
  :global([data-design='classic']) button.privacy {
    min-height: 48px;
    margin: 0 0 var(--space-1);
    border-radius: 0;
    align-items: center;
  }
  :global([data-design='classic']) button.privacy :global(svg) {
    margin-top: 0;
  }
  :global([data-design='classic']) .more {
    margin-top: calc(var(--space-2) * -1);
  }
  :global([data-design='classic']) .consent,
  :global([data-design='classic']) .about {
    padding: 0 var(--space-1);
    color: var(--muted);
  }
  :global([data-design='classic']) .consent {
    margin-bottom: var(--space-1);
    text-wrap: wrap;
  }
  :global([data-design='classic']) .consent :global(a) {
    color: var(--fg);
  }
  @media (max-height: 700px) {
    :global([data-design='classic']) .welcome {
      gap: var(--space-5);
    }
    :global([data-design='classic']) h1 {
      font-size: var(--text-3xl);
    }
  }
  @media (orientation: landscape) and (max-height: 520px) {
    :global([data-design='classic']) .welcome {
      max-width: 52rem;
      column-gap: var(--space-8);
      row-gap: var(--space-4);
    }
  }
</style>
