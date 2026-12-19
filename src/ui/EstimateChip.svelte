<script lang="ts">
  /**
   * "Subsift 추산": a small chip next to a group of Subsift's own numbers (score, watch time,
   * Shorts split…). Tapping it opens a short note: these are estimates from the user's watch
   * history, not official YouTube figures, and the label is there because YouTube's API policy
   * (Developer Policies III.E.4.h) asks for it. See docs/POLICY.md.
   *
   * The note is a native popover (top layer), so cards that clip or transform do not cut it off;
   * Esc and a tap elsewhere close it. It is placed under the chip, kept inside the viewport, and
   * closed on scroll rather than left floating away from its chip.
   */
  import { t } from '../lib/i18n.svelte'
  import Icon from './Icon.svelte'

  let { class: cls = '' }: { class?: string } = $props()

  const uid = $props.id()
  let chip = $state<HTMLButtonElement>()
  let note = $state<HTMLDivElement>()

  const MARGIN = 8

  function place() {
    if (!chip || !note) return
    const r = chip.getBoundingClientRect()
    const w = note.offsetWidth
    const left = Math.min(Math.max(MARGIN, r.left), window.innerWidth - w - MARGIN)
    const below = r.bottom + MARGIN
    const fits = below + note.offsetHeight <= window.innerHeight - MARGIN
    note.style.left = `${left}px`
    note.style.top = `${fits ? below : Math.max(MARGIN, r.top - note.offsetHeight - MARGIN)}px`
  }

  function close() {
    note?.hidePopover()
  }

  function ontoggle(e: ToggleEvent) {
    if (e.newState === 'open') {
      place()
      window.addEventListener('scroll', close, { capture: true, passive: true, once: true })
      window.addEventListener('resize', close, { once: true })
    } else {
      window.removeEventListener('scroll', close, { capture: true })
      window.removeEventListener('resize', close)
    }
  }

  // This sits inside swipeable cards: a tap opens the note, never the card or its detail sheet.
  const keep = (e: Event) => e.stopPropagation()
</script>

<button
  bind:this={chip}
  class="estimate-chip {cls}"
  type="button"
  popovertarget="estimate-{uid}"
  aria-describedby="estimate-{uid}"
  onclick={keep}
  onpointerdown={keep}
>
  <span>{t('derived.chip')}</span>
  <Icon name="info" size={14} />
</button>
<div
  bind:this={note}
  id="estimate-{uid}"
  class="estimate-note"
  popover="auto"
  role="note"
  {ontoggle}
>
  <p>{t('derived.note')}</p>
  <p class="why">{t('derived.why')}</p>
</div>

<style>
  .estimate-chip {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex: none;
    padding: var(--space-half) var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-full);
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: var(--text-xs);
    line-height: var(--leading-compact);
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .estimate-chip:active {
    color: var(--ink);
  }
  /* The invisible 48px target; the chip itself stays small. */
  .estimate-chip::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: max(100%, 3rem);
    height: 3rem;
    transform: translate(-50%, -50%);
  }
  .estimate-note {
    position: fixed;
    inset: auto;
    margin: 0;
    max-width: min(20rem, calc(100vw - 1rem));
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--ink-2);
    box-shadow: var(--shadow-lg);
    font-size: var(--text-sm);
    line-height: var(--leading-snug);
    text-align: left;
    word-break: keep-all;
    overflow-wrap: break-word;
  }
  .estimate-note p {
    margin: 0;
  }
  .estimate-note .why {
    margin-top: var(--space-1);
    color: var(--ink-3);
    font-size: var(--text-xs);
    font-style: italic;
  }
</style>
