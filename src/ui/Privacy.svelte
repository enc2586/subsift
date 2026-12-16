<script lang="ts">
  import Header from './Header.svelte'
  import Icon from './Icon.svelte'
  import { CLASSIC } from '../lib/design'
  import { t } from '../lib/i18n.svelte'
  import type { PlainKey } from '../lib/i18n.svelte'

  let { onback }: { onback: () => void } = $props()

  /** Operator contact, set at build time (VITE_CONTACT_URL: mailto: or https:). */
  const contact = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() ?? ''
  const safeContact = /^(mailto:|https:\/\/)/.test(contact) ? contact : ''

  const LINKS = [
    ['privacy.linkTerms', 'https://www.youtube.com/t/terms'],
    ['privacy.linkPolicy', 'https://policies.google.com/privacy'],
    ['privacy.linkPermissions', 'https://myaccount.google.com/permissions'],
  ] as const

  const SECTIONS: [PlainKey, PlainKey[]][] = [
    ['privacy.localTitle', ['privacy.local']],
    ['privacy.serverTitle', ['privacy.server', 'privacy.serverIp']],
    ['privacy.googleTitle', ['privacy.google', 'privacy.googleLimitedUse']],
    ['privacy.adsTitle', ['privacy.ads']],
    ['privacy.ytTitle', ['privacy.yt']],
  ]
</script>

<main class="screen">
  <Header title={t('nav.privacy')} back={onback} />

  {#each SECTIONS as [title, paras], i (title)}
    <section class="section prose enter" style:--i={i}>
      <h2 class={CLASSIC ? undefined : 'font-display text-22 leading-snug'}>{t(title)}</h2>
      {#each paras as p (p)}<p>{t(p)}</p>{/each}
    </section>
  {/each}

  <ul class="list enter" style:--i={5}>
    {#each LINKS as [label, href] (href)}
      <li>
        <a class="row-action" {href} target="_blank" rel="noopener noreferrer">
          <span>{t(label)}</span>
          <Icon name="external" size={16} class="chevron" />
        </a>
      </li>
    {/each}
    {#if safeContact}
      <li>
        <a class="row-action" href={safeContact} target="_blank" rel="noopener noreferrer">
          <span>{t('privacy.contact')}</span>
          <Icon name="external" size={16} class="chevron" />
        </a>
      </li>
    {/if}
  </ul>
</main>

<style>
  .prose h2 {
    margin: 0;
    padding: 0 var(--space-1);
  }
  .prose p {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--ink-2);
    font-size: var(--text-base);
    line-height: var(--leading-normal);
  }
  .row-action span {
    flex: 1;
  }

  /* Classic design */
  :global([data-design='classic']) .prose h2 {
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    line-height: var(--leading-snug);
  }
  :global([data-design='classic']) .prose p {
    line-height: var(--leading-relaxed);
  }
</style>
