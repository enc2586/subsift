<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import Icon from './Icon.svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { channelInfo } from '../lib/channel-info.svelte'
  import { copyText, downloadText } from '../lib/download'
  import { getSettings, putSettings } from '../lib/db'
  import type { DecisionRecord } from '../lib/db'
  import { onMount, tick } from 'svelte'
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
  import { Badge } from '$ui/primitives/badge'
  import { Button, buttonVariants } from '$ui/primitives/button'
  import { Card } from '$ui/primitives/card'
  import { cn } from '$lib/utils'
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

  /**
   * Channels the user marked as unsubscribed by hand (Settings.manualDone). The only way without
   * an OAuth client, and the way out when the bulk run's API quota is gone.
   */
  const manual = new SvelteSet<string>()
  onMount(() => {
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

  /**
   * Bulk mode: the API goes first (the panel's review). The manual steps and the list with
   * "취소했어요" replace it only when the panel hands over: quota used up, or channels the API
   * could not unsubscribe.
   */
  let manualHelp = $state(false)
  const manualMode = $derived(!bulkUnsubscribe || manualHelp)
  let howToHeading: HTMLElement | undefined = $state()
  async function showManual() {
    manualHelp = true
    await tick()
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    howToHeading?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    howToHeading?.focus({ preventScroll: true })
  }

  const c = $derived(deck.counts)
  const list = $derived(deck.unsubscribed)
  /** Bulk mode hands over only what the API left; done channels are in the panel's done list. */
  const manualList = $derived(
    bulkUnsubscribe ? list.filter((c) => !deck.isUnsubscribed(c.channelId)) : list,
  )
  const empty = $derived(list.length === 0)
  /** Put in by the sift plan rather than swiped (still undoable here, one by one). */
  const autoCount = $derived(list.filter((c) => deck.decisionOf(c.channelId)?.auto).length)
  /** Unsubscribed through the API or marked by hand. */
  const doneCount = $derived(
    manualList.filter((ch) => manual.has(ch.channelId) || deck.isUnsubscribed(ch.channelId)).length,
  )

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

{#snippet panel()}
  <UnsubscribePanel
    {deck}
    manualDone={manual}
    handedOver={manualHelp}
    onmanual={() => void showManual()}
  />
{/snippet}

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
      <Button block onclick={oncontinue}>
        {t('result.continue')}
      </Button>
    {/if}
  </section>

  {#if bulkUnsubscribe && !manualHelp}
    {@render panel()}
  {/if}

  {#if manualMode && manualList.length > 0}
    <section class="section">
      <h2 class="section-title" tabindex="-1" bind:this={howToHeading}>{t('result.howTo')}</h2>
      <ol class="steps muted">
        <li>{t('result.howTo1')}</li>
        <li>{t('result.howTo2')}</li>
        <li>{t('result.howTo3')}</li>
      </ol>
    </section>
  {/if}

  {#if manualMode}
    <section class="section">
      <h2 class="section-title list-head">
        <span>{t('result.listTitle', { n: count(manualList.length) })}</span>
        {#if manual.size > 0 && doneCount > 0}
          <span class="tnum">
            {t('result.manualProgress', { done: doneCount, total: manualList.length })}
          </span>
        {/if}
      </h2>
      {#if manualList.length === 0}
        <p class="muted pad">{t('result.empty')}</p>
      {:else}
        {#if autoCount > 0}
          <p class="muted small pad">{t('result.autoNote', { n: autoCount })}</p>
        {/if}
        <ul class="list rows">
          {#each manualList as ch (ch.channelId)}
            {@const url = safeUrl(ch.url)}
            {@const thumb = channelInfo.get(ch.channelId)?.thumbnailUrl}
            <li>
              <div
                class="avatar channel-avatar"
                style:--hue={hueOf(ch.channelId)}
                aria-hidden="true"
              >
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
                  <Badge>{t(SUGGESTION_KEY[ch.suggestion])}</Badge>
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
              <div class="flex flex-wrap gap-2">
                {#if deck.isUnsubscribed(ch.channelId)}
                  <span class="done-note small">{t('result.unsubscribedOnYt')}</span>
                  {#if url}
                    <Button
                      variant="secondary"
                      class="px-3 text-md"
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('result.openToResubscribe')}
                    </Button>
                  {/if}
                {:else}
                  {#if url}
                    <Button
                      variant="secondary"
                      class="px-3 text-md"
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('detail.openChannel')}
                    </Button>
                  {/if}
                  <Button
                    variant="secondary"
                    class="gap-2 px-3 text-md aria-pressed:border-keep/45 aria-pressed:text-keep"
                    aria-pressed={manual.has(ch.channelId)}
                    aria-label={t('result.markDoneLabel', { title: ch.title })}
                    onclick={() => void toggleManual(ch.channelId)}
                  >
                    <Icon
                      name={manual.has(ch.channelId) ? 'circle-check' : 'circle-empty'}
                      size={18}
                    />
                    {t('result.markDone')}
                  </Button>
                  {#if !manual.has(ch.channelId)}
                    <Button
                      variant="ghost"
                      class="gap-2 px-3 text-md text-muted-foreground"
                      onclick={() => void deck.setDecision(ch.channelId, null)}
                    >
                      <Icon name="undo" size={16} />
                      {t('result.undoDecision')}
                    </Button>
                  {/if}
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  {#if bulkUnsubscribe && manualHelp}
    {@render panel()}
  {/if}

  <section class="section">
    <h2 class="section-title">{t('result.exportLinks')}</h2>
    <div class="flex flex-wrap gap-2">
      <Button variant="outline" onclick={copy} disabled={empty}>{t('result.copyText')}</Button>
      <Button variant="outline" onclick={() => save('links')} disabled={empty}>
        {t('result.downloadText')}
      </Button>
      <Button variant="outline" onclick={() => save('csv')} disabled={empty}>
        {t('result.downloadCsv')}
      </Button>
    </div>
  </section>

  <section class="section">
    <h2 class="section-title">{t('result.backup')}</h2>
    <div class="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onclick={() => save('decisions')}
        disabled={c.keep + c.unsub + c.skip === 0}
      >
        {t('result.exportJson')}
      </Button>
      <label class={cn(buttonVariants({ variant: 'outline' }), 'file')}>
        {t('result.importJson')}
        <input type="file" accept=".json,application/json" onchange={pick} />
      </label>
    </div>
    {#if importError}<p class="text-unsub" role="alert">{importError}</p>{/if}
    {#if pending}
      <Card class="px-5" role="group" aria-label={t('result.importMode')}>
        <p>{t('result.importPrompt', { n: pending.length })}</p>
        <div class="flex flex-wrap gap-2">
          <Button onclick={() => void applyImport('merge')}>
            {t('result.merge')}
          </Button>
          <Button variant="danger" onclick={() => void applyImport('replace')}>
            {t('result.replace')}
          </Button>
          <Button variant="outline" onclick={() => (pending = null)}>{t('common.cancel')}</Button>
        </div>
      </Card>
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
            <span class="expand">{t('result.share')}</span>
            <Icon name="share" size={18} class="chevron" />
          </button>
        </li>
      {/if}
      {#if support}
        <li>
          <a class="row-action" href={support} target="_blank" rel="noopener noreferrer">
            <span class="expand">{t('result.support')}</span>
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
    list-style: decimal;
    padding: 0 var(--space-1) 0 var(--space-6);
    font-size: var(--text-base);
    line-height: var(--leading-relaxed);
  }
  .section p {
    margin: 0;
  }
  .pad {
    padding: 0 var(--space-1);
  }
  .stats {
    display: flex;
    margin: 0;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .stats div {
    flex: 1;
    padding: var(--space-4) var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
  }
  .stats div + div {
    border-left: 1px solid var(--border);
  }
  dt {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--muted);
    font-size: var(--text-sm);
  }
  dd {
    margin: 0;
    font-size: var(--text-3xl);
    font-weight: 650;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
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
    gap: var(--space-2) var(--space-3);
    padding-block: var(--space-3);
    content-visibility: auto;
    contain-intrinsic-size: auto 5rem;
  }
  .avatar {
    --avatar-size: 2.5rem;
    --avatar-font: var(--text-lg);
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
    gap: var(--space-1) var(--space-2);
    align-items: center;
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
  .list-head {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .expand {
    flex: 1;
  }
  .done-note {
    align-self: center;
    color: var(--muted);
  }
  .list > li:has(.row-action) {
    padding-block: var(--space-3);
  }
</style>
