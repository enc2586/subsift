<script lang="ts">
  import { clearAll, getSettings, putSettings } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import { DEFAULT_THRESHOLDS } from '../lib/stats'
  import type { SortMode, Thresholds } from '../lib/stats'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'

  let { deck, onback, oncleared }: { deck: DeckState; onback: () => void; oncleared: () => void } =
    $props()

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

  <section class="panel">
    <h2>YouTube 연동</h2>
    <label>
      <span>API 키</span>
      <input type="text" disabled placeholder="준비 중" />
    </label>
    <label>
      <span>OAuth 클라이언트 ID</span>
      <input type="text" disabled placeholder="준비 중" />
    </label>
  </section>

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
