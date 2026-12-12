<script lang="ts">
  /**
   * The first screen without data. New users see what the app does (a live miniature of the
   * deck), the privacy promise and one way forward. Someone who already asked Google for the
   * export and left to wait for the email sees "메일이 왔나요?" instead.
   */
  import Icon from '../Icon.svelte'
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
  import { reducedMotion } from './motion.svelte'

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
      <select value={locale()} onchange={pickLocale} data-testid="welcome-language">
        {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
            {LOCALE_NAMES[loc]}
          </option>{/each}
      </select>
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
    <div class="actions">
      <button class="btn btn-primary btn-block" type="button" onclick={onupload}>
        {t('welcome.pickReceived')}
      </button>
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
    <button class="btn btn-ghost restart" type="button" onclick={restart}>
      {t('welcome.restart')}
    </button>
  {:else}
    <div class="intro">
      <h1>
        {#each t('welcome.title').split('\n') as line, i (i)}{#if i > 0}<br />{/if}{line}{/each}
      </h1>
      <p>{t('welcome.body')}</p>
    </div>
    <div class="art">
      <DemoDeck />
    </div>
    <div class="actions">
      {#if onprivacy}
        <button class="privacy muted small" type="button" onclick={onprivacy}>
          <Icon name="lock" size={14} />
          <span>{t('welcome.privacy')}</span>
          <Icon name="chevron-right" size={14} />
        </button>
      {:else}
        <p class="privacy muted small">
          <Icon name="lock" size={14} />
          <span>{t('welcome.privacy')}</span>
        </p>
      {/if}
      <button class="btn btn-primary btn-block" type="button" onclick={onguide}>
        {t('summary.start')}
      </button>
      <button class="btn btn-ghost btn-block" type="button" onclick={onupload}>
        {t('welcome.haveFile')}
      </button>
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
    gap: 1.5rem;
    padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
      max(1.25rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.5rem;
    padding: 0 0.25rem;
    font-weight: 650;
    font-size: 1.0625rem;
    letter-spacing: -0.015em;
  }
  .brand img {
    border-radius: 7px;
  }
  /* Small and quiet: the native picker does the work; the whole chip is the touch target. */
  .lang {
    position: relative;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    min-height: 48px;
    padding: 0 0.25rem;
    color: var(--muted);
    font-size: 0.875rem;
    font-weight: 500;
    letter-spacing: 0;
  }
  .lang select {
    appearance: none;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    padding: 0.75rem 0;
    cursor: pointer;
  }
  .lang select:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  .lang:active {
    color: var(--fg);
  }
  .intro {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0 0.25rem;
  }
  h1 {
    font-size: 2rem;
    line-height: 1.15;
    letter-spacing: -0.03em;
    word-break: keep-all;
  }
  .intro p {
    color: var(--muted);
    font-size: 1rem;
    line-height: 1.6;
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
  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .privacy {
    display: flex;
    align-items: flex-start;
    gap: 0.375rem;
    margin-bottom: 0.5rem;
    padding: 0 0.25rem;
    line-height: 1.45;
  }
  .privacy :global(svg) {
    flex: none;
    margin-top: 0.125rem;
  }
  button.privacy {
    min-height: 48px;
    margin: 0 0 0.25rem;
    border: 0;
    background: none;
    font: inherit;
    font-size: 0.8125rem;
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
  .btn-block {
    white-space: normal;
    text-align: center;
  }

  /* Returning */
  .waiting .art {
    flex: none;
  }
  .more {
    margin-top: -0.5rem;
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
    padding: 0 1rem 0.875rem;
    line-height: 1.5;
  }
  .restart {
    align-self: flex-start;
    margin-top: auto;
    padding-inline: 0.25rem;
    color: var(--muted);
  }

  /* Short screens: a smaller title, so the buttons stay in view. */
  @media (max-height: 700px) {
    .welcome {
      gap: 1.125rem;
    }
    h1 {
      font-size: 1.75rem;
    }
  }
  /* Phones held sideways: text and buttons beside the demo. */
  @media (orientation: landscape) and (max-height: 520px) {
    .welcome {
      max-width: 52rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: auto auto 1fr auto;
      column-gap: 2rem;
      row-gap: 1rem;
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
