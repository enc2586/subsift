<script lang="ts">
  import Header from './Header.svelte'
  import Icon from './Icon.svelte'
  import { PRIVACY_URL, TERMS_URL } from '../lib/legal'
  import { CLASSIC } from '../lib/design'
  import { t } from '../lib/i18n.svelte'
  import type { PlainKey } from '../lib/i18n.svelte'

  let { onback }: { onback: () => void } = $props()

  /** Operator contact, set at build time (VITE_CONTACT_URL: mailto: or https:). */
  const contact = (import.meta.env.VITE_CONTACT_URL as string | undefined)?.trim() ?? ''
  const safeContact = /^(mailto:|https:\/\/)/.test(contact) ? contact : ''

  /** The full documents first: this screen is their summary. */
  const LINKS = [
    ['consent.privacy', PRIVACY_URL],
    ['consent.terms', TERMS_URL],
    ['privacy.linkTerms', 'https://www.youtube.com/t/terms'],
    ['privacy.linkPolicy', 'https://policies.google.com/privacy'],
    ['privacy.linkPermissions', 'https://myaccount.google.com/permissions'],
  ] as const

  const SECTIONS: [PlainKey, PlainKey[]][] = [
    ['privacy.localTitle', ['privacy.local']],
    ['privacy.serverTitle', ['privacy.server', 'privacy.serverIp']],
    ['privacy.hostingTitle', ['privacy.hosting']],
    ['privacy.imagesTitle', ['privacy.images']],
    ['privacy.googleTitle', ['privacy.google', 'privacy.googleTester', 'privacy.googleLimitedUse']],
    ['privacy.adsTitle', ['privacy.ads']],
    ['privacy.ytTitle', ['privacy.yt']],
  ]
</script>

<main class="screen">
  <Header title={t('nav.privacy')} back={onback} />

  <p class="intro enter">{t('privacy.intro')}</p>

  {#each SECTIONS as [title, paras], i (title)}
    <section class="section prose enter" style:--i={i}>
      <h2 class={CLASSIC ? undefined : 'font-display text-22 leading-snug'}>{t(title)}</h2>
      {#each paras as p (p)}<p>{t(p)}</p>{/each}
    </section>
  {/each}

  <ul class="list enter" style:--i={SECTIONS.length}>
    {#each LINKS as [label, href] (href)}
      <li>
        <a
          class="row-action"
          {href}
          target="_blank"
          rel={href.startsWith('./') ? 'noopener' : 'noopener noreferrer'}
        >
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
  .intro {
    margin: 0;
    padding: 0 var(--space-1);
    color: var(--ink-3);
    font-size: var(--text-sm);
    line-height: var(--leading-normal);
  }
  .prose h2 {
    margin: 0;
    padding: 0 var(--space-1);
  }
  .prose p {
    max-width: 65ch;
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
