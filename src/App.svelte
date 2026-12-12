<script lang="ts">
  import { onMount } from 'svelte'
  import { channelInfo } from './lib/channel-info.svelte'
  import { getSettings, loadImport } from './lib/db'
  import type { ImportMeta } from './lib/db'
  import { DeckState } from './lib/deck.svelte'
  import Deck from './ui/Deck.svelte'
  import Import from './ui/Import.svelte'
  import Result from './ui/Result.svelte'
  import Settings from './ui/Settings.svelte'
  import Summary from './ui/Summary.svelte'

  type Screen = 'loading' | 'import' | 'summary' | 'deck' | 'result' | 'settings'

  let screen = $state<Screen>('loading')
  let deck = $state.raw<DeckState | null>(null)
  let meta = $state.raw<ImportMeta | null>(null)
  let loadError = $state('')
  let apiKey = $state('')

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
  const HASHED: Screen[] = ['import', 'summary', 'deck', 'result', 'settings']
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
        const has = await reload()
        await Promise.all([channelInfo.load(), loadKey()])
        const hash = location.hash.slice(1)
        // Always land on a valid screen: a deck needs data, otherwise import.
        const target: Screen = !has
          ? 'import'
          : hash === 'deck' && !deck?.done
            ? 'deck'
            : hash === 'result'
              ? 'result'
              : 'summary'
        screen = target
        history.replaceState(null, '', `#${target}`)
        kick()
      } catch (e) {
        loadError = e instanceof Error ? e.message : String(e)
        screen = 'import'
      }
    })()

    const onhash = () => {
      const h = location.hash.slice(1) as Screen
      if (screen === 'loading' || !HASHED.includes(h)) return
      if (h !== 'import' && !deck) screen = 'import'
      else screen = h
    }
    window.addEventListener('hashchange', onhash)
    window.addEventListener('popstate', onhash)
    return () => {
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

{#if screen === 'loading'}
  <p class="boot muted">불러오는 중…</p>
{:else if screen === 'import'}
  {#if loadError}<p class="boot err">저장된 데이터를 읽지 못했습니다: {loadError}</p>{/if}
  <Import hasData={deck !== null} onimported={imported} oncancel={() => go('summary')} />
{:else if screen === 'summary' && deck && meta}
  <Summary
    {deck}
    {meta}
    onstart={() => go(deck?.done ? 'result' : 'deck')}
    onreimport={() => go('import')}
    onresult={() => go('result')}
    onsettings={openSettings}
  />
{:else if screen === 'deck' && deck && meta}
  <Deck
    {deck}
    now={meta.now}
    apiKeyPresent={apiKey !== ''}
    extra={(id) => (apiKey ? channelInfo.get(id) : undefined)}
    onfinish={() => go('result')}
    onsettings={openSettings}
  />
{:else if screen === 'result' && deck && meta}
  <Result
    {deck}
    now={meta.now}
    onback={() => go('summary')}
    oncontinue={() => go('deck')}
    onsettings={openSettings}
  />
{:else if screen === 'settings' && deck}
  <Settings
    {deck}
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
    text-align: center;
    padding: 2rem 1rem;
  }
  .err {
    color: var(--unsub);
  }
</style>
