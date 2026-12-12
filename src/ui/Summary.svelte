<script lang="ts">
  import AdSlot from './AdSlot.svelte'
  import type { ImportMeta } from '../lib/db'
  import type { DeckState } from '../lib/deck.svelte'
  import type { ServerStatus } from '../lib/analysis'
  import Icon from './Icon.svelte'
  import { ymd } from '../lib/format'
  import type { Suggestion } from '../lib/types'
  import { t, tm } from '../lib/i18n.svelte'
  import { SUGGESTION_KEY } from './Card.svelte'
  import Header from './Header.svelte'
  import { cloudSync } from '../lib/cloud-sync.svelte'

  let {
    deck,
    meta,
    onstart,
    onreimport,
    onresult,
    onsettings,
    oninsights,
    server = null,
    loadingNew = false,
    onloadnew,
    onprivacy,
  }: {
    deck: DeckState
    meta: ImportMeta
    onstart: () => void
    onreimport: () => void
    onresult: () => void
    onsettings: () => void
    oninsights?: () => void
    server?: ServerStatus | null
    loadingNew?: boolean
    onloadnew?: () => void
    onprivacy?: () => void
  } = $props()

  const ORDER: Suggestion[] = ['never', 'stale', 'inactive', 'rare', 'neutral', 'frequent']

  const isServer = $derived(meta.origin === 'server')
  const newAnalysis = $derived(
    server?.analysis != null && server.analysis.id !== meta.analysisId && onloadnew !== undefined,
  )
  const enr = $derived(meta.enrichment)

  const rows = $derived.by(() => {
    const n: Record<Suggestion, number> = {
      never: 0,
      stale: 0,
      inactive: 0,
      rare: 0,
      neutral: 0,
      frequent: 0,
    }
    for (const c of deck.channels) n[c.suggestion]++
    const max = Math.max(1, ...Object.values(n))
    return ORDER.filter((key) => key !== 'inactive' || n.inactive > 0 || isServer).map((key) => ({
      key,
      n: n[key],
      w: (n[key] / max) * 100,
    }))
  })
  const counts = $derived(deck.counts)
  const started = $derived(counts.decided > 0)

  const day = (ms: number | null) => (ms == null ? '' : new Date(ms).toISOString().slice(0, 10))
</script>

<main class="screen">
  <Header title="Subsift" subtitle={t('summary.subtitle')} />

  {#if newAnalysis}
    <div class="banner" role="status">
      <strong>{t('summary.newAnalysis')}</strong>
      <button class="btn btn-secondary" onclick={onloadnew} disabled={loadingNew}>
        {loadingNew ? t('app.loading') : t('summary.load')}
      </button>
    </div>
  {/if}

  <section class="panel">
    <h2>{t('summary.subscriptions', { n: meta.subscriptionCount })}</h2>
    <p class="muted small period tnum">
      {t('summary.events', { n: meta.eventCount })}
      {#if meta.firstAt != null}· {day(meta.firstAt)} ~ {day(meta.now)}{/if}
    </p>
    <ul>
      {#each rows as r (r.key)}
        <li>
          <span class="label">{t(SUGGESTION_KEY[r.key])}</span>
          <span class="track"><span class="fill {r.key}" style:width="{r.w}%"></span></span>
          <span class="num tnum">{r.n}</span>
        </li>
      {/each}
    </ul>
  </section>

  {#if isServer}
    <section class="source small">
      <p class="muted">
        {t('summary.analyzedOnMac', {
          source: meta.analysisSource ?? '',
        })}{#if meta.analysisGeneratedAt != null}, {ymd(meta.analysisGeneratedAt)}{/if}
      </p>
      {#if enr}
        {#if enr.error}
          <p class="warn">{tm(enr.error)}</p>
        {:else if !enr.enabled}
          <p class="muted">{t('summary.noApiKey')}</p>
        {:else if enr.complete}
          <p class="muted">{t('summary.enrichDone')}</p>
        {:else}
          <p class="muted">
            {t('summary.enrichPending', {
              videos: enr.pendingVideos,
              channels: enr.pendingChannels,
            })}
          </p>
        {/if}
      {/if}
    </section>
  {/if}

  {#if !isServer && (cloudSync.running || cloudSync.status)}
    <section class="source small" aria-live="polite">
      {#if cloudSync.running}
        <p class="muted tnum">
          {t('summary.cloudLoading')}{cloudSync.percent != null ? ` · ${cloudSync.percent}%` : ''}
        </p>
      {:else}
        <p class="warn">{tm(cloudSync.status)}</p>
      {/if}
    </section>
  {/if}

  <div class="actions">
    {#if started && !deck.done}
      <p class="muted small progress tnum">
        {t('summary.progress', { done: counts.decided, total: counts.total })}
      </p>
    {/if}
    <button class="btn btn-primary btn-block" onclick={onstart} disabled={counts.total === 0}>
      {started ? t('summary.continue') : t('summary.start')}
    </button>
  </div>

  <ul class="list nav">
    <li>
      <button class="row-action" onclick={onreimport}>
        <Icon name="upload" class="lead" />
        {isServer ? t('summary.importFile') : t('summary.importOther')}
        {@render chev()}
      </button>
    </li>
    {#if oninsights}
      <li>
        <button class="row-action" onclick={oninsights}>
          <Icon name="bars" class="lead" />
          {t('nav.insights')}
          {@render chev()}
        </button>
      </li>
    {/if}
    <li>
      <button class="row-action" onclick={onresult} disabled={!started}>
        <Icon name="list" class="lead" />
        {t('nav.result')}
        {@render chev()}
      </button>
    </li>
    <li>
      <button class="row-action" onclick={onsettings}>
        <Icon name="sliders" class="lead" />
        {t('nav.settings')}
        {@render chev()}
      </button>
    </li>
    {#if onprivacy}
      <li>
        <button class="row-action" onclick={onprivacy}>
          <Icon name="lock" class="lead" />
          {t('nav.privacy')}
          {@render chev()}
        </button>
      </li>
    {/if}
  </ul>
  <AdSlot placement="summary" />
</main>

{#snippet chev()}
  <Icon name="chevron-right" size={16} class="chevron" />
{/snippet}

<style>
  .period {
    margin: 0.25rem 0 1rem;
  }
  .panel ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .panel li {
    display: grid;
    grid-template-columns: 6.5rem 1fr 2.5rem;
    align-items: center;
    gap: 0.75rem;
    min-height: 32px;
    font-size: 0.9375rem;
  }
  .label {
    color: var(--muted);
  }
  .track {
    height: 6px;
    border-radius: 3px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--border-strong);
  }
  /* Only the groups that lead to a decision carry a muted decision colour. */
  .fill.never,
  .fill.inactive,
  .fill.stale {
    background: color-mix(in srgb, var(--unsub) 70%, var(--surface));
  }
  .fill.frequent {
    background: color-mix(in srgb, var(--keep) 70%, var(--surface));
  }
  .num {
    text-align: right;
    font-weight: 600;
  }
  .banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.5rem 0.5rem 0.5rem 1rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .source {
    padding: 0 0.25rem;
  }
  .source p {
    margin: 0;
  }
  .source p + p {
    margin-top: 0.25rem;
  }
  .warn {
    color: var(--unsub);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .progress {
    margin: 0;
    padding: 0 0.25rem;
  }
  .row-action :global(.lead) {
    color: var(--muted);
    flex: none;
  }
</style>
