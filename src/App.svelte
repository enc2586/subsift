<script lang="ts">
  import { onMount } from 'svelte'
  import type { ServerStatus } from './lib/analysis'
  import { channelInfo } from './lib/channel-info.svelte'
  import { getSettings, loadImport } from './lib/db'
  import { exitFullscreen } from './lib/fullscreen.svelte'
  import type { ImportMeta } from './lib/db'
  import { DeckState } from './lib/deck.svelte'
  import { STATS_VERSION } from './lib/stats'
  import {
    applyServerConfig,
    fetchAnalysis,
    getServerConfig,
    getServerStatus,
    importAnalysis,
  } from './lib/local-server'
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
  import { ads } from './lib/ads.svelte'
  import { getCloudConfig } from './lib/cloud'
  import type { CloudConfig } from './lib/cloud-api'
  import { cloudSync } from './lib/cloud-sync.svelte'
  import { errorText, LocalizedError, msg, t } from './lib/i18n.svelte'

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
  let deck = $state.raw<DeckState | null>(null)
  let meta = $state.raw<ImportMeta | null>(null)
  let loadError = $state('')
  let apiKey = $state('')
  /** An OAuth client ID is set (Settings or the local server's config): bulk unsubscribe works. */
  let hasClientId = $state(false)
  let server = $state.raw<ServerStatus | null>(null)
  let importing = $state(false)
  /** Hosted app (cloud/): lookups of channel details and video lengths through the server. */
  let cloud = $state.raw<CloudConfig | null>(null)

  /**
   * Hosted mode: fills in thumbnails and lengths in the background, then refreshes the deck.
   * Thumbnails show up live; the recomputed stats wait until the deck is off screen, so a card
   * being swiped is never swapped out from under the finger.
   */
  let staleDeck = $state(false)
  async function syncCloud() {
    if (!cloud?.enrichment || !meta || meta.origin === 'server') return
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

  /** Poll fast while the server is working or has nothing yet; slowly while only enrichment waits (quota). */
  const pollMs = $derived.by(() => {
    if (server === null) return 0
    if (server.state === 'analyzing' || server.state === 'enriching' || server.analysis === null)
      return 3_000
    const e = server.analysis.enrichment
    return e.enabled && !e.complete ? 60_000 : 0
  })
  const pollWanted = $derived(pollMs > 0)

  /** Fetches the server's analysis into IndexedDB. Returns false (and sets loadError) on failure. */
  async function importFromServer(): Promise<boolean> {
    if (importing) return false
    importing = true
    try {
      const [analysis, config, settings] = await Promise.all([
        fetchAnalysis(),
        getServerConfig(),
        getSettings(),
      ])
      if (!analysis) throw new LocalizedError(msg('app.noAnalysis'))
      await importAnalysis(analysis, settings, config)
      await channelInfo.reload()
      await loadKey()
      await reload()
      loadError = ''
      return true
    } catch (e) {
      loadError = errorText(e)
      return false
    } finally {
      importing = false
    }
  }

  async function autoImport() {
    const prev = screen
    if (await importFromServer()) {
      go('summary')
      kick()
    } else if (prev === 'loading') {
      screen = 'upload'
    }
  }

  async function loadNew() {
    if (await importFromServer()) kick()
  }

  let polling = false
  async function tick() {
    if (polling) return
    polling = true
    try {
      const s = await getServerStatus()
      if (!s) return
      server = s
      if (!deck && s.analysis && !importing && NO_DATA.includes(screen)) await autoImport()
    } finally {
      polling = false
    }
  }

  $effect(() => {
    if (!pollMs) return
    const t = setInterval(() => void tick(), pollMs)
    return () => clearInterval(t)
  })

  /** Background thumbnail fetch: unsub list first (on Result), then undecided cards in deck order. */
  function kick() {
    if (!apiKey || !deck) return
    const d = deck
    const undecided = d.channels.filter((c) => !d.decisions.has(c.channelId))
    const decided = d.channels.filter((c) => d.decisions.has(c.channelId))
    const ids = [
      ...(screen === 'result' ? d.unsubscribed : []),
      ...undecided.slice(0, 50),
      ...undecided.slice(50),
      ...decided,
    ].map((c) => c.channelId)
    void channelInfo.ensure(ids, apiKey)
  }

  async function loadKey() {
    const s = await getSettings()
    apiKey = s.apiKey.trim()
    hasClientId = s.oauthClientId.trim() !== ''
    if (!apiKey) channelInfo.stop()
  }

  async function loadClientId() {
    hasClientId = (await getSettings()).oauthClientId.trim() !== ''
  }

  /** Screens reachable via the URL hash (back button). */
  const HASHED: Screen[] = [...NO_DATA, 'summary', 'plan', 'deck', 'result', 'settings', 'insights']

  /** A hash as a screen; `#import` (older links) is the file picker. */
  const screenOf = (hash: string): string => (hash === 'import' ? 'upload' : hash)

  /**
   * Where to go without data: the server mode has its own status on the file picker; otherwise the
   * onboarding screen the URL asks for, or the welcome.
   */
  function noDataScreen(hash = ''): Screen {
    if (server) return 'upload'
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

  function go(next: Screen) {
    const toResult = next === 'result' && screen !== 'result'
    screen = next
    if (toResult) kick()
    const want = HASHED.includes(next) ? `#${next}` : ''
    // Onboarding entries are marked so their in-app back can use the browser's (see back()).
    if (want && location.hash !== want)
      history.pushState(NO_DATA.includes(next) ? { app: true } : null, '', want)
  }

  /** The plan is applied and can't be un-applied by going back, so the deck replaces its entry. */
  function leavePlan(next: 'deck' | 'result') {
    screen = next
    history.replaceState(null, '', `#${next}`)
    if (next === 'result') kick()
  }

  // The client ID may have been set since the last check (Settings, a server import).
  $effect(() => {
    if (screen === 'result') void loadClientId()
  })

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
        const [loaded, status, hosted] = await Promise.all([
          reload(),
          getServerStatus(),
          getCloudConfig(),
          channelInfo.load(),
          loadKey(),
        ]).then(([h, st, c]) => [h, st, c] as const)
        server = status
        cloud = status ? null : hosted
        if (cloud) {
          ads.config = cloud.ads
          // The operator's OAuth client (bulk unsubscribe); the settings field is hidden here.
          await applyServerConfig({ oauthClientId: cloud.oauthClientId, hasApiKey: false })
        }
        // The config may have changed since the last import (e.g. an OAuth client ID was added).
        if (status) await applyServerConfig(await getServerConfig())
        await loadClientId()
        let has = loaded
        if (!has && status?.analysis) has = await importFromServer()
        else if (
          has &&
          status?.analysis &&
          meta?.origin === 'server' &&
          (meta.statsVersion ?? 1) < STATS_VERSION
        ) {
          // Stored stats predate new fields: recompute from the server analysis (decisions stay).
          await importFromServer()
        }
        const hash = location.hash.slice(1)
        // Always land on a valid screen: a deck needs data, otherwise the onboarding.
        const target: Screen = !has
          ? noDataScreen(hash)
          : hash === 'deck' && !deck?.done
            ? 'deck'
            : hash === 'result' || hash === 'insights' || hash === 'plan'
              ? hash
              : 'summary'
        screen = target
        history.replaceState(null, '', `#${target}`)
        kick()
        void syncCloud()
      } catch (e) {
        loadError = errorText(e)
        screen = noDataScreen()
      }
    })()

    const onvisible = () => {
      if (document.visibilityState === 'visible' && server && !pollWanted) void tick()
    }
    document.addEventListener('visibilitychange', onvisible)
    const onhash = () => {
      const h = screenOf(location.hash.slice(1)) as Screen
      if (screen === 'loading' || !HASHED.includes(h)) return
      if (!deck) screen = noDataScreen(h)
      // With data the onboarding is behind us; its old history entries lead to the summary.
      else if (h === 'welcome' || h === 'guide') screen = 'summary'
      else screen = h
    }
    window.addEventListener('hashchange', onhash)
    window.addEventListener('popstate', onhash)
    return () => {
      document.removeEventListener('visibilitychange', onvisible)
      window.removeEventListener('hashchange', onhash)
      window.removeEventListener('popstate', onhash)
    }
  })

  async function imported() {
    cloudSync.stop()
    await reload()
    go(deck ? 'summary' : noDataScreen())
    kick()
    void syncCloud()
  }

  async function cleared() {
    cloudSync.stop()
    channelInfo.reset()
    apiKey = ''
    deck = null
    meta = null
    go(noDataScreen())
  }
</script>

{#if screen === 'loading' || (importing && !deck)}
  <div class="boot" role="status">
    <div class="brand-mark" aria-hidden="true">
      <img src="/favicon.svg" alt="" width="56" height="56" />
      <span>Subsift</span>
    </div>
    <span class="spinner" aria-hidden="true">
      {#each Array.from({ length: 12 }, (_, i) => i) as i (i)}
        <i style="--i: {i}"></i>
      {/each}
    </span>
    <p class="boot-note">{t('app.loadingWait')}</p>
    <span class="sr-only">{importing ? t('app.importingServer') : t('app.loading')}</span>
  </div>
{:else if NO_DATA.includes(screen)}
  {#if loadError && !deck}<p class="boot text-unsub">
      {t('app.loadError', { error: loadError })}
    </p>{/if}
  {#if screen === 'welcome'}
    <Welcome
      onguide={() => go('guide')}
      onupload={() => go('upload')}
      onprivacy={() => go('privacy')}
    />
  {:else if screen === 'privacy'}
    <Privacy onback={() => (deck ? go('summary') : back('welcome'))} />
  {:else if screen === 'guide'}
    <Guide onback={() => back('welcome')} onupload={() => go('upload')} />
  {:else}
    <Import
      hasData={deck !== null}
      {server}
      onimported={imported}
      oncancel={() => go('summary')}
      onback={() => back('welcome')}
      onguide={() => go('guide')}
    />
  {/if}
{:else if screen === 'summary' && deck && meta}
  <Summary
    {deck}
    {meta}
    onstart={() => go(deck?.done ? 'result' : deck && deck.decisions.size === 0 ? 'plan' : 'deck')}
    onreimport={() => go('upload')}
    onresult={() => go('result')}
    onsettings={openSettings}
    oninsights={() => go('insights')}
    {server}
    loadingNew={importing}
    onloadnew={loadNew}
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
    now={meta.now}
    onback={() => go('summary')}
    oncontinue={() => go('deck')}
    onsettings={openSettings}
    bulkUnsubscribe={cloud ? cloud.oauthClientId !== '' : hasClientId}
    supportUrl={cloud?.supportUrl ?? ''}
  />
{:else if screen === 'insights' && deck && meta}
  <Insights channels={deck.channels} {meta} onback={() => go('summary')} />
{:else if screen === 'settings' && deck}
  <Settings
    {deck}
    serverMode={server !== null || cloud !== null}
    onback={() => go(settingsFrom)}
    oncleared={cleared}
    onkeychange={async () => {
      await loadKey()
      kick()
    }}
  />
{/if}

<style>
  .boot {
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--space-16) var(--space-4);
    font-size: var(--text-base);
  }
  .boot:has(.spinner) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-6);
    min-height: 100dvh;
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
  .boot-note {
    margin: 0;
    color: var(--muted);
    font-size: var(--text-base);
    text-align: center;
  }
  .spinner {
    position: relative;
    width: 2rem;
    height: 2rem;
    color: var(--muted);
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
</style>
