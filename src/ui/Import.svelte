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
  let includeMusic = $state(false)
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

  async function toggleMusic() {
    const s = await getSettings()
    await putSettings({ ...s, includeMusic })
  }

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

  function onpick(ev: Event & { currentTarget: HTMLInputElement }) {
    const files = Array.from(ev.currentTarget.files ?? [])
    ev.currentTarget.value = ''
    void run(files)
  }

  function ondrop(ev: DragEvent) {
    ev.preventDefault()
    dragging = false
    void run(Array.from(ev.dataTransfer?.files ?? []))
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
    <div class="panel server" class:err={server.state === 'error'} aria-live="polite">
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
  {/if}

  {#if phase === 'idle' || phase === 'error'}
    {#if phase === 'error'}
      <div class="panel err" role="alert">
        <strong>{t('upload.failed')}</strong>
        <p>{error}</p>
        <button class="btn" onclick={() => run(lastFiles)}>{t('common.retry')}</button>
      </div>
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
      <span class="drop-icon"><Icon name="upload" size={26} /></span>
      <span class="big">
        <span class="touch">{t('upload.pick')}</span>
        <span class="fine">{t('upload.pickFine')}</span>
      </span>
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
        <label class="check">
          <input type="checkbox" bind:checked={includeMusic} onchange={toggleMusic} />
          {t('settings.includeMusic')}
        </label>
      </li>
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
    <div class="panel" aria-live="polite">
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
  {:else if result}
    <div class="panel done" aria-live="polite">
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
    <div class="actions">
      <button class="btn btn-primary btn-block" onclick={onimported}>{t('common.next')}</button>
      <button class="btn btn-ghost btn-block" onclick={reset}>{t('upload.pickAnother')}</button>
    </div>
  {/if}
</main>

<style>
  .drop {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0.375rem;
    min-height: 13rem;
    padding: 1.5rem 1.25rem;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--surface);
    cursor: pointer;
    transition:
      border-color var(--dur-fast) ease-out,
      background-color var(--dur-fast) ease-out,
      transform var(--dur) var(--ease-out);
  }
  /* The whole area is the button: it answers the press at once. */
  .drop:active {
    transform: scale(0.985);
    background: var(--surface-2);
    transition: none;
  }
  .drop-icon {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    margin-bottom: 0.5rem;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--fg);
  }
  .drop.dragging,
  .drop:focus-within {
    border-color: var(--accent);
  }
  .drop.dragging .drop-icon,
  .drop:focus-within .drop-icon {
    color: var(--accent);
  }
  @media (hover: hover) and (pointer: fine) {
    .drop:hover {
      border-color: var(--accent);
    }
    .drop:hover .drop-icon {
      color: var(--accent);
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
  .big {
    font-size: 1.25rem;
    font-weight: 650;
    letter-spacing: -0.02em;
    line-height: 1.3;
    word-break: keep-all;
  }
  /* Touch screens can't drag files in: just "pick". */
  .fine {
    display: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .touch {
      display: none;
    }
    .fine {
      display: inline;
    }
  }
  .hint {
    font-size: 0.9375rem;
    line-height: 1.5;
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
    gap: 0.375rem;
    margin: -0.75rem 0 0;
    padding: 0 0.25rem;
    line-height: 1.45;
  }
  .privacy :global(svg) {
    flex: none;
    margin-top: 0.125rem;
  }

  .opts > li {
    display: block;
    padding: 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 52px;
    padding: 0.625rem 1rem;
    cursor: pointer;
  }
  .check input {
    flex: none;
  }
  .opts .row-action {
    margin: 0;
    box-sizing: border-box;
  }
  .row-hint {
    margin-left: auto;
    font-size: 0.9375rem;
  }
  .row-hint + :global(.chevron) {
    margin-left: 0;
  }
  .where summary {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 52px;
    padding: 0.625rem 1rem;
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
    gap: 0.375rem 0.75rem;
    margin: 0;
    padding: 0 1rem 0.875rem;
    line-height: 1.5;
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
  .err {
    border-color: var(--unsub);
  }
  .err p {
    margin: 0.5rem 0 1rem;
  }
  .bar {
    height: 4px;
    margin: 0.75rem 0;
    border-radius: 2px;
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
    gap: 1rem;
  }
  .detail {
    margin-top: 0.5rem;
    overflow-wrap: anywhere;
  }
  .panel p {
    margin-top: 0.5rem;
  }

  .done-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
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
  .actions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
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
