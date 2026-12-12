// The ad frame: the only thing served on the ad origin. Ad scripts run there, on another origin
// than the app, so they cannot reach the app's IndexedDB or DOM. The frame learns nothing about
// the viewer's data; it only tells the app whether its slot was filled.
import type { AdPlacement, AdSlotConfig, AdsConfig } from '../src/lib/cloud-api.ts'

/** Give up waiting for the network after this long and report what is on screen. */
const FILL_TIMEOUT_MS = 8000

interface Provider {
  script: (client: string) => string
  unit: (client: string, slot: AdSlotConfig) => string
  /** Domains the provider's scripts, frames, images and requests may use. */
  csp: Record<string, string[]>
  /** Watches `ins` and calls report(true|false); `timedOut` returns the verdict at the deadline. */
  watch: string
}

const GOOGLE = [
  'https://*.googlesyndication.com',
  'https://*.doubleclick.net',
  'https://*.google.com',
  'https://*.gstatic.com',
  'https://*.googleadservices.com',
  'https://*.googletagservices.com',
  'https://*.adtrafficquality.google',
]
const KAKAO = [
  'https://*.daumcdn.net',
  'https://*.daum.net',
  'https://*.kakao.com',
  'https://*.kakaocdn.net',
]

const PROVIDERS: Record<'adsense' | 'adfit', Provider> = {
  adsense: {
    script: (client) =>
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + client,
    unit: (client, s) =>
      `<ins class="adsbygoogle" style="display:inline-block;width:${s.width}px;height:${s.height}px"` +
      ` data-ad-client="${client}" data-ad-slot="${s.unit}"></ins>`,
    csp: {
      'script-src': ["'unsafe-inline'", ...GOOGLE],
      'frame-src': GOOGLE,
      'img-src': ['data:', 'https://*.googleusercontent.com', ...GOOGLE],
      'connect-src': GOOGLE,
      'style-src': ["'unsafe-inline'"],
      'font-src': ['https://*.gstatic.com'],
    },
    watch: `
      (window.adsbygoogle = window.adsbygoogle || []).push({})
      function check() {
        var status = ins.getAttribute('data-ad-status')
        if (status) report(status === 'filled')
      }
      function timedOut() { return !!ins.querySelector('iframe') && ins.offsetHeight > 0 }`,
  },
  adfit: {
    script: () => 'https://t1.daumcdn.net/kas/static/ba.min.js',
    unit: (_client, s) =>
      `<ins class="kakao_ad_area" style="display:none" data-ad-unit="${s.unit}"` +
      ` data-ad-width="${s.width}" data-ad-height="${s.height}" data-ad-onfail="subsiftNoFill"></ins>`,
    csp: {
      'script-src': ["'unsafe-inline'", ...KAKAO],
      'frame-src': KAKAO,
      'img-src': ['data:', ...KAKAO],
      'connect-src': KAKAO,
      'style-src': ["'unsafe-inline'", ...KAKAO],
      'font-src': KAKAO,
      'media-src': KAKAO,
    },
    watch: `
      function check() { if (ins.querySelector('iframe')) report(true) }
      function timedOut() { return !!ins.querySelector('iframe') }`,
  },
}

export function adFrameCsp(provider: 'adsense' | 'adfit', appOrigin: string): string {
  return Object.entries({
    'default-src': ["'none'"],
    ...PROVIDERS[provider].csp,
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': [appOrigin],
  })
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join('; ')
}

/** Safe inside an inline <script>. */
const js = (value: string) => JSON.stringify(value).replaceAll('<', '\\u003c')

/**
 * Values come from the validated server config (cloud/config.ts); `placement` must be a
 * configured slot.
 */
export function adFrameHtml(ads: AdsConfig, placement: AdPlacement, appOrigin: string): string {
  const provider = PROVIDERS[ads.provider as 'adsense' | 'adfit']
  const slot = ads.slots[placement]!
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>광고</title>
<style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;text-align:center}</style>
</head>
<body>
${provider.unit(ads.client, slot)}
<script>
  var ins = document.querySelector('ins')
  var last
  function report(filled) {
    if (filled === last) return
    last = filled
    parent.postMessage({ type: 'subsift-ad', slot: ${js(placement)}, filled: filled }, ${js(appOrigin)})
  }
  function subsiftNoFill() { report(false) }
</script>
<script async src="${provider.script(ads.client)}" crossorigin="anonymous" onerror="subsiftNoFill()"></script>
<script>${provider.watch}
  new MutationObserver(check).observe(ins, { attributes: true, childList: true, subtree: true })
  setTimeout(function () { if (last === undefined) report(timedOut()) }, ${FILL_TIMEOUT_MS})
</script>
</body>
</html>
`
}
