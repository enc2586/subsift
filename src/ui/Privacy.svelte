<script lang="ts">
  import Header from './Header.svelte'
  import Icon from './Icon.svelte'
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

  {#each SECTIONS as [title, paras] (title)}
    <section class="section prose">
      <h2>{t(title)}</h2>
      {#each paras as p (p)}<p>{t(p)}</p>{/each}
    </section>
  {/each}

  <ul class="list">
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
    padding: 0 0.25rem;
    font-size: 1.0625rem;
    font-weight: 650;
    letter-spacing: -0.01em;
    line-height: 1.3;
  }
  .prose p {
    margin: 0;
    padding: 0 0.25rem;
    color: var(--muted);
    font-size: 0.9375rem;
    line-height: 1.6;
  }
  .row-action span {
    flex: 1;
  }
</style>
