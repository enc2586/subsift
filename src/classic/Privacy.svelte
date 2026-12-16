<script lang="ts">
  import Header from '../ui/Header.svelte'
  import Icon from '../ui/Icon.svelte'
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
    padding: 0 var(--space-1);
    font-size: var(--text-lg);
    font-weight: 650;
    letter-spacing: var(--tracking-snug);
    line-height: var(--leading-snug);
  }
  .prose p {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--muted);
    font-size: var(--text-base);
    line-height: var(--leading-relaxed);
  }
  .row-action span {
    flex: 1;
  }
</style>
