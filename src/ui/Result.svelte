<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { copyText, downloadText } from '../lib/download'
  import type { DecisionRecord } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import {
    decisionsToJson,
    exportFileName,
    normalizeUrl,
    parseDecisionsJson,
    unsubCsv,
    unsubLinksText,
  } from '../lib/export'
  import { count, hueOf, initial, relativeKo } from '../lib/format'
  import { SUGGESTION_LABEL } from './Card.svelte'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'
  import UnsubscribePanel from './UnsubscribePanel.svelte'

  let {
    deck,
    now,
    onback,
    oncontinue,
    onsettings,
  }: {
    deck: DeckState
    now: number
    onback: () => void
    oncontinue: () => void
    onsettings: () => void
  } = $props()

  const c = $derived(deck.counts)
  const list = $derived(deck.unsubscribed)
  const empty = $derived(list.length === 0)

  let toast = $state('')
  let pending = $state.raw<DecisionRecord[] | null>(null)
  let importError = $state('')
  /** Channels whose thumbnail failed to load (letter avatar instead). */
  const failed = new SvelteSet<string>()

  /** Only plain https links from untrusted file data become hrefs. */
  const safeUrl = (u: string) => {
    const n = normalizeUrl(u)
    return /^https:\/\//i.test(n) ? n : null
  }

  async function copy() {
    const ok = await copyText(unsubLinksText(deck.channels, deck.decisions))
    toast = ok
      ? `${count(list.length)}개 링크를 복사했습니다`
      : '복사하지 못했습니다. 텍스트 다운로드를 이용해 주세요.'
  }

  function save(kind: 'links' | 'csv' | 'decisions') {
    try {
      if (kind === 'links') {
        downloadText(
          exportFileName(kind),
          unsubLinksText(deck.channels, deck.decisions),
          'text/plain',
        )
      } else if (kind === 'csv') {
        downloadText(exportFileName(kind), unsubCsv(deck.channels, deck.decisions), 'text/csv')
      } else {
        downloadText(
          exportFileName(kind),
          decisionsToJson(deck.channels, deck.decisions),
          'application/json',
        )
      }
      toast = '파일을 저장했습니다'
    } catch {
      toast = '파일을 저장하지 못했습니다'
    }
  }

  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    importError = ''
    pending = null
    if (!file) return
    try {
      pending = parseDecisionsJson(await file.text())
    } catch (err) {
      importError = err instanceof Error ? err.message : '파일을 읽지 못했습니다'
    }
  }

  async function applyImport(mode: 'merge' | 'replace') {
    const records = pending
    pending = null
    if (!records) return
    try {
      const r = await deck.importDecisions(records, mode)
      toast = `${count(r.applied)}개 적용, ${count(r.ignored)}개 무시`
    } catch {
      importError = '가져오기에 실패했습니다'
    }
  }
</script>

<main class="screen">
  <Header subtitle="정리 결과" />

  <section class="panel">
    <h2>{c.remaining === 0 ? '정리 완료' : '지금까지의 결과'}</h2>
    <dl>
      <div>
        <dt>유지</dt>
        <dd class="keep">{count(c.keep)}</dd>
      </div>
      <div>
        <dt>구독 취소</dt>
        <dd class="unsub">{count(c.unsub)}</dd>
      </div>
      <div>
        <dt>남은 카드</dt>
        <dd class="skip">{count(c.remaining)}</dd>
      </div>
    </dl>
    {#if c.remaining > 0}
      <button class="btn btn-primary" onclick={oncontinue}>남은 카드 계속하기</button>
    {/if}
  </section>

  <section class="panel">
    <h2>구독 취소 목록 ({count(list.length)})</h2>
    {#if empty}
      <p class="muted">아직 구독 취소로 고른 채널이 없습니다.</p>
    {:else}
      <ul class="rows">
        {#each list as ch (ch.channelId)}
          {@const url = safeUrl(ch.url)}
          {@const thumb = channelInfo.get(ch.channelId)?.thumbnailUrl}
          <li>
            <div class="avatar" style:--hue={hueOf(ch.channelId)} aria-hidden="true">
              {#if thumb && !failed.has(ch.channelId)}
                <img
                  src={thumb}
                  alt=""
                  loading="lazy"
                  referrerpolicy="no-referrer"
                  onerror={() => failed.add(ch.channelId)}
                />
              {:else}
                {initial(ch.title)}
              {/if}
            </div>
            <div class="info">
              <p class="title">{ch.title}</p>
              <p class="meta">
                <span class="chip {ch.suggestion}">{SUGGESTION_LABEL[ch.suggestion]}</span>
                <span class="muted">
                  마지막 시청
                  {ch.stats.lastWatchedAt === null
                    ? '없음'
                    : relativeKo(ch.stats.lastWatchedAt, now)}
                </span>
              </p>
            </div>
            <div class="actions">
              {#if deck.isUnsubscribed(ch.channelId)}
                <span class="done-note">YouTube에서 취소됨</span>
                {#if url}
                  <a class="btn" href={url} target="_blank" rel="noopener noreferrer">
                    다시 구독하려면 채널 열기
                  </a>
                {/if}
              {:else}
                {#if url}
                  <a class="btn" href={url} target="_blank" rel="noopener noreferrer">채널 열기</a>
                {/if}
                <button class="btn" onclick={() => void deck.setDecision(ch.channelId, null)}>
                  결정 취소
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="panel">
    <h2>링크 목록 내보내기</h2>
    <p class="muted">채널을 하나씩 열어 구독 취소를 누르면 됩니다.</p>
    <div class="row">
      <button class="btn" onclick={copy} disabled={empty}>텍스트 복사</button>
      <button class="btn" onclick={() => save('links')} disabled={empty}>텍스트 다운로드</button>
      <button class="btn" onclick={() => save('csv')} disabled={empty}>CSV 다운로드</button>
    </div>
  </section>

  <UnsubscribePanel {deck} />

  <section class="panel">
    <h2>결정 백업</h2>
    <p class="muted">유지·취소·나중에 결정을 JSON 파일로 저장하거나 불러옵니다.</p>
    <div class="row">
      <button
        class="btn"
        onclick={() => save('decisions')}
        disabled={c.keep + c.unsub + c.skip === 0}
      >
        JSON 내보내기
      </button>
      <label class="btn file">
        JSON 가져오기
        <input type="file" accept=".json,application/json" onchange={pick} />
      </label>
    </div>
    {#if importError}<p class="err" role="alert">{importError}</p>{/if}
    {#if pending}
      <div class="confirm" role="group" aria-label="가져오기 방식 선택">
        <p>{count(pending.length)}개 결정을 가져옵니다. 기존 결정과 어떻게 할까요?</p>
        <div class="row">
          <button class="btn btn-primary" onclick={() => void applyImport('merge')}>
            합치기 (기존 유지)
          </button>
          <button class="btn btn-danger" onclick={() => void applyImport('replace')}>
            바꾸기 (기존 삭제)
          </button>
          <button class="btn" onclick={() => (pending = null)}>취소</button>
        </div>
      </div>
    {/if}
  </section>

  <div class="row">
    <button class="btn" onclick={onback}>요약으로</button>
    <button class="btn" onclick={onsettings}>설정</button>
  </div>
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
  dl {
    display: flex;
    gap: 0.75rem;
    margin: 0;
  }
  dl div {
    flex: 1;
    background: var(--surface-2);
    border-radius: 12px;
    padding: 0.75rem;
    text-align: center;
  }
  dt {
    color: var(--muted);
    font-size: 0.85rem;
  }
  dd {
    margin: 0;
    font-size: 1.75rem;
    font-weight: 700;
  }
  .keep {
    color: var(--keep);
  }
  .unsub {
    color: var(--unsub);
  }
  .skip {
    color: var(--skip);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }
  .rows li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    padding: 0.75rem 0;
    border-top: 1px solid var(--border);
    content-visibility: auto;
    contain-intrinsic-size: auto 5rem;
  }
  .rows li:first-child {
    border-top: 0;
  }
  .avatar {
    flex: none;
    width: 3rem;
    height: 3rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: hsl(var(--hue) 55% 42%);
    color: #fff;
    font-size: 1.4rem;
    font-weight: 700;
    line-height: 1;
    overflow: hidden;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .info {
    flex: 1 1 10rem;
    min-width: 0;
  }
  .title {
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
    font-size: 0.8125rem;
  }
  .chip {
    padding: 0.1rem 0.6rem;
    border-radius: 999px;
    font-weight: 600;
    border: 1px solid currentColor;
    color: var(--muted);
  }
  .chip.never,
  .chip.stale,
  .chip.inactive {
    color: var(--unsub);
  }
  .chip.rare {
    color: var(--skip);
  }
  .chip.frequent {
    color: var(--keep);
  }
  .actions,
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .btn {
    text-decoration: none;
    color: inherit;
  }
  .btn-primary {
    color: var(--accent-fg);
  }
  .btn-danger {
    color: var(--unsub);
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .file {
    position: relative;
    cursor: pointer;
  }
  .file input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    width: 100%;
  }
  .file:focus-within {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .confirm {
    background: var(--surface-2);
    border-radius: 12px;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .err {
    color: var(--unsub);
  }
  .done-note {
    align-self: center;
    font-size: 0.85rem;
    color: var(--muted);
  }
</style>
