<script lang="ts">
  import { onMount } from 'svelte'
  import { BUILD, buildLabel, checkForUpdate, installUpdate } from '../lib/app-update'
  import type { UpdateStatus } from '../lib/app-update'
  import { DEFAULT_SETTINGS, clearAll, getSettings, putSettings } from '../lib/db'
  import { clearProgress } from '../lib/onboarding'
  import { clearConsent, PRIVACY_URL, TERMS_URL } from '../lib/consent'
  import type { DeckState } from '../lib/deck.svelte'
  import { DEFAULT_THRESHOLDS, suggest } from '../lib/stats'
  import type { SortMode, Thresholds } from '../lib/stats'
  import { buzz, canVibrate } from '../lib/haptics'
  import { clearTheme, getTheme, setTheme } from '../lib/theme'
  import type { Theme } from '../lib/theme'
  import { CLASSIC, clearDesign, DESIGNS, getDesign, setDesign } from '../lib/design'
  import type { Design } from '../lib/design'
  import { getLocalePref, LOCALE_NAMES, LOCALES, setLocalePref, t } from '../lib/i18n.svelte'
  import type { LocalePref, PlainKey } from '../lib/i18n.svelte'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'
  import Icon from './Icon.svelte'
  import ThemePicker from './ThemePicker.svelte'
  import ThresholdSheet from './ThresholdSheet.svelte'
  import { shownValue, THRESHOLD_FIELDS } from '../lib/threshold-fields'
  import type { ThresholdField } from '../lib/threshold-fields'
  import { SUGGESTION_KEY } from './Card.svelte'
  import type { Suggestion } from '../lib/types'
  import { Button } from '$ui/primitives/button'
  import { NativeSelect } from '$ui/primitives/native-select'

  /** Row icon size: classic draws it on a filled tile. */
  const TILE = CLASSIC ? 18 : 22

  let {
    deck,
    onback,
    oncleared,
  }: {
    deck: DeckState
    onback: () => void
    oncleared: () => void
  } = $props()

  const SORTS: [SortMode, PlainKey][] = [
    ['suggestion', 'settings.sortSuggestion'],
    ['name', 'settings.sortName'],
    ['most', 'settings.sortMost'],
    ['random', 'settings.sortRandom'],
  ]

  let theme = $state<Theme>(getTheme())
  const DESIGN_NAMES: Record<Design, PlainKey> = {
    arcade: 'settings.designArcade',
    classic: 'settings.designClassic',
  }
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
  let haptics = $state(DEFAULT_SETTINGS.haptics)
  /** As stored. */
  let thresholds = $state.raw<Thresholds>(DEFAULT_THRESHOLDS)
  /** The threshold whose dialog is open. */
  let editing = $state.raw<ThresholdField | null>(null)
  let toast = $state('')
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

  $effect(() => {
    void getSettings().then((s) => {
      sortMode = s.sortMode
      haptics = s.haptics
      thresholds = s.thresholds
      loaded = true
    })
  })

  const changed = $derived(
    THRESHOLD_FIELDS.some((f) => shownValue(thresholds, f) !== shownValue(DEFAULT_THRESHOLDS, f)),
  )
  const countIn = (next: Thresholds, group: Suggestion) =>
    deck.channels.filter(
      (c) => suggest(c.stats, deck.channels.length, deck.now, next, c.activity) === group,
    ).length

  async function saveThresholds(next: Thresholds) {
    try {
      const s = await getSettings()
      await putSettings({ ...s, thresholds: next })
      await deck.applyThresholds(next)
      thresholds = next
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

  async function wipe() {
    if (!confirm(t('settings.wipeConfirm'))) return
    await clearAll()
    clearTheme()
    clearDesign()
    await setLocalePref('auto').catch(() => undefined)
    clearProgress()
    clearConsent()
    oncleared()
  }
</script>

<main class="screen">
  <Header title={t('nav.settings')} back={onback} backLabel={t('settings.back')} />

  <section class="section enter" style:--i={0} aria-labelledby="h-version">
    <h2 id="h-version" class="sr-only">{t('settings.version')}</h2>
    <ul class="list">
      <li class="about">
        <img class="app-icon" src="/icons/icon-192.png" alt="" width="56" height="56" />
        <span class="text">
          <span class="app-name">Subsift</span>
          <span class="tnum about-version">
            {t('settings.currentVersion')}
            <span>{buildLabel(BUILD)}</span>
          </span>
        </span>
        <Button
          class="ml-auto"
          size={CLASSIC ? 'default' : 'sm'}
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

  <section class="section enter" style:--i={1}>
    <h2 class="section-title">{t('settings.display')}</h2>
    <ul class="list">
      <li class="themes">
        <ThemePicker value={theme} onchange={(v) => ((theme = v), setTheme(v))} />
      </li>
      <li>
        <label>
          <span class="tile"><Icon name="globe" size={TILE} /></span>
          <span class="text">{t('settings.language')}</span>
          <NativeSelect bind:value={localePref} onchange={changeLocale}>
            <option value="auto">{t('settings.languageAuto')}</option>
            {#each LOCALES as loc (loc)}<option value={loc} lang={loc}>
                {LOCALE_NAMES[loc]}
              </option>{/each}
          </NativeSelect>
        </label>
      </li>
      <li>
        <label>
          <span class="tile"><Icon name="palette" size={TILE} /></span>
          <span class="text">
            <span id="l-design">{t('settings.design')}</span>
            <span class="hint" id="d-design">{t('settings.designNote')}</span>
          </span>
          <NativeSelect
            value={getDesign()}
            onchange={(e) => setDesign(e.currentTarget.value as Design)}
            aria-labelledby="l-design"
            aria-describedby="d-design"
          >
            {#each DESIGNS as d (d)}<option value={d}>{t(DESIGN_NAMES[d])}</option>{/each}
          </NativeSelect>
        </label>
      </li>
    </ul>
  </section>

  <section class="section enter" style:--i={2}>
    <h2 class="section-title">{t('settings.deck')}</h2>
    <ul class="list">
      <li>
        <label>
          <span class="tile"><Icon name="cards" size={TILE} /></span>
          <span class="text">{t('settings.cardOrder')}</span>
          <NativeSelect bind:value={sortMode} onchange={changeSort} disabled={!loaded}>
            {#each SORTS as [v, k] (v)}<option value={v}>{t(k)}</option>{/each}
          </NativeSelect>
        </label>
      </li>
      {#if sortMode === 'random'}
        <li>
          <button class="row-action" type="button" onclick={reshuffle}>
            <span class="tile"><Icon name="shuffle" size={TILE} /></span>
            <span class="text link">{t('settings.reshuffle')}</span>
          </button>
        </li>
      {/if}
      {#if canVibrate()}
        <li>
          <label>
            <span class="tile"><Icon name="vibrate" size={TILE} /></span>
            <span class="text">
              <span id="l-haptics">{t('settings.vibrateOnSwipe')}</span>
              <span class="hint" id="d-haptics">
                {t('settings.vibrationNote')}
              </span>
            </span>
            <input
              class="switch"
              data-press={CLASSIC ? undefined : 'sm'}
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

  <section class="section enter" style:--i={3} aria-labelledby="h-thresholds">
    <h2 id="h-thresholds" class="section-title">{t('settings.thresholds')}</h2>
    <ul class="list">
      {#each THRESHOLD_FIELDS as f (f.key)}
        <li>
          <button
            class="row-action"
            type="button"
            aria-haspopup="dialog"
            disabled={!loaded}
            onclick={() => (editing = f)}
          >
            <span class="text">
              <span>{t(SUGGESTION_KEY[f.group])}</span>
              <span class="hint tabular-nums">
                {t(f.rule, { n: shownValue(thresholds, f) })}
              </span>
            </span>
            <span class="chevron"><Icon name="chevron-right" size={18} /></span>
          </button>
        </li>
      {/each}
    </ul>
    {#if changed}
      <div>
        <Button
          variant="outline"
          size={CLASSIC ? 'default' : 'sm'}
          onclick={() => saveThresholds({ ...DEFAULT_THRESHOLDS })}
        >
          {t('settings.defaults')}
        </Button>
      </div>
    {/if}
  </section>

  <section class="section enter" style:--i={4}>
    <h2 class="section-title">{t('settings.privacy')}</h2>
    <ul class="list">
      {#each [['consent.privacy', PRIVACY_URL, 'lock'], ['consent.terms', TERMS_URL, 'file']] as const as [label, href, icon] (href)}
        <li>
          <a class="row-action" {href} target="_blank" rel="noopener">
            <span class="tile"><Icon name={icon} size={TILE} /></span>
            <span class="text">{t(label)}</span>
            <Icon name="external" size={16} class="chevron" />
          </a>
        </li>
      {/each}
      <li>
        <button class="row-action danger" onclick={wipe}>
          <span class="tile"><Icon name="trash" size={TILE} /></span>
          <span class="text">{t('settings.wipe')}</span>
        </button>
      </li>
    </ul>
    <p class="note">{t('settings.privacyNote')}</p>
  </section>
</main>

{#if editing}
  <ThresholdSheet
    field={editing}
    {thresholds}
    count={countIn}
    {haptics}
    onsave={(next) => void saveThresholds(next)}
    onclose={() => (editing = null)}
  />
{/if}

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .section p {
    margin: 0;
  }
  .note {
    padding: 0 var(--space-1);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
    color: var(--ink-3);
  }
  .note:empty {
    display: none;
  }

  /* Rows: an icon, a title with an optional line under it, the control at the end */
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
    font-weight: 700;
    line-height: var(--leading-compact);
  }
  .tile {
    display: grid;
    flex: none;
    place-items: center;
    width: 1.5rem;
    color: var(--ink-2);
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
    box-shadow: 0 0 0 2px var(--line);
  }
  .app-name {
    font-family: var(--font-display);
    font-size: var(--text-22);
    font-weight: 400;
    line-height: var(--leading-snug);
  }
  .about-version {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: var(--leading-compact);
  }

  .list > li.themes {
    padding-block: var(--space-4);
  }

  /* Whole-row buttons: 56px with the li's padding */
  .list .row-action {
    min-height: 32px;
  }
  .link {
    color: var(--link);
  }
  .row-action.danger,
  .row-action.danger .tile {
    color: var(--red-ink);
  }

  .hint {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: var(--leading-compact);
  }

  /* A fat pill: green when on. The knob slides on the `press` spring (set by motion.ts). The
     lip comes from data-press. */
  .switch {
    --lip-c: var(--lip);
    appearance: none;
    flex: none;
    position: relative;
    width: 3.5rem;
    height: 2rem;
    border-radius: var(--radius-full);
    background: var(--border-strong);
    cursor: pointer;
  }
  .switch::after {
    content: '';
    position: absolute;
    top: var(--space-1);
    left: var(--space-1);
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 50%;
    background: #fff;
    transition: transform var(--press-dur) var(--press-ease);
  }
  .switch:checked {
    --lip-c: var(--green-lip);
    background: var(--green);
  }
  .switch:checked::after {
    transform: translateX(1.5rem);
  }
  .switch:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .switch:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: 3px;
  }

  /* Classic design */
  :global([data-design='classic']) .note {
    line-height: var(--leading-normal);
  }
  :global([data-design='classic']) .text {
    font-weight: inherit;
    line-height: var(--leading-snug);
  }
  :global([data-design='classic']) .tile {
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--fg);
  }
  /* Hairlines start after the tile, as in iOS Settings */
  :global([data-design='classic']) .list > li:has(.tile) + li:has(.tile) {
    position: relative;
    border-top: 0;
  }
  :global([data-design='classic']) .list > li:has(.tile) + li:has(.tile)::before {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    left: 3.75rem;
    height: 1px;
    background: var(--border);
  }
  :global([data-design='classic']) .app-icon {
    box-shadow: 0 0 0 1px var(--border);
  }
  :global([data-design='classic']) .app-name {
    font-family: inherit;
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
  }
  :global([data-design='classic']) .about-version,
  :global([data-design='classic']) .hint {
    font-weight: inherit;
    line-height: var(--leading-snug);
  }
  :global([data-design='classic']) .link {
    font-weight: 500;
  }
  :global([data-design='classic']) .row-action.danger {
    font-weight: 550;
  }
  :global([data-design='classic']) .switch {
    width: 2.75rem;
    height: 1.625rem;
    transition: background-color var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .switch::after {
    top: 2px;
    left: 2px;
    width: calc(1.625rem - 4px);
    height: calc(1.625rem - 4px);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.3);
    transition: transform var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .switch:checked {
    background: var(--keep);
  }
  :global([data-design='classic']) .switch:checked::after {
    transform: translateX(1.125rem);
  }
  :global([data-design='classic']) .switch:disabled {
    opacity: 1;
    cursor: pointer;
  }
  :global([data-design='classic']) .switch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) .switch,
    :global([data-design='classic']) .switch::after {
      transition: none;
    }
  }
</style>
