<script lang="ts">
  import { onMount } from 'svelte'
  import { BUILD, buildLabel, checkForUpdate, installUpdate } from '../lib/app-update'
  import type { UpdateStatus } from '../lib/app-update'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { DEFAULT_SETTINGS, clearAll, getSettings, putSettings } from '../lib/db'
  import { clearProgress } from '../lib/onboarding'
  import type { DeckState } from '../lib/deck.svelte'
  import { validateApiKey } from '../lib/youtube'
  import { DEFAULT_THRESHOLDS } from '../lib/stats'
  import type { SortMode, Thresholds } from '../lib/stats'
  import { buzz, canVibrate } from '../lib/haptics'
  import { clearTheme, getTheme, setTheme } from '../lib/theme'
  import type { Theme } from '../lib/theme'
  import { getLocalePref, LOCALE_NAMES, LOCALES, setLocalePref, t, tm } from '../lib/i18n.svelte'
  import type { LocalePref, PlainKey } from '../lib/i18n.svelte'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'
  import Icon from './Icon.svelte'
  import ThemePicker from './ThemePicker.svelte'
  import ThresholdField from './ThresholdField.svelte'
  import { Button } from '$ui/primitives/button'
  import { Input } from '$ui/primitives/input'
  import { NativeSelect } from '$ui/primitives/native-select'

  let {
    deck,
    serverMode = false,
    onback,
    oncleared,
    onkeychange,
  }: {
    deck: DeckState
    /** Running against the local server, whose private/config.json holds the keys. */
    serverMode?: boolean
    onback: () => void
    oncleared: () => void
    /** Called after the API key was saved or removed. */
    onkeychange?: () => void
  } = $props()

  const SORTS: [SortMode, PlainKey][] = [
    ['suggestion', 'settings.sortSuggestion'],
    ['name', 'settings.sortName'],
    ['most', 'settings.sortMost'],
    ['random', 'settings.sortRandom'],
  ]

  let theme = $state<Theme>(getTheme())
  let localePref = $state<LocalePref>(getLocalePref())
  async function changeLocale() {
    try {
      await setLocalePref(localePref)
    } catch {
      toast = t('settings.saveFailed')
    }
  }
  let loaded = $state(false)
  let sortMode = $state<SortMode>('suggestion')
  let includeMusic = $state(false)
  let haptics = $state(DEFAULT_SETTINGS.haptics)
  let staleDays = $state(DEFAULT_THRESHOLDS.staleDays)
  let rareMax = $state(DEFAULT_THRESHOLDS.rareMax)
  let frequent90d = $state(DEFAULT_THRESHOLDS.frequent90d)
  let topPercent = $state(DEFAULT_THRESHOLDS.frequentTopRatio * 100)
  let toast = $state('')
  let apiKey = $state('')
  let oauthClientId = $state('')
  let showKey = $state(false)
  let keyBusy = $state(false)
  let keyMsg = $state<{ ok: boolean; text: string } | null>(null)
  /** null until the first check has finished. */
  let update = $state<UpdateStatus | null>(null)
  let updateBusy = $state<'check' | 'install' | null>(null)

  async function checkUpdate() {
    updateBusy = 'check'
    update = await checkForUpdate()
    updateBusy = null
  }

  async function runUpdate() {
    updateBusy = 'install'
    try {
      await installUpdate()
    } catch {
      updateBusy = null
      toast = t('settings.updateFailed')
    }
  }

  onMount(checkUpdate)

  function fill(t: Thresholds) {
    staleDays = t.staleDays
    rareMax = t.rareMax
    frequent90d = t.frequent90d
    topPercent = Math.round(t.frequentTopRatio * 100)
  }

  $effect(() => {
    void getSettings().then((s) => {
      sortMode = s.sortMode
      includeMusic = s.includeMusic
      haptics = s.haptics
      apiKey = s.apiKey
      oauthClientId = s.oauthClientId
      fill(s.thresholds)
      loaded = true
    })
  })

  const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, Number.isFinite(v) ? Math.round(v) : lo))

  async function saveThresholds() {
    const next: Thresholds = {
      staleDays: clamp(staleDays, 30, 3650),
      rareMax: clamp(rareMax, 1, 50),
      frequent90d: clamp(frequent90d, 1, 200),
      frequentTopRatio: clamp(topPercent, 1, 100) / 100,
    }
    fill(next)
    try {
      const s = await getSettings()
      await putSettings({ ...s, thresholds: next })
      await deck.applyThresholds(next)
      toast = t('settings.thresholdsSaved')
    } catch {
      toast = t('settings.saveFailed')
    }
  }

  const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!

  async function changeSort() {
    const s = await getSettings()
    const shuffleSeed = sortMode === 'random' ? newSeed() : s.shuffleSeed
    await putSettings({ ...s, sortMode, shuffleSeed })
    deck.resort(sortMode, shuffleSeed)
  }

  async function reshuffle() {
    const s = await getSettings()
    const shuffleSeed = newSeed()
    await putSettings({ ...s, sortMode: 'random', shuffleSeed })
    deck.resort('random', shuffleSeed)
    toast = t('settings.reshuffled')
  }

  async function changeHaptics() {
    // Turning it on lets the user feel it right away.
    if (haptics) buzz()
    try {
      const s = await getSettings()
      await putSettings({ ...s, haptics })
    } catch {
      toast = t('settings.saveFailed')
    }
  }

  async function changeMusic() {
    const s = await getSettings()
    await putSettings({ ...s, includeMusic })
  }

  async function checkKey() {
    const key = apiKey.trim()
    if (!key) return
    keyBusy = true
    keyMsg = null
    const r = await validateApiKey(key)
    keyMsg = r.ok ? { ok: true, text: t('settings.keyOk') } : { ok: false, text: r.error }
    keyBusy = false
  }

  async function saveIntegration() {
    try {
      const s = await getSettings()
      const key = apiKey.trim()
      await putSettings({ ...s, apiKey: key, oauthClientId: oauthClientId.trim() })
      apiKey = key
      oauthClientId = oauthClientId.trim()
      toast = t('settings.integrationSaved')
      onkeychange?.()
    } catch {
      toast = t('settings.saveFailed')
    }
  }

  async function clearThumbs() {
    try {
      await channelInfo.clear()
      toast = t('settings.thumbsCleared')
      onkeychange?.()
    } catch {
      toast = t('settings.clearFailed')
    }
  }

  async function wipe() {
    if (!confirm(t('settings.wipeConfirm'))) return
    await clearAll()
    clearTheme()
    await setLocalePref('auto').catch(() => undefined)
    clearProgress()
    oncleared()
  }
</script>

<main class="screen">
  <Header title={t('nav.settings')} back={onback} backLabel={t('settings.back')} />

  <section class="section" aria-labelledby="h-version">
    <h2 id="h-version" class="sr-only">{t('settings.version')}</h2>
    <ul class="list">
      <li class="about">
        <img class="app-icon" src="/icons/icon-192.png" alt="" width="56" height="56" />
        <span class="text">
          <span class="app-name">Subsift</span>
          <span class="tnum text-sm leading-snug text-muted-foreground">
            {t('settings.currentVersion')}
            <span data-testid="build">{buildLabel(BUILD)}</span>
          </span>
        </span>
        <Button
          class="ml-auto"
          variant={update?.kind === 'available' ? 'default' : 'outline'}
          onclick={update?.kind === 'available' ? runUpdate : checkUpdate}
          disabled={updateBusy !== null}
        >
          {#if updateBusy === 'check'}
            {t('settings.checking')}
          {:else if updateBusy === 'install'}
            {t('settings.updating')}
          {:else if update?.kind === 'available'}
            {t('settings.updateNow')}
          {:else}
            {t('settings.checkUpdate')}
          {/if}
        </Button>
      </li>
    </ul>
    <p class="note" role="status">
      {#if update?.kind === 'available'}
        {t('settings.updateAvailable', { version: buildLabel(update.latest) })}
      {:else if update?.kind === 'current'}
        {t('settings.upToDate')}
      {:else if update?.kind === 'unknown'}
        {t('settings.updateUnknown')}
      {/if}
    </p>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.display')}</h2>
    <ul class="list">
      <li class="themes">
        <ThemePicker value={theme} onchange={(v) => ((theme = v), setTheme(v))} />
      </li>
      <li>
        <label>
          <span class="tile"><Icon name="globe" size={18} /></span>
          <span class="text">{t('settings.language')}</span>
          <NativeSelect
            class="max-w-48"
            bind:value={localePref}
            onchange={changeLocale}
            data-testid="language"
          >
            <option value="auto">{t('settings.languageAuto')}</option>
            {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
                {LOCALE_NAMES[loc]}
              </option>{/each}
          </NativeSelect>
        </label>
      </li>
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.deck')}</h2>
    <ul class="list">
      <li>
        <label>
          <span class="tile"><Icon name="cards" size={18} /></span>
          <span class="text">{t('settings.cardOrder')}</span>
          <NativeSelect
            class="max-w-48"
            bind:value={sortMode}
            onchange={changeSort}
            disabled={!loaded}
          >
            {#each SORTS as [v, k] (v)}<option value={v}>{t(k)}</option>{/each}
          </NativeSelect>
        </label>
      </li>
      {#if sortMode === 'random'}
        <li>
          <button class="row-action" type="button" onclick={reshuffle}>
            <span class="tile"><Icon name="shuffle" size={18} /></span>
            <span class="text link">{t('settings.reshuffle')}</span>
          </button>
        </li>
      {/if}
      {#if canVibrate()}
        <li>
          <label>
            <span class="tile"><Icon name="vibrate" size={18} /></span>
            <span class="text">
              <span id="l-haptics">{t('settings.vibrateOnSwipe')}</span>
              <span class="text-sm leading-snug text-muted-foreground" id="d-haptics">{t('settings.vibrationNote')}</span>
            </span>
            <input
              class="switch"
              type="checkbox"
              role="switch"
              bind:checked={haptics}
              onchange={changeHaptics}
              disabled={!loaded}
              aria-labelledby="l-haptics"
              aria-describedby="d-haptics"
            />
          </label>
        </li>
      {/if}
    </ul>
  </section>

  <form
    class="section"
    onsubmit={(e) => (e.preventDefault(), void saveThresholds())}
    aria-labelledby="h-thresholds"
  >
    <h2 id="h-thresholds" class="section-title">{t('settings.thresholds')}</h2>
    <ul class="list">
      <li>
        <ThresholdField
          title={t('suggest.stale')}
          sub={t('settings.staleDays')}
          bind:value={staleDays}
          min={30}
          max={3650}
          step={10}
          disabled={!loaded}
        />
      </li>
      <li>
        <ThresholdField
          title={t('suggest.rare')}
          sub={t('settings.rareMax')}
          bind:value={rareMax}
          min={1}
          max={50}
          step={1}
          disabled={!loaded}
        />
      </li>
      <li>
        <ThresholdField
          title={t('suggest.frequent')}
          sub={t('settings.frequent90d')}
          bind:value={frequent90d}
          min={1}
          max={200}
          step={1}
          disabled={!loaded}
        />
      </li>
      <li>
        <ThresholdField
          title={t('suggest.frequent')}
          sub={t('settings.topPercent')}
          bind:value={topPercent}
          min={1}
          max={100}
          step={1}
          disabled={!loaded}
        />
      </li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button type="submit" disabled={!loaded}>
        {t('settings.save')}
      </Button>
      <Button variant="outline" onclick={() => fill(DEFAULT_THRESHOLDS)}>
        {t('settings.defaults')}
      </Button>
    </div>
  </form>

  <section class="section">
    <h2 class="section-title">{t('settings.importing')}</h2>
    <ul class="list">
      <li>
        <label>
          <span class="tile"><Icon name="music" size={18} /></span>
          <span class="text">
            <span id="l-music">{t('settings.includeMusic')}</span>
            <span class="text-sm leading-snug text-muted-foreground" id="d-music">{t('settings.nextImport')}</span>
          </span>
          <input
            class="switch"
            type="checkbox"
            role="switch"
            bind:checked={includeMusic}
            onchange={changeMusic}
            disabled={!loaded}
            aria-labelledby="l-music"
            aria-describedby="d-music"
          />
        </label>
      </li>
    </ul>
  </section>

  {#if !serverMode}
    <form
      class="section"
      onsubmit={(e) => (e.preventDefault(), void saveIntegration())}
      aria-labelledby="h-integration"
    >
      <h2 id="h-integration" class="section-title">{t('settings.integration')}</h2>
      <ul class="list">
        <li class="stack">
          <label>
            <span class="tile"><Icon name="key" size={18} /></span>
            <span class="text">{t('settings.apiKey')}</span>
            <span class="keyrow">
              <Input
                class="w-44"
                type={showKey ? 'text' : 'password'}
                bind:value={apiKey}
                autocomplete="off"
                spellcheck="false"
                autocapitalize="off"
                aria-label={t('settings.apiKey')}
                disabled={!loaded}
              />
              <Button variant="secondary" onclick={() => (showKey = !showKey)}>
                {showKey ? t('settings.hide') : t('settings.show')}
              </Button>
            </span>
          </label>
          {#if keyMsg}
            <p class:ok={keyMsg.ok} class:text-unsub={!keyMsg.ok} class="small under" role="status">
              {keyMsg.text}
            </p>
          {/if}
          {#if channelInfo.status}
            <p class="small under text-unsub" role="status">{tm(channelInfo.status)}</p>
          {/if}
        </li>
        <li>
          <label>
            <span class="tile"><Icon name="id-card" size={18} /></span>
            <span class="text">{t('settings.clientId')}</span>
            <Input
              class="max-w-88 min-w-0 flex-[1_1_14rem]"
              type="text"
              bind:value={oauthClientId}
              autocomplete="off"
              spellcheck="false"
              placeholder="…apps.googleusercontent.com"
              aria-label={t('settings.clientId')}
              disabled={!loaded}
            />
          </label>
        </li>
      </ul>
      <p class="note">
        {t('settings.integrationNote1')}
        <a
          href="https://github.com/enc2586/subsift#youtube-api-키-만들기-선택"
          target="_blank"
          rel="noopener noreferrer"
        >
          README
        </a>{t('settings.integrationNote2')}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" disabled={!loaded}>
          {t('settings.apply')}
        </Button>
        <Button
          variant="outline"
          onclick={checkKey}
          disabled={!loaded || keyBusy || !apiKey.trim()}
        >
          {keyBusy ? t('settings.checking') : t('settings.checkKey')}
        </Button>
        <Button variant="outline" onclick={clearThumbs}>
          {t('settings.clearThumbs')}
        </Button>
      </div>
    </form>
  {/if}

  <section class="section">
    <h2 class="section-title">{t('settings.privacy')}</h2>
    <ul class="list">
      <li>
        <button class="row-action danger" onclick={wipe}>
          <span class="tile"><Icon name="trash" size={18} /></span>
          <span class="text">{t('settings.wipe')}</span>
        </button>
      </li>
    </ul>
    <p class="note">{t('settings.privacyNote')}</p>
  </section>
</main>

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .section p {
    margin: 0;
  }
  .note {
    padding: 0 var(--space-1);
    font-size: var(--text-sm);
    line-height: var(--leading-normal);
    color: var(--muted);
  }
  .note:empty {
    display: none;
  }

  /* Rows: optional icon tile, a title with an optional line under it, the control at the end */
  .list label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    width: 100%;
  }
  /* On a narrow screen the control moves under the title instead of squeezing it */
  .list label > :global(:last-child) {
    margin-left: auto;
  }
  .list > li:has(label) {
    padding-block: var(--space-2);
  }
  .text {
    display: flex;
    flex: 1 1 9rem;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
    padding-block: var(--space-1);
    line-height: var(--leading-snug);
  }
  .tile {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--fg);
  }
  /* Hairlines start after the tile, as in iOS Settings */
  .list > li:has(.tile) + li:has(.tile) {
    position: relative;
    border-top: 0;
  }
  .list > li:has(.tile) + li:has(.tile)::before {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    left: 3.75rem;
    height: 1px;
    background: var(--border);
  }

  /* App identity row */
  .about {
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-4);
  }
  .list > li.about {
    padding-block: var(--space-4);
  }
  .app-icon {
    flex: none;
    width: 3.5rem;
    height: 3.5rem;
    border-radius: var(--radius-lg);
    box-shadow: 0 0 0 1px var(--border);
  }
  .app-name {
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
  }

  .list > li.themes {
    padding-block: var(--space-4) var(--space-4);
  }

  /* Whole-row buttons: the same 52px as the other rows */
  .list .row-action {
    min-height: 32px;
  }
  .link {
    color: var(--accent);
    font-weight: 500;
  }
  .row-action.danger {
    color: var(--unsub);
    font-weight: 550;
  }
  .row-action.danger .tile {
    color: var(--unsub);
  }

  .list > li.stack {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }
  .under {
    padding: 0 0 var(--space-1) var(--space-12);
  }
  .keyrow {
    display: flex;
    gap: var(--space-2);
  }
  .ok {
    color: var(--keep);
  }
  .switch {
    appearance: none;
    flex: none;
    width: 2.75rem;
    height: 1.625rem;
    border-radius: var(--radius-full);
    background: var(--border-strong);
    position: relative;
    cursor: pointer;
    transition: background-color var(--dur) var(--ease-out);
  }
  .switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: calc(1.625rem - 4px);
    height: calc(1.625rem - 4px);
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.3);
    transition: transform var(--dur) var(--ease-out);
  }
  .switch:checked {
    background: var(--keep);
  }
  .switch:checked::after {
    transform: translateX(1.125rem);
  }
  @media (prefers-reduced-motion: reduce) {
    .switch,
    .switch::after {
      transition: none;
    }
  }
</style>
