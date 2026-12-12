<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import Icon from './Icon.svelte'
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
    bulkUnsubscribe = true,
  }: {
    deck: DeckState
    now: number
    onback: () => void
    oncontinue: () => void
    onsettings: () => void
    /**
     * Hosted app: bulk unsubscribe needs the operator's OAuth client. Without one the panel is
     * hidden (a regular user cannot create a GCP project) and the manual steps are shown instead.
     */
    bulkUnsubscribe?: boolean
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
      ? `${count(list.length)}개 링크를 복사했어요`
      : "복사하지 못했어요. '텍스트 다운로드'를 이용해 주세요."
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
      toast = '파일을 저장했어요'
    } catch {
      toast = '파일을 저장하지 못했어요'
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
      importError = err instanceof Error ? err.message : '파일을 읽지 못했어요'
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
      importError = '가져오기에 실패했어요'
    }
  }
</script>

<main class="screen">
  <Header title="정리 결과" back={onback} backLabel="요약으로" />

  <section class="section">
    <h2 class="section-title">{c.remaining === 0 ? '정리 완료' : '지금까지의 결과'}</h2>
    <dl class="stats">
      <div>
        <dt><span class="dot keep" aria-hidden="true"></span>유지</dt>
        <dd class="tnum">{count(c.keep)}</dd>
      </div>
      <div>
        <dt><span class="dot unsub" aria-hidden="true"></span>구독 취소</dt>
        <dd class="tnum">{count(c.unsub)}</dd>
      </div>
      <div>
        <dt><span class="dot skip" aria-hidden="true"></span>남은 카드</dt>
        <dd class="tnum">{count(c.remaining)}</dd>
      </div>
    </dl>
    {#if c.remaining > 0}
      <button class="btn btn-primary btn-block" onclick={oncontinue}>남은 카드 계속하기</button>
    {/if}
  </section>

  <section class="section">
    <h2 class="section-title">구독 취소 목록 ({count(list.length)})</h2>
    {#if empty}
      <p class="muted pad">아직 구독 취소로 고른 채널이 없어요.</p>
    {:else}
      <ul class="list rows">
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
              <p class="meta small">
                <span class="badge">{SUGGESTION_LABEL[ch.suggestion]}</span>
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
                <span class="done-note small">YouTube에서 구독 취소됨</span>
                {#if url}
                  <a class="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">
                    다시 구독하려면 채널 열기
                  </a>
                {/if}
              {:else}
                {#if url}
                  <a class="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">
                    채널 열기
                  </a>
                {/if}
                <button
                  class="btn btn-secondary"
                  onclick={() => void deck.setDecision(ch.channelId, null)}
                >
                  결정 취소
                </button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="section">
    <h2 class="section-title">링크 목록 내보내기</h2>
    <div class="row">
      <button class="btn" onclick={copy} disabled={empty}>텍스트 복사</button>
      <button class="btn" onclick={() => save('links')} disabled={empty}>텍스트 다운로드</button>
      <button class="btn" onclick={() => save('csv')} disabled={empty}>CSV 다운로드</button>
    </div>
  </section>

  {#if bulkUnsubscribe}
    <UnsubscribePanel {deck} />
  {:else if !empty}
    <section class="section">
      <h2 class="section-title">YouTube에서 구독 취소하는 법</h2>
      <ol class="steps muted">
        <li>목록에서 "채널 열기"를 누르면 YouTube 앱이나 새 탭에서 채널이 열려요.</li>
        <li>"구독중"을 누르고 "구독 취소"를 고른 다음 이 화면으로 돌아오세요.</li>
      </ol>
    </section>
  {/if}

  <section class="section">
    <h2 class="section-title">결정 백업</h2>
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
      <div class="confirm panel" role="group" aria-label="가져오기 방식 선택">
        <p>{count(pending.length)}개 결정을 가져와요. 기존 결정과 어떻게 할까요?</p>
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

  <ul class="list">
    <li>
      <button class="row-action" onclick={onsettings}>
        설정
        <Icon name="chevron-right" class="chevron" />
      </button>
    </li>
  </ul>
  <AdSlot placement="result" />
</main>

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .steps {
    margin: 0;
    padding: 0 0.25rem 0 1.5rem;
    font-size: 0.9375rem;
    line-height: 1.6;
  }
  .section p,
  .confirm p {
    margin: 0;
  }
  .pad {
    padding: 0 0.25rem;
  }
  .stats {
    display: flex;
    margin: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .stats div {
    flex: 1;
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }
  .stats div + div {
    border-left: 1px solid var(--border);
  }
  dt {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    color: var(--muted);
    font-size: 0.8125rem;
  }
  dd {
    margin: 0;
    font-size: 1.75rem;
    font-weight: 650;
    line-height: 1.15;
    letter-spacing: -0.025em;
  }
  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    flex: none;
  }
  .dot.keep {
    background: var(--keep);
  }
  .dot.unsub {
    background: var(--unsub);
  }
  .dot.skip {
    background: var(--skip);
  }
  .rows > li {
    flex-wrap: wrap;
    gap: 0.5rem 0.75rem;
    padding-block: 0.75rem;
    content-visibility: auto;
    contain-intrinsic-size: auto 5rem;
  }
  .avatar {
    flex: none;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: hsl(var(--hue) 12% 46%);
    color: #fff;
    font-size: 1.125rem;
    font-weight: 600;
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
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: center;
  }
  .actions,
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .actions .btn {
    min-height: 48px;
    padding: 0 0.875rem;
    font-size: 0.875rem;
  }
  a.btn {
    text-decoration: none;
    color: inherit;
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
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .confirm {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .err {
    color: var(--unsub);
  }
  .done-note {
    align-self: center;
    color: var(--muted);
  }
  .list > li:has(.row-action) {
    padding-block: 0.625rem;
  }
</style>
