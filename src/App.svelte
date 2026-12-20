<script lang="ts">
  import { onMount } from 'svelte'
  import { channelInfo } from './lib/channel-info.svelte'
  import { loadImport, reopenDb } from './lib/db'
  import { exitFullscreen } from './lib/fullscreen.svelte'
  import type { ImportMeta } from './lib/db'
  import { DeckState } from './lib/deck.svelte'
  import Cherry from './ui/Cherry.svelte'
  import { CLASSIC } from './lib/design'
  import Deck from './ui/Deck.svelte'
  import Import from './ui/Import.svelte'
  import Guide from './ui/onboarding/Guide.svelte'
  import Welcome from './ui/onboarding/Welcome.svelte'
  import Insights from './ui/Insights.svelte'
  import Result from './ui/Result.svelte'
  import Settings from './ui/Settings.svelte'
  import Summary from './ui/Summary.svelte'
  import Plan from './ui/plan/Plan.svelte'
  import Privacy from './ui/Privacy.svelte'
  import Toast from './ui/Toast.svelte'
  import { appToast } from './lib/app-toast.svelte'
  import { ads } from './lib/ads.svelte'
  import { cloudUnreachable, getCloudConfig, PUBLIC_ORIGIN } from './lib/cloud'
  import { API_ORIGIN } from './lib/cloud-url'
  import type { CloudConfig } from './lib/cloud-api'
  import { cloudSync } from './lib/cloud-sync.svelte'
  import { errorText, t } from './lib/i18n.svelte'
  import { onTabMessage } from './lib/tab-sync'
  import type { TabAction } from './lib/tab-sync'
  import { gateScreen, loadConsent, needsConsent, saveConsent } from './lib/consent'

  type Screen =
    | 'loading'
    | 'welcome'
    | 'guide'
    | 'upload'
    | 'summary'
    | 'plan'
    | 'deck'
    | 'result'
    | 'settings'
    | 'insights'
    | 'privacy'

  /** Screens that work without data: the onboarding, the file picker and the privacy notes. */
  const NO_DATA: Screen[] = ['welcome', 'guide', 'upload', 'privacy']

  let screen = $state<Screen>('loading')
  /** Agreed to the current terms and privacy policy (lib/consent). Until then only the welcome. */
  let agreed = $state(!needsConsent(loadConsent()))
  /** The screen a request lands on: feature screens wait for the agreement. */
  const gate = (s: Screen): Screen => gateScreen(s, agreed)

  /** The welcome's first press is the agreement; with data already here it goes to the summary. */
  function agreeAnd(next: Screen) {
    if (!agreed) {
      saveConsent(Date.now())
      agreed = true
    }
    go(deck && next === 'guide' ? 'summary' : next)
  }
  let deck = $state.raw<DeckState | null>(null)
  let meta = $state.raw<ImportMeta | null>(null)
  let loadError = $state('')
  /** Hosted app (cloud/): lookups of channel details and video lengths through the server. */
  let cloud = $state.raw<CloudConfig | null>(null)

  /**
   * Hosted mode: fills in thumbnails and lengths in the background, then refreshes the deck.
   * Thumbnails show up live; the recomputed stats wait until the deck is off screen, so a card
   * being swiped is never swapped out from under the finger.
   */
  let staleDeck = $state(false)
  async function syncCloud() {
    if (!cloud?.enrichment || !meta) return
    if (!(await cloudSync.run())) return
    if (screen === 'deck') staleDeck = true
    else await reload()
  }
  $effect(() => {
    if (staleDeck && screen !== 'deck') {
      staleDeck = false
      void reload()
    }
  })

  /** Screens reachable via the URL hash (back button). */
  const HASHED: Screen[] = [...NO_DATA, 'summary', 'plan', 'deck', 'result', 'settings', 'insights']

  /** A hash as a screen; `#import` (older links) is the file picker. */
  const screenOf = (hash: string): string => (hash === 'import' ? 'upload' : hash)

  /** Where to go without data: the onboarding screen the URL asks for, or the welcome. */
  function noDataScreen(hash = ''): Screen {
    const h = screenOf(hash) as Screen
    return NO_DATA.includes(h) ? h : 'welcome'
  }

  /**
   * In-app back within the onboarding: the browser's back when this history entry was pushed by
   * go() (so the one before it is ours too), and the two never disagree; else replace it with
   * `fallback` (a deep link has nothing of ours behind it).
   */
  function back(fallback: Screen) {
    if ((history.state as { app?: boolean } | null)?.app) history.back()
    else {
      screen = fallback
      history.replaceState(null, '', `#${fallback}`)
    }
  }
  let settingsFrom: Screen = 'summary'

  function openSettings() {
    if (screen !== 'settings') settingsFrom = screen
    go('settings')
  }

  function go(to: Screen) {
    const next = gate(to)
    screen = next
    const want = HASHED.includes(next) ? `#${next}` : ''
    // Onboarding entries are marked so their in-app back can use the browser's (see back()).
    if (want && location.hash !== want)
      history.pushState(NO_DATA.includes(next) ? { app: true } : null, '', want)
  }

  /** The plan is applied and can't be un-applied by going back, so the deck replaces its entry. */
  function leavePlan(next: 'deck' | 'result') {
    screen = next
    history.replaceState(null, '', `#${next}`)
  }

  // Every way out of the deck, the browser's back included.
  $effect(() => {
    if (screen !== 'deck') exitFullscreen()
  })

  async function reload(): Promise<boolean> {
    const [d, imp] = await Promise.all([DeckState.load(), loadImport()])
    deck = d
    meta = imp?.meta ?? null
    return d !== null && meta !== null
  }

  onMount(() => {
    void (async () => {
      try {
        const [has, hosted] = await Promise.all([
          reload(),
          getCloudConfig(),
          channelInfo.load(),
        ]).then(([h, c]) => [h, c] as const)
        cloud = hosted
        if (cloud) ads.config = cloud.ads
        if (cloudUnreachable(cloud, PUBLIC_ORIGIN || API_ORIGIN))
          appToast.show(t('cloud.unreachable'))
        const hash = location.hash.slice(1)
        // Always land on a valid screen: a deck needs data, otherwise the onboarding.
        const target: Screen = gate(
          !has
            ? noDataScreen(hash)
            : hash === 'deck' && !deck?.done
              ? 'deck'
              : hash === 'result' || hash === 'insights' || hash === 'plan' || hash === 'privacy'
                ? hash
                : 'summary',
        )
        screen = target
        history.replaceState(null, '', `#${target}`)
        void syncCloud()
      } catch (e) {
        loadError = errorText(e)
        screen = gate(noDataScreen())
      }
    })()

    const onhash = () => {
      const h = screenOf(location.hash.slice(1)) as Screen
      if (screen === 'loading' || !HASHED.includes(h)) return
      if (!deck) screen = gate(noDataScreen(h))
      // With data the onboarding is behind us; its old history entries lead to the summary.
      else if (h === 'welcome' || h === 'guide') screen = gate('summary')
      else screen = gate(h)
    }
    window.addEventListener('hashchange', onhash)
    window.addEventListener('popstate', onhash)
    const stopTabs = onTabMessage((action) => void followTab(action))
    return () => {
      window.removeEventListener('hashchange', onhash)
      window.removeEventListener('popstate', onhash)
      stopTabs()
    }
  })

  /** Another tab (or the installed app) changed what is stored: show it here too. */
  async function followTab(action: TabAction) {
    if (action === 'reload-deck') {
      // A failure leaves the deck as it was; its next write re-reads anyway.
      await deck?.reload().catch(() => undefined)
    } else if (action === 'reload-import') {
      // That tab looks up the new channels; this one only reads what it stores.
      cloudSync.stop()
      reopenDb()
      await reload().catch(() => false)
      if (!deck && !NO_DATA.includes(screen)) go(noDataScreen())
    } else {
      // The database is gone and stays closed here (db.ts) until an import.
      cloudSync.stop()
      channelInfo.reset()
      deck = null
      meta = null
      agreed = !needsConsent(loadConsent())
      if (!NO_DATA.includes(screen) || !agreed) go(noDataScreen())
      appToast.show(t('app.clearedElsewhere'))
    }
  }

  async function imported() {
    cloudSync.stop()
    await reload()
    go(deck ? 'summary' : noDataScreen())
    void syncCloud()
  }

  async function cleared() {
    cloudSync.stop()
    channelInfo.reset()
    deck = null
    meta = null
    // "모두 삭제" also removed the agreement (Settings), so the welcome asks again.
    agreed = !needsConsent(loadConsent())
    go(noDataScreen())
  }
</script>

{#if screen === 'loading'}
  <div class={['boot', !CLASSIC && 'enter']} role="status">
    {#if CLASSIC}
      <div class="brand-mark" aria-hidden="true">
        <img src="/favicon.svg" alt="" width="56" height="56" />
        <span>Subsift</span>
      </div>
    {:else}
      <Cherry size={96} face="base" blinking />
      <p class="font-display text-22 leading-snug">Subsift</p>
    {/if}
    <span class="spinner" aria-hidden="true">
      {#each Array.from({ length: 12 }, (_, i) => i) as i (i)}
        <i style="--i: {i}"></i>
      {/each}
    </span>
    <p class="boot-note">{t(CLASSIC ? 'classic.app.loadingWait' : 'app.loadingWait')}</p>
    <span class="sr-only">{t('app.loading')}</span>
  </div>
{:else if NO_DATA.includes(screen)}
  {#if loadError && !deck && CLASSIC}
    <p class="boot text-unsub">{t('app.loadError', { error: loadError })}</p>
  {:else if loadError && !deck}
    <div class="boot boot-error enter" role="alert">
      <Cherry size={96} face="surprised" />
      <p class="text-red-ink">{t('app.loadError', { error: loadError })}</p>
    </div>
  {/if}
  {#if screen === 'welcome'}
    <Welcome
      {agreed}
      onguide={() => agreeAnd('guide')}
      onupload={() => agreeAnd('upload')}
      onprivacy={() => go('privacy')}
    />
  {:else if screen === 'privacy'}
    <Privacy onback={() => (deck ? go('summary') : back('welcome'))} />
  {:else if screen === 'guide'}
    <Guide onback={() => back('welcome')} onupload={() => go('upload')} />
  {:else}
    <Import
      hasData={deck !== null}
      onimported={imported}
      oncancel={() => go('summary')}
      onback={() => back('welcome')}
      onguide={() => go('guide')}
    />
  {/if}
{:else if screen === 'summary' && deck && meta}
  <Summary
    {deck}
    onstart={() => go(deck?.done ? 'result' : deck && deck.decisions.size === 0 ? 'plan' : 'deck')}
    onreimport={() => go('upload')}
    onresult={() => go('result')}
    onsettings={openSettings}
    oninsights={() => go('insights')}
    onprivacy={() => go('privacy')}
  />
{:else if screen === 'plan' && deck}
  <Plan {deck} onback={() => go('summary')} onstarted={leavePlan} onsettings={openSettings} />
{:else if screen === 'deck' && deck && meta}
  <Deck
    {deck}
    now={meta.now}
    extra={(id) => channelInfo.get(id)}
    onfinish={() => go('result')}
    onsettings={openSettings}
    onhome={() => go('summary')}
  />
{:else if screen === 'result' && deck && meta}
  <Result
    {deck}
    onback={() => go('summary')}
    oncontinue={() => go('deck')}
    onsettings={openSettings}
    bulkUnsubscribe={!!cloud?.bulkUnsubscribe}
    testing={!!cloud?.oauthTesting}
    supportUrl={cloud?.supportUrl ?? ''}
  />
{:else if screen === 'insights' && deck && meta}
  <Insights channels={deck.channels} {meta} onback={() => go('summary')} />
{:else if screen === 'settings' && deck}
  <Settings {deck} onback={() => go(settingsFrom)} oncleared={cleared} />
{/if}

<Toast message={appToast.message} onclear={appToast.clear} />

<style>
  .boot {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--space-16) var(--space-5);
    font-size: var(--text-base);
    text-align: center;
  }
  .boot:has(.spinner) {
    min-height: 100dvh;
    padding-block: var(--space-8);
  }
  .boot p {
    margin: 0;
  }
  .boot-error {
    padding-block: var(--space-10);
  }
  .boot-note {
    color: var(--ink-3);
    font-size: var(--text-base);
    font-weight: 500;
    text-align: center;
  }
  .spinner {
    position: relative;
    width: 2rem;
    height: 2rem;
    color: var(--blue);
  }
  .spinner i {
    position: absolute;
    left: 50%;
    top: 0;
    width: 2.5px;
    height: 28%;
    margin-left: calc(var(--space-half) * -1);
    border-radius: var(--radius-2xs);
    background: currentColor;
    transform-origin: 50% 1rem;
    transform: rotate(calc(var(--i) * 30deg));
    opacity: 0.15;
    animation: spinner-fade 1s linear infinite;
    animation-delay: calc((var(--i) - 12) / 12 * 1s);
  }
  @keyframes spinner-fade {
    from {
      opacity: 1;
    }
    to {
      opacity: 0.15;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .spinner i {
      animation-duration: 2.4s;
      animation-delay: calc((var(--i) - 12) / 12 * 2.4s);
    }
  }

  /* Classic design: the app mark and name, a grey spinner, the error as a plain line */
  :global([data-design='classic']) .boot {
    display: block;
    padding: var(--space-16) var(--space-4);
    text-align: start;
  }
  :global([data-design='classic']) .boot:has(.spinner) {
    display: flex;
    gap: var(--space-6);
    padding-block: var(--space-8);
  }
  .brand-mark {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-2xl);
    font-weight: 650;
    letter-spacing: var(--tracking-tight);
  }
  .brand-mark img {
    border-radius: var(--radius-md);
  }
  :global([data-design='classic']) .boot-note {
    font-weight: inherit;
  }
  :global([data-design='classic']) .spinner {
    color: var(--muted);
  }
</style>
