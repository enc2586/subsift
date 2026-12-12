<script lang="ts">
  import { channelInfo } from '../lib/channel-info.svelte'
  import { clearAll, getSettings, putSettings } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { validateApiKey } from '../lib/youtube'
  import { DEFAULT_THRESHOLDS } from '../lib/stats'
  import type { SortMode, Thresholds } from '../lib/stats'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'

  let {
    deck,
    onback,
    oncleared,
    onkeychange,
  }: {
    deck: DeckState
    onback: () => void
    oncleared: () => void
    /** Called after the API key was saved or removed. */
    onkeychange?: () => void
  } = $props()

  const SORTS: [SortMode, string][] = [
    ['suggestion', '취소 가능성 순'],
    ['name', '이름순'],
    ['most', '시청 많은 순'],
  ]

  let loaded = $state(false)
  let sortMode = $state<SortMode>('suggestion')
  let includeMusic = $state(false)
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
      toast = '기준값을 저장했습니다'
    } catch {
      toast = '저장하지 못했습니다'
    }
  }

  async function changeSort() {
    const s = await getSettings()
    await putSettings({ ...s, sortMode })
    deck.resort(sortMode)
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
    keyMsg = r.ok ? { ok: true, text: '키가 정상적으로 동작합니다' } : { ok: false, text: r.error }
    keyBusy = false
  }

  async function saveIntegration() {
    try {
      const s = await getSettings()
      const key = apiKey.trim()
      await putSettings({ ...s, apiKey: key, oauthClientId: oauthClientId.trim() })
      apiKey = key
      oauthClientId = oauthClientId.trim()
      toast = '연동 설정을 적용했습니다'
      onkeychange?.()
    } catch {
      toast = '저장하지 못했습니다'
    }
  }

  async function clearThumbs() {
    try {
      await channelInfo.clear()
      toast = '썸네일 캐시를 지웠습니다'
      onkeychange?.()
    } catch {
      toast = '지우지 못했습니다'
    }
  }

  async function wipe() {
    if (!confirm('이 기기에 저장된 Subsift 데이터를 모두 삭제할까요? 되돌릴 수 없습니다.')) return
    await clearAll()
    oncleared()
  }
</script>

<main class="screen">
  <Header subtitle="설정" />

  <form class="panel" onsubmit={(e) => (e.preventDefault(), void saveThresholds())}>
    <h2>제안 기준값</h2>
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
    <label>
      <span>뜸함: 최근 365일 n회 이하</span>
      <input
        type="number"
        inputmode="numeric"
        min="1"
        max="50"
        bind:value={rareMax}
        disabled={!loaded}
      />
    </label>
    <label>
      <span>자주 봄: 최근 90일 n회 이상</span>
      <input
        type="number"
        inputmode="numeric"
        min="1"
        max="200"
        bind:value={frequent90d}
        disabled={!loaded}
      />
    </label>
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
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={!loaded}>저장</button>
      <button class="btn" type="button" onclick={() => fill(DEFAULT_THRESHOLDS)}>기본값으로</button>
    </div>
    <p class="muted">기본값으로를 누른 뒤 저장해야 적용됩니다.</p>
  </form>

  <section class="panel">
    <h2>정렬</h2>
    <label>
      <span>카드 순서</span>
      <select bind:value={sortMode} onchange={changeSort} disabled={!loaded}>
        {#each SORTS as [v, l] (v)}<option value={v}>{l}</option>{/each}
      </select>
    </label>
  </section>

  <section class="panel">
    <h2>불러오기</h2>
    <label class="check">
      <input
        type="checkbox"
        bind:checked={includeMusic}
        onchange={changeMusic}
        disabled={!loaded}
      />
      <span>YouTube Music 시청 기록 포함</span>
    </label>
    <p class="muted">다음에 파일을 불러올 때 적용됩니다.</p>
  </section>

  <form class="panel" onsubmit={(e) => (e.preventDefault(), void saveIntegration())}>
    <h2>YouTube 연동 (선택)</h2>
    <p class="muted">
      API 키를 넣으면 채널 썸네일과 구독자 수가 보입니다. 없어도 모든 기능이 동작합니다. 키는 이
      브라우저(IndexedDB)에만 저장되고, 요청에는 채널 ID와 키만 담깁니다. 만드는 방법은
      <a
        href="https://github.com/enc2586/subsift#youtube-api-키-만들기-선택"
        target="_blank"
        rel="noopener noreferrer"
      >
        README
      </a>를 보세요.
    </p>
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
        <button class="btn" type="button" onclick={() => (showKey = !showKey)}>
          {showKey ? '숨기기' : '보기'}
        </button>
      </span>
    </label>
    <div class="row">
      <button
        class="btn"
        type="button"
        onclick={checkKey}
        disabled={!loaded || keyBusy || !apiKey.trim()}
      >
        {keyBusy ? '확인 중…' : '키 확인'}
      </button>
    </div>
    {#if keyMsg}
      <p class:ok={keyMsg.ok} class:err={!keyMsg.ok} role="status">{keyMsg.text}</p>
    {/if}
    {#if channelInfo.status}<p class="err" role="status">{channelInfo.status}</p>{/if}
    <label>
      <span>OAuth 클라이언트 ID</span>
      <input
        type="text"
        bind:value={oauthClientId}
        autocomplete="off"
        spellcheck="false"
        placeholder="…apps.googleusercontent.com"
        aria-label="OAuth 클라이언트 ID"
        disabled={!loaded}
      />
    </label>
    <p class="muted">
      YouTube에서 한 번에 취소하는 기능에만 쓰이며, 형식은 …apps.googleusercontent.com 입니다.
    </p>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={!loaded}>적용</button>
      <button class="btn" type="button" onclick={clearThumbs}>썸네일 캐시 지우기</button>
    </div>
  </form>

  <section class="panel">
    <h2>개인정보</h2>
    <p class="muted">모든 데이터는 이 브라우저(IndexedDB)에만 저장되며 서버로 전송되지 않습니다.</p>
    <button class="btn btn-danger" onclick={wipe}>이 기기의 Subsift 데이터 모두 삭제</button>
  </section>

  <button class="btn" onclick={onback}>돌아가기</button>
</main>

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .panel p {
    margin: 0;
  }
  label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }
  input[type='number'],
  input[type='text'],
  select {
    min-height: 48px;
    padding: 0 0.75rem;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--surface);
    width: 9rem;
  }
  .keyrow {
    display: flex;
    gap: 0.5rem;
  }
  input[type='password'],
  .keyrow input {
    min-height: 48px;
    padding: 0 0.75rem;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--surface);
    width: 12rem;
  }
  .err {
    color: var(--unsub);
  }
  .ok {
    color: var(--keep);
  }
  input[type='text'][placeholder*='googleusercontent'] {
    width: 100%;
    flex: 1 1 14rem;
  }
  input:disabled {
    opacity: 0.6;
  }
  .check {
    justify-content: flex-start;
    min-height: 48px;
  }
  input[type='checkbox'] {
    width: 1.5rem;
    height: 1.5rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .btn:disabled {
    opacity: 0.5;
  }
</style>
