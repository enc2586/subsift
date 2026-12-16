<script lang="ts">
  /**
   * The first screen without data. New users see what the app does (a live miniature of the
   * deck), the privacy promise and one way forward. Someone who already asked Google for the
   * export and left to wait for the email sees "메일이 왔나요?" instead.
   */
  import Icon from '../../ui/Icon.svelte'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'
  import {
    clearProgress,
    deviceHomeScreenTip,
    isWaiting,
    loadProgress,
    since,
  } from '../../lib/onboarding'
  import { l, LOCALE_NAMES, LOCALES, locale, setLocalePref, t } from '../../lib/i18n.svelte'
  import type { Locale } from '../../lib/i18n.svelte'
  import DemoDeck from './DemoDeck.svelte'
  import GuideArt from './GuideArt.svelte'
  import { reducedMotion } from '../../ui/onboarding/motion.svelte'

  let {
    onguide,
    onupload,
    onprivacy,
  }: { onguide: () => void; onupload: () => void; onprivacy?: () => void } = $props()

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
</script>

<main class="welcome" class:waiting>
  <header class="brand">
    <img src="/favicon.svg" alt="" width="28" height="28" />
    <span>Subsift</span>
    <!-- First-time visitors need this before Settings exists. -->
    <label class="lang">
      <Icon name="globe" size={16} />
      <span class="sr-only">Language / 언어</span>
      <NativeSelect
        class="min-h-0 cursor-pointer appearance-none rounded-sm border-0 bg-transparent px-0 py-3 text-inherit focus-visible:outline-offset-2 focus-visible:outline-ring"
        chevron={false}
        value={locale()}
        onchange={pickLocale}
        data-testid="welcome-language"
      >
        {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
            {LOCALE_NAMES[loc]}
          </option>{/each}
      </NativeSelect>
    </label>
  </header>

  {#if waiting}
    <div class="intro">
      <h1>{t('welcome.mailTitle')}</h1>
      <p>
        {justNow || requestedAt === null
          ? t('welcome.requestedJustNow')
          : t('welcome.requested', { since: since(requestedAt, now, l()) })}
      </p>
    </div>
    <div class="art">
      <GuideArt step="email" playing={!reducedMotion.current} />
    </div>
    <div class="actions flex flex-col gap-2">
      <Button block class="text-center whitespace-normal" type="button" onclick={onupload}>
        {t('welcome.pickReceived')}
      </Button>
    </div>
    <ul class="list more">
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
          <p class="muted small">
            {t('welcome.noMailBody')}
            {deviceHomeScreenTip(l())}
          </p>
        </details>
      </li>
    </ul>
    <div class="restart">
      <Button variant="ghost" class="px-1 text-muted-foreground" type="button" onclick={restart}>
        {t('welcome.restart')}
      </Button>
    </div>
  {:else}
    <div class="intro">
      <h1>
        {#each t('classic.welcome.title').split('\n') as line, i (i)}{#if i > 0}<br
            />{/if}{line}{/each}
      </h1>
      <p>{t('classic.welcome.body')}</p>
    </div>
    <div class="art">
      <DemoDeck />
    </div>
    <div class="actions flex flex-col gap-2">
      {#if onprivacy}
        <button class="privacy muted small" type="button" onclick={onprivacy}>
          <Icon name="lock" size={14} />
          <span>{t('classic.welcome.privacy')}</span>
          <Icon name="chevron-right" size={14} />
        </button>
      {:else}
        <p class="privacy muted small">
          <Icon name="lock" size={14} />
          <span>{t('classic.welcome.privacy')}</span>
        </p>
      {/if}
      <Button block class="text-center whitespace-normal" type="button" onclick={onguide}>
        {t('summary.start')}
      </Button>
      <Button
        variant="ghost"
        block
        class="text-center whitespace-normal"
        type="button"
        onclick={onupload}
      >
        {t('classic.welcome.haveFile')}
      </Button>
    </div>
  {/if}
</main>

<style>
  .welcome {
    max-width: 30rem;
    min-height: 100dvh;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
      max(1.25rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
  }
  .brand {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 2.5rem;
    padding: 0 var(--space-1);
    font-weight: 650;
    font-size: var(--text-lg);
    letter-spacing: var(--tracking-snug);
  }
  .brand img {
    border-radius: var(--radius-xs);
  }
  /* Small and quiet: the native picker does the work; the whole chip is the touch target. */
  .lang {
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
  .lang:active {
    color: var(--fg);
  }
  .intro {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-1);
  }
  h1 {
    font-size: var(--text-4xl);
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
    word-break: keep-all;
  }
  .intro p {
    color: var(--muted);
    font-size: var(--text-base);
    line-height: var(--leading-relaxed);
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
    align-items: flex-start;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
    padding: 0 var(--space-1);
    line-height: var(--leading-normal);
  }
  .privacy :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }
  button.privacy {
    min-height: 48px;
    margin: 0 0 var(--space-1);
    border: 0;
    background: none;
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
    align-items: center;
  }
  button.privacy :global(svg) {
    margin-top: 0;
  }
  button.privacy:active {
    color: var(--fg);
  }

  /* Returning */
  .waiting .art {
    flex: none;
  }
  .more {
    margin-top: calc(var(--space-2) * -1);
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
    line-height: var(--leading-normal);
  }
  .restart {
    align-self: flex-start;
    margin-top: auto;
  }

  /* Short screens: a smaller title, so the buttons stay in view. */
  @media (max-height: 700px) {
    .welcome {
      gap: var(--space-5);
    }
    h1 {
      font-size: var(--text-3xl);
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
    .more,
    .restart {
      grid-column: 1;
    }
    .art {
      grid-column: 2;
      grid-row: 1 / span 4;
      align-self: center;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .wait :global(.chevron) {
      transition: none;
    }
  }
</style>
