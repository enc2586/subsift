/**
 * The static documents /terms and /privacy (terms.html, privacy.html at the repo root), and the
 * rule that a public build names its operator contact.
 *
 * They are Vite pages, not public/ files, so the CSP <meta> plugin covers them like index.html and
 * the contact comes from the same build value as the app's privacy screen (VITE_CONTACT_URL).
 * Neither has a script: they open without JavaScript for OAuth and YouTube API review.
 */
import type { Plugin } from 'vite'

/** Page name → file, added to the build inputs. */
export const LEGAL_PAGES = { terms: 'terms.html', privacy: 'privacy.html' } as const

/** Where the operator contact goes in the documents. */
export const CONTACT_MARK = '<!--subsift:contact-->'

/** Shown in place of the contact when the build has none (local and personal builds only). */
export const CONTACT_PLACEHOLDER = '<span class="todo">[문의처: VITE_CONTACT_URL]</span>'

/** A usable contact: a mailto: address or an https: page. */
export function validContact(raw: string | undefined): string {
  const v = raw?.trim() ?? ''
  return /^mailto:[^\s@"<>]+@[^\s@"<>]+$/.test(v) || /^https:\/\/[^\s"<>]+$/.test(v) ? v : ''
}

/**
 * What stops a public build (one with SUBSIFT_PUBLIC_ORIGIN): the privacy policy and the app must
 * say how to reach the operator (YouTube Developer Policies III.A.2.i).
 */
export function publicBuildErrors(env: { publicOrigin?: string; contact?: string }): string[] {
  if (!env.publicOrigin?.trim()) return []
  if (validContact(env.contact)) return []
  return [
    env.contact?.trim()
      ? 'VITE_CONTACT_URL must be a mailto: address or an https: URL for a public build'
      : 'VITE_CONTACT_URL is required for a public build (SUBSIFT_PUBLIC_ORIGIN is set): the privacy policy names it',
  ]
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The contact as a link (its address as the text), or the placeholder. */
export function contactHtml(raw: string | undefined): string {
  const v = validContact(raw)
  if (!v) return CONTACT_PLACEHOLDER
  const text = v.startsWith('mailto:') ? v.slice('mailto:'.length) : v
  return `<a href="${esc(v)}">${esc(text)}</a>`
}

/** Fills the contact into a document. */
export function fillLegal(html: string, contact: string | undefined): string {
  return html.replaceAll(CONTACT_MARK, contactHtml(contact))
}

export function legalPages(): Plugin {
  let contact: string | undefined
  let building = false
  return {
    name: 'subsift:legal',
    config: () => ({ build: { rollupOptions: { input: { ...LEGAL_PAGES } } } }),
    configResolved(config) {
      // config.env has the VITE_* values from the shell and from .env files, like import.meta.env.
      contact = config.env.VITE_CONTACT_URL as string | undefined
      building = config.command === 'build'
    },
    buildStart() {
      if (!building) return
      const errors = publicBuildErrors({
        publicOrigin: process.env.SUBSIFT_PUBLIC_ORIGIN,
        contact,
      })
      if (errors.length) this.error(errors.join('\n'))
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        return ctx.filename.endsWith('/terms.html') || ctx.filename.endsWith('/privacy.html')
          ? fillLegal(html, contact)
          : html
      },
    },
  }
}
