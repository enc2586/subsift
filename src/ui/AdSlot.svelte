<script lang="ts">
  import { ads } from '../lib/ads.svelte'
  import { t } from '../lib/i18n.svelte'
  import type { AdPlacement } from '../lib/cloud-api'

  let { placement }: { placement: AdPlacement } = $props()

  const slot = $derived(ads.slot(placement))
  /** The frame reports a no-fill: collapse the slot instead of leaving an empty box. */
  let empty = $state(false)

  $effect(() => {
    if (!slot) return
    const origin = ads.config.frameOrigin
    const onmessage = (e: MessageEvent) => {
      if (e.origin !== origin) return
      const d: unknown = e.data
      if (typeof d !== 'object' || d === null) return
      const m = d as { type?: unknown; slot?: unknown; filled?: unknown }
      if (m.type === 'subsift-ad' && m.slot === placement) empty = m.filled === false
    }
    window.addEventListener('message', onmessage)
    return () => window.removeEventListener('message', onmessage)
  })
</script>

{#if slot && !empty}
  <aside
    class="ad"
    aria-label={t('ad.label')}
    style:--w="{slot.width}px"
    style:--h="{slot.height}px"
  >
    <span class="label small muted">{t('ad.label')}</span>
    <!-- Cross-origin and sandboxed: no access to this page or its storage. -->
    <iframe
      title={t('ad.label')}
      src={ads.frameUrl(placement)}
      width={slot.width}
      height={slot.height}
      loading="lazy"
      referrerpolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    ></iframe>
  </aside>
{/if}

<style>
  .ad {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    width: min(100%, var(--w));
    margin: var(--space-6) auto 0;
  }
  .label {
    padding: 0 var(--space-1);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: var(--tracking-wide);
  }
  iframe {
    display: block;
    width: 100%;
    max-width: var(--w);
    height: var(--h);
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--tint);
    color-scheme: normal;
  }

  /* Classic design */
  :global([data-design='classic']) .label {
    padding: 0;
    font-size: var(--text-2xs);
    font-weight: inherit;
    letter-spacing: var(--tracking-wider);
  }
  :global([data-design='classic']) iframe {
    border-radius: var(--radius-sm);
  }
</style>
