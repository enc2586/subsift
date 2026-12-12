<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import Icon from './Icon.svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { copyText, downloadText } from '../lib/download'
  import { getSettings, putSettings } from '../lib/db'
  import type { DecisionRecord } from '../lib/db'
  import { onMount } from 'svelte'
  import type { DeckState } from '../lib/deck.svelte'
  import {
    decisionsToJson,
    exportFileName,
    normalizeUrl,
    parseDecisionsJson,
    unsubCsv,
    unsubLinksText,
  } from '../lib/export'
  import { count, hueOf, initial } from '../lib/format'
  import { errorText, l, t } from '../lib/i18n.svelte'
  import { SUGGESTION_KEY } from './Card.svelte'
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
    supportUrl = '',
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
    /** Operator's tip page (hosted config, https: only). */
    supportUrl?: string
  } = $props()

  /** Manual mode: channels the user marked as unsubscribed by hand (Settings.manualDone). */
  const manual = new SvelteSet<string>()
  onMount(() => {
    if (bulkUnsubscribe) return
    void getSettings().then((s) => {
      for (const id of s.manualDone) manual.add(id)
    })
  })
  async function toggleManual(id: string) {
    if (manual.has(id)) manual.delete(id)
    else manual.add(id)
    const s = await getSettings()
    await putSettings({ ...s, manualDone: [...manual] })
  }
  const support = $derived(/^https:\/\//.test(supportUrl) ? supportUrl : '')

  const c = $derived(deck.counts)
  const list = $derived(deck.unsubscribed)
  const empty = $derived(list.length === 0)
  const manualCount = $derived(list.filter((ch) => manual.has(ch.channelId)).length)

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
    toast = ok ? t('result.copied', { n: list.length }) : t('result.copyFailed')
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
      toast = t('result.saved')
    } catch {
      toast = t('result.saveFailed')
    }
  }

  /** Counts and the app's address only: nothing about which channels. */
  async function share() {
    const url = `${location.origin}${location.pathname}`
    const text = t('result.shareText', { total: c.total, unsub: c.unsub })
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Subsift', text, url })
        return
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return
      }
    }
    toast = (await copyText(`${text} ${url}`)) ? t('result.shareCopied') : t('result.copyFailed')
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
      importError = err instanceof Error ? errorText(err) : t('result.readFailed')
    }
  }

  async function applyImport(mode: 'merge' | 'replace') {
    const records = pending
    pending = null
    if (!records) return
    try {
      const r = await deck.importDecisions(records, mode)
      toast = t('result.imported', { applied: r.applied, ignored: r.ignored })
    } catch {
      importError = t('result.importFailed')
    }
  }
</script>

<main class="screen">
  <Header title={t('result.title')} back={onback} backLabel={t('common.toSummary')} />

  <section class="section">
    <h2 class="section-title">
      {c.remaining === 0 ? t('result.allDone') : t('result.soFar')}
    </h2>
    <dl class="stats">
      <div>
        <dt><span class="dot keep" aria-hidden="true"></span>{t('verdict.keep')}</dt>
        <dd class="tnum">{count(c.keep)}</dd>
      </div>
      <div>
        <dt><span class="dot unsub" aria-hidden="true"></span>{t('verdict.unsub')}</dt>
        <dd class="tnum">{count(c.unsub)}</dd>
      </div>
      <div>
        <dt><span class="dot skip" aria-hidden="true"></span>{t('result.remaining')}</dt>
        <dd class="tnum">{count(c.remaining)}</dd>
      </div>
    </dl>
    {#if c.remaining > 0}
      <button class="btn btn-primary btn-block" onclick={oncontinue}>
        {t('result.continue')}
      </button>
    {/if}
  </section>

  {#if !bulkUnsubscribe && !empty}
    <section class="section">
      <h2 class="section-title">{t('result.howTo')}</h2>
      <ol class="steps muted">
        <li>{t('result.howTo1')}</li>
        <li>{t('result.howTo2')}</li>
      </ol>
    </section>
  {/if}

  <section class="section">
    <h2 class="section-title list-head">
      <span>{t('result.listTitle', { n: count(list.length) })}</span>
      {#if !bulkUnsubscribe && manualCount > 0}
        <span class="tnum">
          {t('result.manualProgress', { done: manualCount, total: list.length })}
        </span>
      {/if}
    </h2>
    {#if empty}
      <p class="muted pad">{t('result.empty')}</p>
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
                <span class="badge">{t(SUGGESTION_KEY[ch.suggestion])}</span>
                <!-- "본 적 없음" already says it; only a real date adds anything. -->
                {#if ch.stats.lastWatchedAt !== null}
                  <span class="muted">
                    {t('assess.lastWatched', { ago: l().relative(ch.stats.lastWatchedAt, now) })}
                  </span>
                {:else if ch.suggestion !== 'never'}
                  <span class="muted">{t('result.lastNever')}</span>
                {/if}
              </p>
            </div>
            <div class="actions">
              {#if deck.isUnsubscribed(ch.channelId)}
                <span class="done-note small">{t('result.unsubscribedOnYt')}</span>
                {#if url}
                  <a class="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">
                    {t('result.openToResubscribe')}
                  </a>
                {/if}
              {:else}
                {#if url}
                  <a class="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">
                    {t('detail.openChannel')}
                  </a>
                {/if}
                {#if !bulkUnsubscribe}
                  <button
                    class="btn btn-secondary manual"
                    aria-pressed={manual.has(ch.channelId)}
                    onclick={() => void toggleManual(ch.channelId)}
                  >
                    {#if manual.has(ch.channelId)}<Icon name="check" size={16} />{/if}
                    {t('result.markDone')}
                  </button>
                {/if}
                {#if !manual.has(ch.channelId)}
                  <button
                    class="btn btn-ghost undo"
                    onclick={() => void deck.setDecision(ch.channelId, null)}
                  >
                    {t('result.undoDecision')}
                  </button>
                {/if}
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="section">
    <h2 class="section-title">{t('result.exportLinks')}</h2>
    <div class="row">
      <button class="btn" onclick={copy} disabled={empty}>{t('result.copyText')}</button>
      <button class="btn" onclick={() => save('links')} disabled={empty}>
        {t('result.downloadText')}
      </button>
      <button class="btn" onclick={() => save('csv')} disabled={empty}>
        {t('result.downloadCsv')}
      </button>
    </div>
  </section>

  {#if bulkUnsubscribe}
    <UnsubscribePanel {deck} />
  {/if}

  <section class="section">
    <h2 class="section-title">{t('result.backup')}</h2>
    <div class="row">
      <button
        class="btn"
        onclick={() => save('decisions')}
        disabled={c.keep + c.unsub + c.skip === 0}
      >
        {t('result.exportJson')}
      </button>
      <label class="btn file">
        {t('result.importJson')}
        <input type="file" accept=".json,application/json" onchange={pick} />
      </label>
    </div>
    {#if importError}<p class="err" role="alert">{importError}</p>{/if}
    {#if pending}
      <div class="confirm panel" role="group" aria-label={t('result.importMode')}>
        <p>{t('result.importPrompt', { n: pending.length })}</p>
        <div class="row">
          <button class="btn btn-primary" onclick={() => void applyImport('merge')}>
            {t('result.merge')}
          </button>
          <button class="btn btn-danger" onclick={() => void applyImport('replace')}>
            {t('result.replace')}
          </button>
          <button class="btn" onclick={() => (pending = null)}>{t('common.cancel')}</button>
        </div>
      </div>
    {/if}
  </section>

  <ul class="list">
    <li>
      <button class="row-action" onclick={onsettings}>
        {t('nav.settings')}
        <Icon name="chevron-right" class="chevron" />
      </button>
    </li>
  </ul>
  {#if c.unsub > 0 || support}
    <ul class="list">
      {#if c.unsub > 0}
        <li>
          <button class="row-action" type="button" onclick={() => void share()}>
            <span class="grow">{t('result.share')}</span>
            <Icon name="share" size={18} class="chevron" />
          </button>
        </li>
      {/if}
      {#if support}
        <li>
          <a class="row-action" href={support} target="_blank" rel="noopener noreferrer">
            <span class="grow">{t('result.support')}</span>
            <Icon name="external" size={16} class="chevron" />
          </a>
        </li>
      {/if}
    </ul>
  {/if}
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
  .list-head {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .manual[aria-pressed='true'] {
    color: var(--keep);
    border-color: color-mix(in srgb, var(--keep) 45%, transparent);
  }
  .manual {
    gap: 0.375rem;
  }
  .undo {
    color: var(--muted);
  }
  .grow {
    flex: 1;
  }
  .done-note {
    align-self: center;
    color: var(--muted);
  }
  .list > li:has(.row-action) {
    padding-block: 0.625rem;
  }
</style>
