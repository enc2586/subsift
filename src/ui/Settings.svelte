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

  const SORTS: [SortMode, string][] = [
    ['suggestion', '구독 취소 가능성 순'],
    ['name', '이름순'],
    ['most', '시청 많은 순'],
    ['random', '랜덤'],
  ]

  const BREAKS: [number, string][] = [
    [0, '끄기'],
    [25, '25장마다'],
    [50, '50장마다'],
    [100, '100장마다'],
  ]

  const THEMES: [Theme, string][] = [
    ['system', '기기 설정에 맞춤'],
    ['light', '라이트'],
    ['dark', '다크'],
  ]

  let theme = $state<Theme>(getTheme())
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
      toast = '업데이트하지 못했어요'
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
    const t: Thresholds = {
      staleDays: clamp(staleDays, 30, 3650),
      rareMax: clamp(rareMax, 1, 50),
      frequent90d: clamp(frequent90d, 1, 200),
      frequentTopRatio: clamp(topPercent, 1, 100) / 100,
    }
    fill(t)
    try {
      const s = await getSettings()
      await putSettings({ ...s, thresholds: t })
      await deck.applyThresholds(t)
      toast = '기준값을 저장했어요'
    } catch {
      toast = '저장하지 못했어요'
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
    toast = '카드 순서를 다시 섞었어요'
  }

  async function changeBreak() {
    try {
      const s = await getSettings()
      await putSettings({ ...s, breakEvery })
      toast =
        breakEvery > 0 ? `${breakEvery}장마다 쉬어 가기를 알려 드려요` : '쉬어 가기 알림을 껐어요'
    } catch {
      toast = '저장하지 못했어요'
    }
  }

  async function changeHaptics() {
    // Turning it on lets the user feel it right away.
    if (haptics) buzz()
    try {
      const s = await getSettings()
      await putSettings({ ...s, haptics })
    } catch {
      toast = '저장하지 못했어요'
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
    keyMsg = r.ok ? { ok: true, text: '키가 정상적으로 동작해요' } : { ok: false, text: r.error }
    keyBusy = false
  }

  async function saveIntegration() {
    try {
      const s = await getSettings()
      const key = apiKey.trim()
      await putSettings({ ...s, apiKey: key, oauthClientId: oauthClientId.trim() })
      apiKey = key
      oauthClientId = oauthClientId.trim()
      toast = '연동 설정을 적용했어요'
      onkeychange?.()
    } catch {
      toast = '저장하지 못했어요'
    }
  }

  async function clearThumbs() {
    try {
      await channelInfo.clear()
      toast = '썸네일 캐시를 지웠어요'
      onkeychange?.()
    } catch {
      toast = '지우지 못했어요'
    }
  }

  async function wipe() {
    if (!confirm('이 기기에 저장된 Subsift 데이터를 모두 삭제할까요? 되돌릴 수 없어요.')) return
    await clearAll()
    clearTheme()
    clearBreakSession()
    clearProgress()
    oncleared()
  }
</script>

<main class="screen">
  <Header title="설정" back={onback} backLabel="돌아가기" />

  <form
    class="section"
    onsubmit={(e) => (e.preventDefault(), void saveThresholds())}
    aria-labelledby="h-thresholds"
  >
    <h2 id="h-thresholds" class="section-title">제안 기준값</h2>
    <ul class="list">
      <li>
        <label>
          <span>오래 안 봄: 마지막 시청 후 n일 초과</span>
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
          <span>뜸함: 지난 365일 n회 이하</span>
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
          <span>자주 봄: 지난 90일 n회 이상</span>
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
          <span>자주 봄: 구독 중 상위 n%</span>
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
      <button class="btn btn-primary" type="submit" disabled={!loaded}>저장</button>
      <button class="btn" type="button" onclick={() => fill(DEFAULT_THRESHOLDS)}>기본값으로</button>
    </div>
  </form>

  <section class="section">
    <h2 class="section-title">정렬</h2>
    <ul class="list">
      <li>
        <label>
          <span>카드 순서</span>
          <select bind:value={sortMode} onchange={changeSort} disabled={!loaded}>
            {#each SORTS as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        </label>
      </li>
      {#if sortMode === 'random'}
        <li>
          <button class="row-action" type="button" onclick={reshuffle}>다시 섞기</button>
        </li>
      {/if}
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">화면</h2>
    <ul class="list">
      <li>
        <label>
          <span>테마</span>
          <select bind:value={theme} onchange={() => setTheme(theme)}>
            {#each THEMES as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        </label>
      </li>
    </ul>
  </section>

  <section class="section">
    <h2 class="section-title">쉬어 가기 알림</h2>
    <ul class="list">
      <li>
        <label>
          <span>카드 정리 중 알림</span>
          <select bind:value={breakEvery} onchange={changeBreak} disabled={!loaded}>
            {#each BREAKS as [v, l] (v)}<option value={v}>{l}</option>{/each}
          </select>
        </label>
      </li>
    </ul>
    <p class="note">정한 장수를 정리했거나 20분이 지나면 알려 줘요.</p>
  </section>

  <section class="section">
    <h2 class="section-title">진동</h2>
    <ul class="list">
      <li>
        <label>
          <span>카드 넘길 때 진동</span>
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
    <p class="note">
      카드를 끌어 결정 위치를 넘을 때와 되돌아올 때, 버튼·키로 정할 때 짧게 울려요. 켤 때도 한 번
      울려요. 안 울리면 폰이 무음·방해 금지 모드인지 확인해 주세요. iPhone은 지원하지 않아요.
    </p>
  </section>

  <section class="section">
    <h2 class="section-title">불러오기</h2>
    <ul class="list">
      <li>
        <label>
          <span>YouTube Music 시청 기록 포함</span>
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
    <p class="note">다음에 파일을 불러올 때 적용돼요.</p>
  </section>

  {#if !serverMode}
    <form
      class="section"
      onsubmit={(e) => (e.preventDefault(), void saveIntegration())}
      aria-labelledby="h-integration"
    >
      <h2 id="h-integration" class="section-title">YouTube 연동 (선택)</h2>
      <ul class="list">
        <li class="stack">
          <label>
            <span>API 키</span>
            <span class="keyrow">
              <input
                type={showKey ? 'text' : 'password'}
                bind:value={apiKey}
                autocomplete="off"
                spellcheck="false"
                autocapitalize="off"
                aria-label="API 키"
                disabled={!loaded}
              />
              <button class="btn btn-secondary" type="button" onclick={() => (showKey = !showKey)}>
                {showKey ? '숨기기' : '보기'}
              </button>
            </span>
          </label>
          {#if keyMsg}
            <p class:ok={keyMsg.ok} class:err={!keyMsg.ok} class="small" role="status">
              {keyMsg.text}
            </p>
          {/if}
          {#if channelInfo.status}
            <p class="err small" role="status">{channelInfo.status}</p>
          {/if}
        </li>
        <li>
          <label>
            <span>OAuth 클라이언트 ID</span>
            <input
              class="wide"
              type="text"
              bind:value={oauthClientId}
              autocomplete="off"
              spellcheck="false"
              placeholder="…apps.googleusercontent.com"
              aria-label="OAuth 클라이언트 ID"
              disabled={!loaded}
            />
          </label>
        </li>
      </ul>
      <p class="note">
        API 키를 넣으면 채널 썸네일과 구독자 수가 보여요. 키는 이 브라우저에만 저장돼요. 만드는
        방법은
        <a
          href="https://github.com/enc2586/subsift#youtube-api-키-만들기-선택"
          target="_blank"
          rel="noopener noreferrer"
        >
          README
        </a>를 보세요. OAuth 클라이언트 ID는 YouTube에서 바로 구독 취소할 때만 써요.
      </p>
      <div class="row">
        <button class="btn btn-primary" type="submit" disabled={!loaded}>적용</button>
        <button
          class="btn"
          type="button"
          onclick={checkKey}
          disabled={!loaded || keyBusy || !apiKey.trim()}
        >
          {keyBusy ? '확인 중…' : '키 확인'}
        </button>
        <button class="btn" type="button" onclick={clearThumbs}>썸네일 캐시 지우기</button>
      </div>
    </form>
  {/if}

  <section class="section">
    <h2 class="section-title">앱 버전</h2>
    <ul class="list">
      <li>
        <span>현재 버전</span>
        <span class="value" data-testid="build">{buildLabel(BUILD)}</span>
      </li>
      <li>
        <button
          class="row-action"
          onclick={update?.kind === 'available' ? runUpdate : checkUpdate}
          disabled={updateBusy !== null}
        >
          {#if updateBusy === 'check'}
            확인 중…
          {:else if updateBusy === 'install'}
            업데이트 중…
          {:else if update?.kind === 'available'}
            새 버전으로 업데이트
          {:else}
            업데이트 확인
          {/if}
        </button>
      </li>
    </ul>
    <p class="note" role="status">
      {#if update?.kind === 'available'}
        새 버전이 있어요 ({buildLabel(update.latest)}). 업데이트하면 앱이 다시 시작돼요. 저장된
        데이터는 그대로예요.
      {:else if update?.kind === 'current'}
        최신 버전이에요.
      {:else if update?.kind === 'unknown'}
        최신 버전을 확인하지 못했어요. 오프라인이거나 서버가 꺼져 있을 수 있어요. 지금 화면이 저장된
        사본일 수도 있어요.
      {/if}
    </p>
  </section>

  <section class="section">
    <h2 class="section-title">개인정보</h2>
    <p class="note">모든 데이터는 이 브라우저(IndexedDB)에만 저장되고 서버로 전송되지 않아요.</p>
    <ul class="list">
      <li>
        <button class="row-action danger" onclick={wipe}>이 기기의 Subsift 데이터 모두 삭제</button>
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
