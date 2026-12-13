<script lang="ts">
  /**
   * Picking the Takeout file: the last step of the onboarding, and "다른 파일 불러오기" from the
   * summary. Parses in the worker, saves, then shows what was read. In server mode it also shows
   * the server's own analysis status.
   */
  import Icon from './Icon.svelte'
  import { onDestroy, onMount } from 'svelte'
  import type { ServerStatus } from '../lib/analysis'
  import { getSettings, putSettings, saveImport } from '../lib/db'
  import type { ImportMeta } from '../lib/db'
  import { clearProgress } from '../lib/onboarding'
  import { parseInWorker } from '../lib/parse-client'
  import { STATS_VERSION } from '../lib/stats'
  import type { Progress } from '../lib/parse-files'
  import type { DoneMessage } from '../workers/messages'
  import Header from './Header.svelte'
  import { errorText, t, tm } from '../lib/i18n.svelte'
  import type { PlainKey } from '../lib/i18n.svelte'
  import { Button } from '$ui/primitives/button'
  import { Card } from '$ui/primitives/card'
  import { cn } from '$lib/utils'

  let {
    hasData = false,
    server = null,
    onimported,
    oncancel,
    onback,
    onguide,
  }: {
    hasData?: boolean
    server?: ServerStatus | null
    onimported: () => void
    /** Back to the summary (when there is data). */
    oncancel?: () => void
    /** Back to the onboarding (no data yet). */
    onback?: () => void
    /** "No file yet": the Takeout guide. */
    onguide?: () => void
  } = $props()

  const ACCEPT =
    '.zip,.tgz,.tar,.gz,.json,.csv,.html,application/zip,application/gzip,application/x-gzip,application/x-tar,application/json,text/csv,text/html'

  const STAGES: Record<Progress['stage'], PlainKey> = {
    read: 'upload.stageRead',
    history: 'upload.stageHistory',
    subscriptions: 'upload.stageSubs',
    done: 'upload.stageDone',
  }

  type Phase = 'idle' | 'working' | 'done' | 'error'
  let phase = $state<Phase>('idle')
  /** Last answer to the YouTube Music question; a retry reuses it. */
  let includeMusic = $state(false)
  /** Files picked and waiting for that answer. */
  let pending = $state.raw<File[] | null>(null)
  let dragging = $state(false)
  let progress = $state<Progress | null>(null)
  let elapsed = $state(0)
  let error = $state('')
  let result = $state<DoneMessage['parsed'] | null>(null)
  let lastFiles: File[] = []
  let timer: ReturnType<typeof setInterval> | undefined

  onMount(async () => {
    // Without stored data there is nothing to read; opening the DB would re-create it right
    // after "delete all data".
    if (hasData) includeMusic = (await getSettings()).includeMusic
  })
  onDestroy(() => clearInterval(timer))

  const mb = (n: number) => (n / 1e6).toFixed(n >= 1e8 ? 0 : 1)

  async function run(files: File[]) {
    if (files.length === 0 || phase === 'working') return
    lastFiles = files
    phase = 'working'
    error = ''
    progress = null
    elapsed = 0
    const t0 = performance.now()
    clearInterval(timer)
    timer = setInterval(() => (elapsed = Math.floor((performance.now() - t0) / 1000)), 500)
    try {
      const done = await parseInWorker(files, { includeMusic }, (p) => (progress = p))
      progress = { stage: 'done', detail: t('upload.saving') }
      const { parsed, stats } = done
      const meta: ImportMeta = {
        importedAt: Date.now(),
        statsVersion: STATS_VERSION,
        counts: parsed.counts,
        historyFormat: parsed.historyFormat,
        sources: parsed.sources,
        now: stats.now,
        firstAt: stats.firstAt,
        totalWatches365d: stats.totalWatches365d,
        subscriptionCount: parsed.subscriptionCount,
        eventCount: parsed.eventCount,
      }
      await saveImport(stats.channels, done.events, meta)
      await putSettings({ ...(await getSettings()), includeMusic })
      // The guide's job is done; next time the app opens on the summary.
      clearProgress()
      result = parsed
      phase = 'done'
    } catch (e) {
      error = errorText(e)
      phase = 'error'
    } finally {
      clearInterval(timer)
    }
  }

  function ask(files: File[]) {
    if (files.length > 0 && phase !== 'working') pending = files
  }

  function answer(include: boolean) {
    const files = pending
    pending = null
    includeMusic = include
    if (files) void run(files)
  }

  function modal(node: HTMLDialogElement) {
    if (!node.open) node.showModal()
    return () => {
      if (node.open) node.close()
    }
  }

  function onpick(ev: Event & { currentTarget: HTMLInputElement }) {
    const files = Array.from(ev.currentTarget.files ?? [])
    ev.currentTarget.value = ''
    ask(files)
  }

  function ondrop(ev: DragEvent) {
    ev.preventDefault()
    dragging = false
    ask(Array.from(ev.dataTransfer?.files ?? []))
  }

  function reset() {
    phase = 'idle'
    error = ''
    result = null
  }

  const pct = $derived(progress?.percent)
  const onboarding = $derived(!hasData && !server)
  const back = $derived(hasData ? oncancel : onback)
</script>

<main class="screen">
  {#if server && !hasData}
    <Header title="Subsift" subtitle={t('app.tagline')} />
  {:else}
    <Header
      title={hasData ? t('summary.importOther') : t('upload.title')}
      {back}
      backLabel={hasData ? t('summary.subtitle') : t('common.back')}
    />
  {/if}

  {#if server && (server.state === 'analyzing' || server.state === 'enriching' || server.state === 'error' || !server.analysis)}
    <Card class={cn('block p-5', server.state === 'error' && 'border-unsub')} aria-live="polite">
      <div class="body server" class:err={server.state === 'error'}>
        {#if server.state === 'analyzing' || server.state === 'enriching'}
          <strong>{server.message ?? t('upload.analyzing')}</strong>
          <div class="bar" class:indet={server.percent == null}>
            <div
              style:width={server.percent != null ? `${Math.min(100, server.percent)}%` : undefined}
            ></div>
          </div>
          {#if server.percent != null}<p class="muted small tnum">
              {Math.round(server.percent)}%
            </p>{/if}
        {:else if server.state === 'error'}
          <strong>{t('upload.analyzeFailed')}</strong>
          <p>{server.message ?? ''}</p>
        {:else if !server.inboxHasTakeout}
          <p>
            {t('upload.inbox1')}<code>{server.inbox}</code>{t('upload.inbox2')}
          </p>
        {:else}
          <strong>{t('upload.waiting')}</strong>
        {/if}
      </div>
    </Card>
  {/if}

  {#if phase === 'idle' || phase === 'error'}
    {#if phase === 'error'}
      <Card class="block border-unsub p-5" role="alert">
        <div class="body err">
          <strong>{t('upload.failed')}</strong>
          <p>{error}</p>
          <Button variant="outline" onclick={() => run(lastFiles)}>{t('common.retry')}</Button>
        </div>
      </Card>
    {/if}

    <label
      class="drop"
      class:dragging
      ondragover={(e) => {
        e.preventDefault()
        dragging = true
      }}
      ondragleave={() => (dragging = false)}
      {ondrop}
    >
      <input type="file" multiple accept={ACCEPT} onchange={onpick} />
      <span class="pick">
        <Icon name="upload" size={20} />
        {t('upload.pick')}
      </span>
      <span class="fine">{t('upload.pickFine')}</span>
      <span class="muted hint">
        {t('upload.hint1')}<b>takeout-</b>{t('upload.hint2')}
      </span>
      <span class="muted small types">{t('upload.types')}</span>
    </label>

    <p class="privacy muted small">
      <Icon name="lock" size={14} />
      <span>
        {server ? t('upload.privacyServer') : t('upload.privacy')}
      </span>
    </p>

    <ul class="list opts">
      <li>
        <details class="where">
          <summary>
            {t('upload.where')}
            <Icon name="chevron-down" size={16} class="chevron" />
          </summary>
          <dl class="small">
            <dt>Android</dt>
            <dd>{t('upload.whereAndroid')}</dd>
            <dt>iPhone</dt>
            <dd>{t('upload.whereIphone')}</dd>
          </dl>
        </details>
      </li>
      {#if onboarding && onguide}
        <li>
          <button class="row-action" type="button" onclick={onguide}>
            {t('upload.noFile')}
            <span class="muted row-hint">{t('upload.howToGet')}</span>
            <Icon name="chevron-right" size={16} class="chevron" />
          </button>
        </li>
      {/if}
    </ul>
  {:else if phase === 'working'}
    <Card class="block p-5" aria-live="polite">
      <div class="body">
        <strong>{t(STAGES[progress?.stage ?? 'read'])}…</strong>
        <div class="bar" class:indet={pct == null}>
          <div style:width={pct != null ? `${Math.min(100, pct)}%` : undefined}></div>
        </div>
        <div class="row muted small tnum">
          <span>
            {#if pct != null}{pct.toFixed(0)}%{/if}
            {#if progress?.bytesRead != null && progress.totalBytes != null}
              · {mb(progress.bytesRead)} / {mb(progress.totalBytes)} MB
            {/if}
          </span>
          <span>{t('upload.elapsed', { n: elapsed })}</span>
        </div>
        {#if progress?.detail}<p class="muted small detail">{progress.detail}</p>{/if}
        <p class="muted small">{t('upload.slow')}</p>
      </div>
    </Card>
  {:else if result}
    <Card class="block p-5" aria-live="polite">
      <div class="body done">
        <div class="done-head">
          <span class="done-icon"><Icon name="check" size={20} /></span>
          <h2>{t('upload.done')}</h2>
        </div>
        <p class="tnum">
          {t('upload.doneCounts', { events: result.eventCount, subs: result.subscriptionCount })}
        </p>
        <p class="muted small tnum">
          {t('upload.excluded', {
            music: result.counts.music,
            ads: result.counts.ads,
            nonWatch: result.counts.nonWatch,
            unknown: result.counts.unknownChannel,
          })}
        </p>
        {#each result.notes as note, i (i)}
          <p class="muted small">{tm(note)}</p>
        {/each}
      </div>
    </Card>
    <div class="flex flex-col gap-2">
      <Button block onclick={onimported}>{t('common.next')}</Button>
      <Button variant="ghost" block onclick={reset}>{t('upload.pickAnother')}</Button>
    </div>
  {/if}
</main>

{#if pending}
  <dialog
    class="modal-surface modal-dialog"
    aria-labelledby="music-title"
    aria-describedby="music-note"
    {@attach modal}
    onclose={() => (pending = null)}
    onclick={(e) => {
      if (e.target === e.currentTarget) pending = null
    }}
  >
    <div class="modal-inner">
      <h2 id="music-title" class="text-xl leading-tight">{t('upload.musicTitle')}</h2>
      <p id="music-note" class="mt-2 text-md text-muted-foreground">{t('upload.musicNote')}</p>
      <div class="modal-actions">
        <Button
          variant={includeMusic ? 'default' : 'outline'}
          data-testid="music-include"
          onclick={() => answer(true)}
        >
          {t('upload.musicInclude')}
        </Button>
        <Button
          variant={includeMusic ? 'outline' : 'default'}
          data-testid="music-exclude"
          onclick={() => answer(false)}
        >
          {t('upload.musicExclude')}
        </Button>
      </div>
    </div>
  </dialog>
{/if}

<style>
  .drop {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: var(--space-2);
    min-height: 13rem;
    padding: var(--space-6) var(--space-5);
    border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, var(--border-strong));
    border-radius: var(--radius-xl);
    background: color-mix(in srgb, var(--accent) 7%, var(--surface));
    cursor: pointer;
    transition:
      border-color var(--dur-fast) ease-out,
      background-color var(--dur-fast) ease-out,
      transform var(--dur) var(--ease-out);
  }
  /* The whole area is the button: it answers the press at once. */
  .drop:active {
    transform: scale(0.985);
    background: color-mix(in srgb, var(--accent) 13%, var(--surface));
    transition: none;
  }
  /* Looks like a button so it reads as something to press; the whole area still takes the tap. */
  .pick {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 3rem;
    margin-bottom: var(--space-2);
    padding: 0 var(--space-5);
    border-radius: var(--radius-full);
    background: var(--accent);
    color: var(--accent-fg);
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    box-shadow: var(--shadow);
    transition: background-color var(--dur-fast) ease-out;
  }
  .drop:active .pick {
    background: color-mix(in srgb, var(--accent) 85%, var(--bg));
  }
  .drop.dragging,
  .drop:focus-within {
    border-color: var(--accent);
  }
  .drop.dragging,
  .drop:focus-within {
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  }
  @media (hover: hover) and (pointer: fine) {
    .drop:hover {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 10%, var(--surface));
    }
  }
  .drop input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
    width: 100%;
    height: 100%;
  }
  /* Touch screens can't drag files in: only mention dropping where a mouse can. */
  .fine {
    display: none;
    font-weight: 550;
  }
  @media (hover: hover) and (pointer: fine) {
    .fine {
      display: inline;
    }
  }
  .hint {
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    word-break: keep-all;
  }
  .hint b {
    color: var(--fg);
    font-weight: 600;
  }
  .types {
    word-break: keep-all;
  }

  .privacy {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    margin: calc(var(--space-3) * -1) 0 0;
    padding: 0 var(--space-1);
    line-height: var(--leading-normal);
  }
  .privacy :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }

  .opts > li {
    display: block;
    padding: 0;
  }
  .opts .row-action {
    margin: 0;
    box-sizing: border-box;
  }
  .row-hint {
    margin-left: auto;
    font-size: var(--text-base);
  }
  .row-hint + :global(.chevron) {
    margin-left: 0;
  }
  .where summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 52px;
    padding: var(--space-3) var(--space-4);
    cursor: pointer;
    list-style: none;
  }
  .where summary::-webkit-details-marker {
    display: none;
  }
  .where summary:active {
    background: var(--surface-2);
  }
  .where :global(.chevron) {
    transition: transform var(--dur) var(--ease-out);
  }
  .where[open] :global(.chevron) {
    transform: rotate(180deg);
  }
  .where dl {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-2) var(--space-3);
    margin: 0;
    padding: 0 var(--space-4) var(--space-4);
    line-height: var(--leading-normal);
  }
  .where dt {
    font-weight: 600;
  }
  .where dd {
    margin: 0;
    color: var(--muted);
    word-break: keep-all;
  }

  .server p {
    margin: 0;
  }
  .server code {
    overflow-wrap: anywhere;
  }
  .err p {
    margin: var(--space-2) 0 var(--space-4);
  }
  .bar {
    height: 4px;
    margin: var(--space-3) 0;
    border-radius: var(--radius-2xs);
    background: var(--surface-2);
    overflow: hidden;
  }
  .bar div {
    height: 100%;
    background: var(--primary);
    transition: width 0.3s;
  }
  .bar.indet div {
    width: 35%;
    animation: slide 1.1s ease-in-out infinite alternate;
  }
  @keyframes slide {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(185%);
    }
  }
  .row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .detail {
    margin-top: var(--space-2);
    overflow-wrap: anywhere;
  }
  .body p {
    margin-top: var(--space-2);
  }

  .done-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .done-icon {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    background: var(--primary);
    color: var(--primary-fg);
    animation: pop var(--dur) var(--ease-out);
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bar.indet div {
      animation: none;
      width: 100%;
      opacity: 0.4;
    }
    .where :global(.chevron),
    .drop {
      transition: none;
    }
    .drop:active {
      transform: none;
    }
    .done-icon {
      animation-name: fade;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  }
</style>
