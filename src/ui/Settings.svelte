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
  import { buzz } from '../lib/haptics'
  import { clearTheme, getTheme, setTheme } from '../lib/theme'
  import { clearBreakSession } from '../lib/break-session'
  import type { Theme } from '../lib/theme'
  import { getLocalePref, LOCALE_NAMES, LOCALES, setLocalePref, t, tm } from '../lib/i18n.svelte'
  import type { LocalePref, PlainKey } from '../lib/i18n.svelte'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'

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

  const BREAKS = [0, 25, 50, 100]

  const THEMES: [Theme, PlainKey][] = [
    ['system', 'settings.themeSystem'],
    ['light', 'settings.themeLight'],
    ['dark', 'settings.themeDark'],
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
  let breakEvery = $state(DEFAULT_SETTINGS.breakEvery)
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
      breakEvery = s.breakEvery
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

  async function changeBreak() {
    try {
      const s = await getSettings()
      await putSettings({ ...s, breakEvery })
      toast = breakEvery > 0 ? t('settings.breakOn', { n: breakEvery }) : t('settings.breakOff')
    } catch {
      toast = t('settings.saveFailed')
    }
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
    clearBreakSession()
    clearProgress()
    oncleared()
  }
</script>

<main class="screen">
  <Header title={t('nav.settings')} back={onback} backLabel={t('settings.back')} />

  <form
    class="section"
    onsubmit={(e) => (e.preventDefault(), void saveThresholds())}
    aria-labelledby="h-thresholds"
  >
    <h2 id="h-thresholds" class="section-title">{t('settings.thresholds')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.staleDays')}</span>
          <input
            type="number"
            inputmode="numeric"
            min="30"
            max="3650"
            bind:value={staleDays}
            disabled={!loaded}
          />
        </label>
      </li>
      <li>
        <label>
          <span>{t('settings.rareMax')}</span>
          <input
            type="number"
            inputmode="numeric"
            min="1"
            max="50"
            bind:value={rareMax}
            disabled={!loaded}
          />
        </label>
      </li>
      <li>
        <label>
          <span>{t('settings.frequent90d')}</span>
          <input
            type="number"
            inputmode="numeric"
            min="1"
            max="200"
            bind:value={frequent90d}
            disabled={!loaded}
          />
        </label>
      </li>
      <li>
        <label>
          <span>{t('settings.topPercent')}</span>
          <input
            type="number"
            inputmode="numeric"
            min="1"
            max="100"
            bind:value={topPercent}
            disabled={!loaded}
          />
        </label>
      </li>
    </ul>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={!loaded}>{t('settings.save')}</button>
      <button class="btn" type="button" onclick={() => fill(DEFAULT_THRESHOLDS)}>
        {t('settings.defaults')}
      </button>
    </div>
  </form>

  <section class="section">
    <h2 class="section-title">{t('settings.sorting')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.cardOrder')}</span>
          <select bind:value={sortMode} onchange={changeSort} disabled={!loaded}>
            {#each SORTS as [v, k] (v)}<option value={v}>{t(k)}</option>{/each}
          </select>
        </label>
      </li>
      {#if sortMode === 'random'}
        <li>
          <button class="row-action" type="button" onclick={reshuffle}>
            {t('settings.reshuffle')}
          </button>
        </li>
      {/if}
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.display')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.theme')}</span>
          <select bind:value={theme} onchange={() => setTheme(theme)}>
            {#each THEMES as [v, k] (v)}<option value={v}>{t(k)}</option>{/each}
          </select>
        </label>
      </li>
      <li>
        <label>
          <span>{t('settings.language')}</span>
          <select bind:value={localePref} onchange={changeLocale} data-testid="language">
            <option value="auto">{t('settings.languageAuto')}</option>
            {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
                {LOCALE_NAMES[loc]}
              </option>{/each}
          </select>
        </label>
      </li>
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.breaks')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.breakWhile')}</span>
          <select bind:value={breakEvery} onchange={changeBreak} disabled={!loaded}>
            {#each BREAKS as v (v)}<option value={v}>
                {v === 0 ? t('settings.breakNever') : t('settings.breakEvery', { n: v })}
              </option>{/each}
          </select>
        </label>
      </li>
    </ul>
    <p class="note">{t('settings.breakNote')}</p>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.vibration')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.vibrateOnSwipe')}</span>
          <input
            class="switch"
            type="checkbox"
            role="switch"
            bind:checked={haptics}
            onchange={changeHaptics}
            disabled={!loaded}
          />
        </label>
      </li>
    </ul>
    <p class="note">{t('settings.vibrationNote')}</p>
  </section>

  <section class="section">
    <h2 class="section-title">{t('settings.importing')}</h2>
    <ul class="list">
      <li>
        <label>
          <span>{t('settings.includeMusic')}</span>
          <input
            class="switch"
            type="checkbox"
            role="switch"
            bind:checked={includeMusic}
            onchange={changeMusic}
            disabled={!loaded}
          />
        </label>
      </li>
    </ul>
    <p class="note">{t('settings.nextImport')}</p>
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
            <span>{t('settings.apiKey')}</span>
            <span class="keyrow">
              <input
                type={showKey ? 'text' : 'password'}
                bind:value={apiKey}
                autocomplete="off"
                spellcheck="false"
                autocapitalize="off"
                aria-label={t('settings.apiKey')}
                disabled={!loaded}
              />
              <button class="btn btn-secondary" type="button" onclick={() => (showKey = !showKey)}>
                {showKey ? t('settings.hide') : t('settings.show')}
              </button>
            </span>
          </label>
          {#if keyMsg}
            <p class:ok={keyMsg.ok} class:err={!keyMsg.ok} class="small" role="status">
              {keyMsg.text}
            </p>
          {/if}
          {#if channelInfo.status}
            <p class="err small" role="status">{tm(channelInfo.status)}</p>
          {/if}
        </li>
        <li>
          <label>
            <span>{t('settings.clientId')}</span>
            <input
              class="wide"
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
      <div class="row">
        <button class="btn btn-primary" type="submit" disabled={!loaded}>
          {t('settings.apply')}
        </button>
        <button
          class="btn"
          type="button"
          onclick={checkKey}
          disabled={!loaded || keyBusy || !apiKey.trim()}
        >
          {keyBusy ? t('settings.checking') : t('settings.checkKey')}
        </button>
        <button class="btn" type="button" onclick={clearThumbs}>{t('settings.clearThumbs')}</button>
      </div>
    </form>
  {/if}

  <section class="section">
    <h2 class="section-title">{t('settings.version')}</h2>
    <ul class="list">
      <li>
        <span>{t('settings.currentVersion')}</span>
        <span class="value" data-testid="build">{buildLabel(BUILD)}</span>
      </li>
      <li>
        <button
          class="row-action"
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
        </button>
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
    <h2 class="section-title">{t('settings.privacy')}</h2>
    <p class="note">{t('settings.privacyNote')}</p>
    <ul class="list">
      <li>
        <button class="row-action danger" onclick={wipe}>{t('settings.wipe')}</button>
      </li>
    </ul>
  </section>
</main>

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .section p {
    margin: 0;
  }
  .note {
    padding: 0 0.25rem;
    font-size: 0.8125rem;
    color: var(--muted);
  }
  .list label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    width: 100%;
  }
  .list > li:has(label) {
    padding-block: 0.375rem;
  }
  .value {
    margin-left: auto;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .list > li.stack {
    flex-direction: column;
    align-items: stretch;
    gap: 0;
  }
  input[type='number'] {
    width: 6rem;
    text-align: right;
  }
  select {
    max-width: 12rem;
  }
  .keyrow {
    display: flex;
    gap: 0.5rem;
  }
  .keyrow input {
    width: 11rem;
  }
  .keyrow .btn {
    min-height: 44px;
    padding: 0 0.875rem;
  }
  input.wide {
    flex: 1 1 14rem;
    min-width: 0;
    max-width: 22rem;
  }
  .list label:has(.wide) {
    flex-wrap: wrap;
  }
  .err {
    color: var(--unsub);
  }
  .ok {
    color: var(--keep);
  }
  input:disabled {
    opacity: 0.6;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .btn:disabled {
    opacity: 0.5;
  }
  .row-action.danger {
    color: var(--unsub);
    font-weight: 550;
  }
  .switch {
    appearance: none;
    flex: none;
    width: 2.75rem;
    height: 1.625rem;
    border-radius: 999px;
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
