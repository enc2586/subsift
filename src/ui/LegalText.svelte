<script lang="ts">
  /**
   * A sentence that names the terms or the privacy policy, with those names as links to the static
   * documents (/terms, /privacy). `text` comes from t() with `slot('terms')` / `slot('privacy')`
   * as the params. They open in a new tab: the documents have no app chrome to come back with.
   */
  import { PRIVACY_URL, TERMS_URL } from '../lib/consent'
  import { slotParts, t } from '../lib/i18n.svelte'

  let { text }: { text: string } = $props()

  const parts = $derived(slotParts(text))
</script>

{#each parts as part, i (i)}{#if 'slot' in part}<a
      href={part.slot === 'terms' ? TERMS_URL : PRIVACY_URL}
      target="_blank"
      rel="noopener"
    >
      {t(part.slot === 'terms' ? 'consent.terms' : 'consent.privacy')}
    </a>{:else}{part.text}{/if}{/each}
