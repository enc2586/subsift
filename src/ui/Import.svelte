<script lang="ts">
  /**
   * Picking the Takeout file: the last step of the onboarding, and "다른 파일 불러오기" from the
   * summary. Parses in the worker, saves, then shows what was read.
   */
  import Icon from './Icon.svelte'
  import { onDestroy, onMount } from 'svelte'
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
  import { Alert, AlertDescription, AlertTitle } from '$ui/primitives/alert'
  import { importHealth } from '../lib/import-health'
  import Cherry from './Cherry.svelte'
  import Roll from './Roll.svelte'
  import { ease, play } from '../lib/motion'
  import { modal, onBackdrop } from '../lib/modal'
  import { CLASSIC } from '../lib/design'

  let {
    hasData = false,
    onimported,
    oncancel,
    onback,
    onguide,
  }: {
    hasData?: boolean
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
  const fillEase = $derived(ease('fill'))
  const count = (n: number) => n.toLocaleString()

  /** 체리 hops up when the result appears. */
  function hopIn(el: HTMLElement) {
    play(el, [{ transform: 'translateY(1.5rem)' }, { transform: 'none' }], 'hop')
  }
  /** Almost nothing was read: warn and offer another file instead of celebrating. */
  const unreadable = $derived(result !== null && importHealth(result) === 'unreadable')
  const onboarding = $derived(!hasData)
  const back = $derived(hasData ? oncancel : onback)
</script>

<main class="screen enter">
  <Header
    title={hasData ? t('summary.importOther') : t('upload.title')}
    {back}
    backLabel={hasData ? t('summary.subtitle') : t('common.back')}
  />

  {#if phase === 'idle' || phase === 'error'}
    {#if phase === 'error'}
      <Card class={CLASSIC ? 'block border-unsub p-5' : 'block border-red p-5'} role="alert">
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
      <span>{t('upload.privacy')}</span>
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
          {#if CLASSIC}
            <!-- Two elements: the first known value starts in place instead of sliding from the
                 waiting bar. -->
            {#if pct == null}
              <div></div>
            {:else}
              <div style:transform="scaleX({Math.min(100, pct) / 100})"></div>
            {/if}
          {:else}
            <div
              style:transform={pct != null ? `translateX(${Math.min(100, pct) - 100}%)` : undefined}
              style:transition={pct != null
                ? `transform ${fillEase.duration}ms ${fillEase.easing}`
                : undefined}
            ></div>
          {/if}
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
    {#if unreadable}
      <div class="flex flex-col gap-3">
        {#if !CLASSIC}
          <div class="mascot self-center"><Cherry size={120} face="surprised" /></div>
        {/if}
        <Alert>
          <Icon name="alert" size={16} />
          <div class="flex flex-col gap-2">
            <AlertTitle>{t('upload.unreadableTitle')}</AlertTitle>
            <AlertDescription class="tnum">
              {t('upload.unreadableBody', { kept: result.counts.kept, total: result.counts.total })}
            </AlertDescription>
            {#if onguide}
              <div class="flex flex-wrap gap-2">
                <Button variant="outline" onclick={onguide}>{t('upload.unreadableGuide')}</Button>
              </div>
            {/if}
          </div>
        </Alert>
        <p class="muted small tnum">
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
    {:else if CLASSIC}
      <Card class="block p-5" aria-live="polite">
        <div class="body">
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
    {:else}
      <div class="done" aria-live="polite">
        <div class="mascot" {@attach hopIn}><Cherry size={120} face="proud" /></div>
        <h2 class="font-display text-30 leading-snug">{t('upload.done')}</h2>
        <dl class="stats">
          <div>
            <dd class="font-display text-3xl leading-none">
              <Roll value={result.eventCount} from={0} format={count} />
            </dd>
            <dt>{t('upload.statWatches')}</dt>
          </div>
          <div>
            <dd class="font-display text-3xl leading-none">
              <Roll value={result.subscriptionCount} from={0} format={count} />
            </dd>
            <dt>{t('upload.statSubs')}</dt>
          </div>
        </dl>
        <p class="sr-only">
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
    {/if}
    <div class="flex flex-col gap-2">
      {#if unreadable}
        <Button block size={CLASSIC ? undefined : 'lg'} onclick={reset}>
          {t('upload.pickAnother')}
        </Button>
        <Button variant="ghost" block onclick={onimported}>{t('upload.continueAnyway')}</Button>
      {:else}
        <Button block size={CLASSIC ? undefined : 'lg'} onclick={onimported}>
          {t('common.next')}
        </Button>
        <Button variant="ghost" block onclick={reset}>{t('upload.pickAnother')}</Button>
      {/if}
    </div>
  {/if}
</main>

{#if pending}
  <dialog
    class="modal-surface modal-dialog"
    aria-labelledby="music-title"
    aria-describedby="music-note"
    {@attach modal()}
    onclose={() => (pending = null)}
    onclick={onBackdrop(() => (pending = null))}
  >
    <div class="modal-inner">
      <h2
        id="music-title"
        class={CLASSIC ? 'text-xl leading-tight' : 'font-display text-22 leading-snug'}
      >
        {t('upload.musicTitle')}
      </h2>
      <p id="music-note" class="mt-2 text-md text-ink-2">{t('upload.musicNote')}</p>
      <div class="modal-actions">
        <Button variant={includeMusic ? 'default' : 'outline'} onclick={() => answer(true)}>
          {t('upload.musicInclude')}
        </Button>
        <Button variant={includeMusic ? 'outline' : 'default'} onclick={() => answer(false)}>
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
    border: 2px dashed var(--blue);
    border-radius: var(--radius-xl);
    background: var(--blue-soft);
    cursor: pointer;
  }
  /* Looks like a lip button so it reads as something to press; the whole area takes the tap. */
  .pick {
    --lip-c: var(--blue-lip);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 3.25rem;
    margin-bottom: var(--space-2);
    padding: 0 var(--space-5);
    border-radius: var(--radius-lg);
    background: var(--blue);
    color: var(--on-color);
    font-size: var(--text-lg);
    font-weight: 800;
    line-height: var(--leading-compact);
    box-shadow: var(--shadow-lip);
    transition:
      transform var(--press-dur) var(--press-ease),
      box-shadow var(--press-dur) var(--press-ease);
  }
  .drop:active .pick {
    transform: translateY(4px);
    box-shadow: 0 0 0 var(--lip-c);
    transition:
      transform var(--press-down) var(--ease-out),
      box-shadow var(--press-down) var(--ease-out);
  }
  .drop.dragging {
    border-style: solid;
  }
  .drop:focus-within {
    outline: 3px solid var(--blue);
    outline-offset: var(--space-1);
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
    color: var(--ink-2);
    font-weight: 700;
  }
  @media (hover: hover) and (pointer: fine) {
    .fine {
      display: inline;
    }
  }
  .hint {
    color: var(--ink-2);
    font-size: var(--text-base);
    line-height: var(--leading-normal);
    word-break: keep-all;
  }
  .hint b {
    color: var(--fg);
    font-weight: 800;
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
    min-height: 3.5rem;
    padding: var(--space-3) var(--space-4);
    font-weight: 700;
    cursor: pointer;
    list-style: none;
  }
  .where summary::-webkit-details-marker {
    display: none;
  }
  .where summary:active {
    background: var(--tint);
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
    font-weight: 700;
  }
  .where dd {
    margin: 0;
    color: var(--ink-2);
    word-break: keep-all;
  }

  .err p {
    margin: var(--space-2) 0 var(--space-4);
  }
  /* A thick bar like the deck's: blue on tint. Known progress slides in on the fill spring. */
  .bar {
    height: var(--space-4);
    margin: var(--space-3) 0;
    border-radius: var(--radius-full);
    background: var(--tint);
    overflow: hidden;
  }
  .bar div {
    width: 100%;
    height: 100%;
    border-radius: var(--radius-full);
    background: var(--blue);
    transform: translateX(-100%);
  }
  .bar.indet div {
    width: 35%;
    transform: none;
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

  .done {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding-top: var(--space-4);
    text-align: center;
  }
  .mascot {
    margin-bottom: var(--space-2);
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
    width: 100%;
    margin: var(--space-2) 0;
  }
  .stats div {
    display: flex;
    flex-direction: column-reverse;
    gap: var(--space-2);
    padding: var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--tint);
  }
  .stats dd {
    margin: 0;
  }
  .stats dt {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 700;
    line-height: var(--leading-compact);
  }

  @media (prefers-reduced-motion: reduce) {
    .bar.indet div {
      animation: none;
      width: 100%;
      opacity: 0.4;
    }
    .where :global(.chevron),
    .pick {
      transition: none;
    }
  }

  /* Classic design: a tinted dashed area with a pill button, a thin bar, a check card when done. */
  :global([data-design='classic']) .drop {
    border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, var(--border-strong));
    background: color-mix(in srgb, var(--accent) 7%, var(--surface));
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur) var(--ease-out);
  }
  /* The whole area is the button: it answers the press at once. */
  :global([data-design='classic']) .drop:active {
    transform: scale(0.985);
    background: color-mix(in srgb, var(--accent) 13%, var(--surface));
    transition: none;
  }
  :global([data-design='classic']) .pick {
    min-height: 3rem;
    border-radius: var(--radius-full);
    background: var(--accent);
    color: var(--accent-fg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    line-height: inherit;
    box-shadow: var(--shadow);
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  :global([data-design='classic']) .drop:active .pick {
    transform: none;
    background: color-mix(in srgb, var(--accent) 85%, var(--bg));
    box-shadow: var(--shadow);
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  :global([data-design='classic']) .drop.dragging,
  :global([data-design='classic']) .drop:focus-within {
    border-color: var(--accent);
    border-style: dashed;
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    outline: none;
  }
  @media (hover: hover) and (pointer: fine) {
    :global([data-design='classic']) .drop:hover {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 10%, var(--surface));
    }
  }
  :global([data-design='classic']) .fine {
    color: inherit;
    font-weight: 550;
  }
  :global([data-design='classic']) .hint b {
    font-weight: 600;
  }
  :global([data-design='classic']) .where summary {
    min-height: 52px;
    font-weight: inherit;
  }
  :global([data-design='classic']) .where dt {
    font-weight: 600;
  }
  :global([data-design='classic']) .bar {
    height: 4px;
    border-radius: var(--radius-2xs);
  }
  :global([data-design='classic']) .bar div {
    border-radius: 0;
    background: var(--primary);
    transform: none;
    transform-origin: left;
    transition: transform var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .done-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  :global([data-design='classic']) .done-icon {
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
    :global([data-design='classic']) .drop,
    :global([data-design='classic']) .bar div {
      transition: none;
    }
    :global([data-design='classic']) .drop:active {
      transform: none;
    }
    :global([data-design='classic']) .done-icon {
      animation-name: fade;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  }
</style>
