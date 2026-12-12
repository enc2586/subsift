<script lang="ts">
  import { onMount } from 'svelte'
  import type { ServerStatus } from './lib/analysis'
  import { channelInfo } from './lib/channel-info.svelte'
  import { getSettings, loadImport } from './lib/db'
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
  import Insights from './ui/Insights.svelte'
  import Result from './ui/Result.svelte'
  import Settings from './ui/Settings.svelte'
  import Summary from './ui/Summary.svelte'

  type Screen = 'loading' | 'import' | 'summary' | 'deck' | 'result' | 'settings' | 'insights'

  let screen = $state<Screen>('loading')
  let deck = $state.raw<DeckState | null>(null)
  let meta = $state.raw<ImportMeta | null>(null)
  let loadError = $state('')
  let apiKey = $state('')
  let server = $state.raw<ServerStatus | null>(null)
  let importing = $state(false)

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
      if (!analysis) throw new Error('서버에서 분석 결과를 받지 못했습니다')
      await importAnalysis(analysis, settings, config)
      await channelInfo.reload()
      await loadKey()
      await reload()
      loadError = ''
      return true
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e)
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
      screen = 'import'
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
      if (!deck && s.analysis && !importing && screen === 'import') await autoImport()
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
    apiKey = (await getSettings()).apiKey.trim()
    if (!apiKey) channelInfo.stop()
  }

  /** Screens reachable via the URL hash (back button). */
  const HASHED: Screen[] = ['import', 'summary', 'deck', 'result', 'settings', 'insights']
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
    if (want && location.hash !== want) history.pushState(null, '', want)
  }

  async function reload(): Promise<boolean> {
    const [d, imp] = await Promise.all([DeckState.load(), loadImport()])
    deck = d
    meta = imp?.meta ?? null
    return d !== null && meta !== null
  }

  onMount(() => {
    void (async () => {
      try {
        const [loaded, status] = await Promise.all([
          reload(),
          getServerStatus(),
          channelInfo.load(),
          loadKey(),
        ]).then(([h, st]) => [h, st] as const)
        server = status
        // The config may have changed since the last import (e.g. an OAuth client ID was added).
        if (status) await applyServerConfig(await getServerConfig())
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
        // Always land on a valid screen: a deck needs data, otherwise import.
        const target: Screen = !has
          ? 'import'
          : hash === 'deck' && !deck?.done
            ? 'deck'
            : hash === 'result' || hash === 'insights'
              ? hash
              : 'summary'
        screen = target
        history.replaceState(null, '', `#${target}`)
        kick()
      } catch (e) {
        loadError = e instanceof Error ? e.message : String(e)
        screen = 'import'
      }
    })()

    const onvisible = () => {
      if (document.visibilityState === 'visible' && server && !pollWanted) void tick()
    }
    document.addEventListener('visibilitychange', onvisible)
    const onhash = () => {
      const h = location.hash.slice(1) as Screen
      if (screen === 'loading' || !HASHED.includes(h)) return
      if (h !== 'import' && !deck) screen = 'import'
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
    await reload()
    go(deck ? 'summary' : 'import')
    kick()
  }

  async function cleared() {
    channelInfo.reset()
    apiKey = ''
    deck = null
    meta = null
    go('import')
  }
</script>

{#if screen === 'loading' || (importing && !deck)}
  <p class="boot muted">{importing ? 'Mac의 분석 결과를 불러오는 중…' : '불러오는 중…'}</p>
{:else if screen === 'import'}
  {#if loadError}<p class="boot err">저장된 데이터를 읽지 못했습니다: {loadError}</p>{/if}
  <Import hasData={deck !== null} {server} onimported={imported} oncancel={() => go('summary')} />
{:else if screen === 'summary' && deck && meta}
  <Summary
    {deck}
    {meta}
    onstart={() => go(deck?.done ? 'result' : 'deck')}
    onreimport={() => go('import')}
    onresult={() => go('result')}
    onsettings={openSettings}
    oninsights={() => go('insights')}
    {server}
    loadingNew={importing}
    onloadnew={loadNew}
  />
{:else if screen === 'deck' && deck && meta}
  <Deck
    {deck}
    now={meta.now}
    extra={(id) => channelInfo.get(id)}
    onfinish={() => go('result')}
    onsettings={openSettings}
    onpause={() => go('summary')}
  />
{:else if screen === 'result' && deck && meta}
  <Result
    {deck}
    now={meta.now}
    onback={() => go('summary')}
    oncontinue={() => go('deck')}
    onsettings={openSettings}
  />
{:else if screen === 'insights' && deck && meta}
  <Insights channels={deck.channels} {meta} onback={() => go('summary')} />
{:else if screen === 'settings' && deck}
  <Settings
    {deck}
    serverMode={server !== null}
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
    padding: 4rem 1rem;
    font-size: 0.9375rem;
  }
  .err {
    color: var(--unsub);
  }
</style>
