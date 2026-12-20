<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import Icon from './Icon.svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { copyText, downloadText, shareLink } from '../lib/download'
  import { getSettings, putSettings } from '../lib/db'
  import { PRIVACY_URL } from '../lib/consent'
  import type { DecisionRecord } from '../lib/db'
  import { onMount, tick } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { slide } from 'svelte/transition'
  import type { DeckState } from '../lib/deck.svelte'
  import {
    decisionsToJson,
    exportFileName,
    parseDecisionsJson,
    unsubCsv,
    unsubLinksText,
  } from '../lib/export'
  import { CLASSIC } from '../lib/design'
  import { count } from '../lib/format'
  import { errorText, t } from '../lib/i18n.svelte'
  import { Button } from '$ui/primitives/button'
  import { Card } from '$ui/primitives/card'
  import Header from './Header.svelte'
  import Toast from './Toast.svelte'
  import { appToast } from '../lib/app-toast.svelte'
  import UnsubscribePanel from './UnsubscribePanel.svelte'
  import ManualList from './unsub/ManualList.svelte'
  import { reducedMotion } from './onboarding/motion.svelte'
  import Piles from './result/Piles.svelte'
  // Classic's top of the screen is a different component: two piles and a bar, no scene.
  import { classicParts } from '../lib/classic-parts'

  let {
    deck,
    onback,
    oncontinue,
    onsettings,
    bulkUnsubscribe = true,
    testing = false,
    supportUrl = '',
  }: {
    deck: DeckState
    onback: () => void
    oncontinue: () => void
    onsettings: () => void
    /**
     * Hosted app: bulk unsubscribe needs the operator's OAuth client. Without one the panel is
     * hidden (a regular user cannot create a GCP project) and the manual steps are shown instead.
     */
    bulkUnsubscribe?: boolean
    /** Google sign-in is in "Testing" (CloudConfig oauthTesting). */
    testing?: boolean
    /** Operator's tip page (hosted config, https: only). */
    supportUrl?: string
  } = $props()

  /**
   * Channels opened on YouTube from the manual list (Settings.manualDone). Only "opened": the app
   * cannot see whether the user really unsubscribed; the next bulk run checks that for free.
   */
  const opened = new SvelteSet<string>()
  onMount(() => {
    void getSettings().then((s) => {
      for (const id of s.manualDone) opened.add(id)
    })
  })
  async function markOpened(id: string) {
    if (opened.has(id)) return
    opened.add(id)
    const s = await getSettings()
    await putSettings({ ...s, manualDone: [...opened] })
  }
  /** Flipped to 유지 in the manual list: they stay there so they can be flipped back. */
  const flipped = new SvelteSet<string>()
  function toggle(id: string) {
    const unsub = deck.decisionOf(id)?.decision === 'unsub'
    if (unsub) flipped.add(id)
    // On failure the deck has put the stored decision back; say so.
    deck.setDecision(id, unsub ? 'keep' : 'unsub').catch(() => {
      appToast.show(t('decision.saveFailed'))
    })
  }
  const support = $derived(/^https:\/\//.test(supportUrl) ? supportUrl : '')

  /**
   * Bulk mode: the API goes first (the panel's review). The manual steps and list replace it only
   * when the panel hands over: quota used up, or channels the API could not unsubscribe.
   */
  let manualHelp = $state(false)
  const manualMode = $derived(!bulkUnsubscribe || manualHelp)
  let howToHeading: HTMLElement | undefined = $state()
  /** Sections keep their order: the manual part opens in place under the panel. */
  const open = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
  async function showManual() {
    manualHelp = true
    await tick()
    howToHeading?.scrollIntoView({
      block: 'start',
      behavior: reducedMotion.current ? 'auto' : 'smooth',
    })
    howToHeading?.focus({ preventScroll: true })
  }

  const c = $derived(deck.counts)
  const list = $derived(deck.unsubscribed)
  /**
   * What is left to do by hand (done channels are in the panel's done list), plus channels flipped
   * to 유지 here, in deck order.
   */
  const manualList = $derived(
    deck.channels.filter(
      (c) =>
        !deck.isUnsubscribed(c.channelId) &&
        (deck.decisionOf(c.channelId)?.decision === 'unsub' || flipped.has(c.channelId)),
    ),
  )
  const empty = $derived(list.length === 0)
  /** Watches in the last year, all the channels on the 구독 취소 pile together. */
  const watches = $derived(list.reduce((sum, ch) => sum + ch.stats.watches365d, 0))
  /** The fact line keeps its two numbers apart so they can be set in bold. */
  const NUM = '\uE000'
  const WATCH = '\uE001'
  const factParts = $derived(
    t('result.fact', { n: NUM, watches: WATCH }).split(new RegExp(`(${NUM}|${WATCH})`)),
  )
  const swiped = $derived(c.keep + c.unsub + c.skip)
  const keepers = $derived(
    deck.channels.filter((ch) => deck.decisionOf(ch.channelId)?.decision === 'keep'),
  )
  let stage: ReturnType<typeof Piles> | undefined = $state()
  /** Put in by the sift plan rather than swiped (still undoable here, one by one). */
  const autoCount = $derived(list.filter((c) => deck.decisionOf(c.channelId)?.auto).length)

  let toast = $state('')
  let pending = $state.raw<DecisionRecord[] | null>(null)
  let importError = $state('')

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
    const r = await shareLink('Subsift', text, url)
    if (r === 'copied') toast = t('result.shareCopied')
    else if (r === 'failed') toast = t('result.copyFailed')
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
  // Classic-only (src/classic): set by the classic entry, empty in the arcade design.
  const ClassicPiles = classicParts.Piles
</script>

<main class="screen result">
  {#if CLASSIC}
    <Header title={t('classic.result.title')} back={onback} backLabel={t('common.toSummary')} />
  {:else}
    <div class="bar material">
      <Button variant="ghost" size="sm" class="gap-1 pl-2" onclick={onback}>
        <Icon name="chevron-left" size={20} />{t('common.toSummary')}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="gap-1 text-ink-2"
        onclick={() => void stage?.replay()}
      >
        <Icon name="replay" size={18} />{t('result.replay')}
      </Button>
    </div>
  {/if}

  <div class="result-body">
    <div class="result-scene">
      {#if CLASSIC}
        <ClassicPiles
          keep={c.keep}
          unsub={c.unsub}
          remaining={c.remaining}
          channels={list}
          {oncontinue}
        />
      {:else}
        <header class="head">
          <h1 class="font-display text-44 leading-tight">{t('result.stageTitle')}</h1>
          <p>
            {c.remaining === 0
              ? t('result.stageDone', { n: c.total })
              : t('result.stagePartial', { n: swiped })}
          </p>
        </header>
        <Piles
          bind:this={stage}
          keep={c.keep}
          unsub={c.unsub}
          remaining={c.remaining}
          red={list}
          green={keepers}
          {oncontinue}
        />
        <p class="fact">
          {#if empty}
            {t('result.empty')}
          {:else}
            {#each factParts as part, i (i)}
              {#if part === NUM}<b class="tnum">{count(list.length)}</b>
              {:else if part === WATCH}<b class="tnum">{count(watches)}</b>
              {:else}{part}{/if}
            {/each}
          {/if}
        </p>
      {/if}
    </div>

    <div class="result-work">
      {#if bulkUnsubscribe}
        <UnsubscribePanel
          {deck}
          {testing}
          handedOver={manualHelp}
          onmanual={() => void showManual()}
        />
      {/if}

      {#if manualMode}
        <div class="flex flex-col gap-6" transition:slide={open}>
          {#if manualList.length > 0}
            <section class="section">
              <h2 class="section-title" tabindex="-1" bind:this={howToHeading}>
                {t('result.howTo')}
              </h2>
              <ol class="steps muted">
                <li>{t('result.howTo1')}</li>
                <li>{t('result.howTo2')}</li>
              </ol>
            </section>
          {/if}
          <section class="section">
            {#if manualList.length === 0}
              <h2 class="section-title">{t('result.listTitle', { n: 0 })}</h2>
              <p class="muted px-1">{t('result.empty')}</p>
            {:else}
              <ManualList
                channels={manualList}
                isUnsub={(id) => deck.decisionOf(id)?.decision === 'unsub'}
                {opened}
                onopen={(id) => void markOpened(id)}
                ontoggle={toggle}
                {autoCount}
                bulk={bulkUnsubscribe}
              />
            {/if}
          </section>
        </div>
      {/if}
    </div>

    <section class="section result-tail" aria-label={t('result.tools')}>
      <ul class={CLASSIC ? 'list' : 'list tools'}>
        <li>
          <button class="row-action" type="button" onclick={copy} disabled={empty}>
            <span class="tool-tile"><Icon name="copy" size={16} /></span>
            <span class="tool-label">{t('result.copyText')}</span>
          </button>
        </li>
        <li>
          <button class="row-action" type="button" onclick={() => save('links')} disabled={empty}>
            <span class="tool-tile"><Icon name="download" size={16} /></span>
            <span class="tool-label">{t('result.downloadText')}</span>
          </button>
        </li>
        <li>
          <button class="row-action" type="button" onclick={() => save('csv')} disabled={empty}>
            <span class="tool-tile"><Icon name="download" size={16} /></span>
            <span class="tool-label">{t('result.downloadCsv')}</span>
          </button>
        </li>
        <li>
          <button
            class="row-action"
            type="button"
            onclick={() => save('decisions')}
            disabled={c.keep + c.unsub + c.skip === 0}
          >
            <span class="tool-tile"><Icon name="download" size={16} /></span>
            <span class="tool-label">{t('result.exportJson')}</span>
          </button>
        </li>
        <li>
          <label class="row-action file">
            <span class="tool-tile"><Icon name="upload" size={16} /></span>
            <span class="tool-label">{t('result.importJson')}</span>
            <input type="file" accept=".json,application/json" onchange={pick} />
          </label>
        </li>
        <li>
          <button class="row-action" type="button" onclick={onsettings}>
            <span class="tool-tile"><Icon name="settings" size={16} /></span>
            <span class="tool-label">{t('nav.settings')}</span>
            <Icon name="chevron-right" class="chevron" />
          </button>
        </li>
        {#if c.unsub > 0}
          <li>
            <button class="row-action" type="button" onclick={() => void share()}>
              <span class="tool-tile"><Icon name="share" size={16} /></span>
              <span class="tool-label">{t('result.share')}</span>
            </button>
          </li>
        {/if}
        <li>
          <a class="row-action" href={PRIVACY_URL} target="_blank" rel="noopener">
            <span class="tool-tile"><Icon name="lock" size={16} /></span>
            <span class="tool-label">{t('nav.privacy')}</span>
            <Icon name="external" size={16} class="chevron" />
          </a>
        </li>
        {#if support}
          <li>
            <a class="row-action" href={support} target="_blank" rel="noopener noreferrer">
              <span class="tool-tile"><Icon name="external" size={16} /></span>
              <span class="tool-label">{t('result.support')}</span>
            </a>
          </li>
        {/if}
      </ul>
      {#if importError}<p class="px-1 text-red-ink" role="alert">{importError}</p>{/if}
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
      <AdSlot placement="result" />
    </section>
  </div>
</main>

<Toast message={toast} onclear={() => (toast = '')} />

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    /* Full-bleed: the material spans the viewport while the buttons stay on the content edge. */
    margin: calc(-1 * max(1rem, env(safe-area-inset-top))) calc(50% - 50vw)
      calc(var(--space-3) * -1);
    padding: max(0.25rem, env(safe-area-inset-top)) calc(50vw - 50% + 0.5rem) var(--space-1);
  }
  .head {
    margin-top: var(--space-1);
    text-align: center;
  }
  .head p {
    margin-top: var(--space-2);
    color: var(--ink-2);
    font-size: var(--text-base);
    font-weight: 500;
    line-height: var(--leading-normal);
  }
  .fact {
    color: var(--ink-2);
    font-size: var(--text-base);
    font-weight: 500;
    line-height: var(--leading-normal);
    text-align: center;
    text-wrap: balance;
  }
  .fact b {
    color: var(--ink);
    font-weight: 800;
  }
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
  .head p,
  .fact {
    margin: 0;
  }
  .result-body,
  .result-work,
  .result-scene {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }
  /* The tools are a separate group from the main work: twice the usual gap above them. */
  .result-tail {
    margin-top: var(--space-6);
  }
  /* A plain tile at the start of a tool row: neutral, never coloured. */
  .tool-tile {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-md);
    background: var(--tint);
    color: var(--ink-2);
  }
  .tool-label {
    flex: 1;
    min-width: 0;
  }
  /* The whole row is the press target: the row carries the padding, not the li. */
  .tools > li {
    padding: 0;
  }
  .tools :global(.row-action) {
    box-sizing: border-box;
    margin: 0;
    padding: var(--space-3) var(--space-4);
  }
  /* Hairlines start after the tile. */
  .list > li + li {
    position: relative;
    border-top: 0;
  }
  .list > li + li::before {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    left: 3.75rem;
    height: 2px;
    background: var(--line);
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
  /* The list clips its rows, so the ring is drawn inside. */
  .file:has(input:focus-visible) {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
  }
  /* Tablet landscape: the stage and the tools on the left, the work on the right. */
  @media (min-width: 1100px) {
    .result {
      max-width: 72rem;
    }
    .result-body {
      display: grid;
      grid-template-columns: minmax(0, 22rem) minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      grid-template-areas:
        'scene work'
        'tail work';
      gap: var(--space-12);
      align-items: start;
    }
    .result-scene {
      grid-area: scene;
    }
    .result-work {
      grid-area: work;
    }
    .result-tail {
      grid-area: tail;
      margin-top: 0;
    }
  }

  /* Classic design */
  :global([data-design='classic']) .result-scene {
    display: block;
  }
  :global([data-design='classic']) .tool-tile {
    border-radius: var(--radius-sm);
    color: var(--fg);
  }
  :global([data-design='classic']) .list > li + li::before {
    height: 1px;
  }
</style>
