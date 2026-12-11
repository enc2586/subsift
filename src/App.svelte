<script lang="ts">
  import { onMount } from 'svelte'
  import { loadImport } from './lib/db'
  import type { ImportMeta } from './lib/db'
  import { DeckState } from './lib/deck.svelte'
  import Deck from './ui/Deck.svelte'
  import Done from './ui/Done.svelte'
  import Import from './ui/Import.svelte'
  import Summary from './ui/Summary.svelte'

  type Screen = 'loading' | 'import' | 'summary' | 'deck' | 'done'

  let screen = $state<Screen>('loading')
  let deck = $state.raw<DeckState | null>(null)
  let meta = $state.raw<ImportMeta | null>(null)
  let loadError = $state('')

  /** Screens reachable via the URL hash (back button); 'done' is derived from the deck. */
  const HASHED: Screen[] = ['import', 'summary', 'deck']

  function go(next: Screen) {
    screen = next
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
        const hash = location.hash.slice(1)
        // Always land on a valid screen: a deck needs data, otherwise import.
        const target: Screen = !has ? 'import' : hash === 'deck' && !deck?.done ? 'deck' : 'summary'
        screen = target
        history.replaceState(null, '', `#${target}`)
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
  }

  async function cleared() {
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
    onstart={() => go(deck?.done ? 'done' : 'deck')}
    onreimport={() => go('import')}
    oncleared={cleared}
    onsortchange={async () => void (await reload())}
  />
{:else if screen === 'deck' && deck && meta}
  <Deck {deck} now={meta.now} onfinish={() => go('done')} />
{:else if screen === 'done' && deck}
  <Done {deck} onback={() => go('summary')} />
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
