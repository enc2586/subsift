import { ADS_OFF } from './cloud-api'
import type { AdPlacement, AdSlotConfig, AdsConfig } from './cloud-api'

/**
 * Ad configuration from the hosted server (CloudConfig.ads). Off everywhere else (local server,
 * static hosting) and until the operator configures a provider. Ads only ever render inside a
 * sandboxed iframe from `frameOrigin`, a different origin from the app, so ad scripts cannot
 * read the watch history in IndexedDB or the page.
 */
class Ads {
  config = $state.raw<AdsConfig>(ADS_OFF)

  slot(p: AdPlacement): AdSlotConfig | null {
    const c = this.config
    if (!c.enabled || !c.frameOrigin) return null
    return c.slots[p] ?? null
  }

  /** URL of the ad frame page for a placement. */
  frameUrl(p: AdPlacement): string {
    return `${this.config.frameOrigin}/frame?slot=${encodeURIComponent(p)}`
  }
}

export const ads = new Ads()

/** Whether a deck-break ad belongs in the break nudge that opened after `decided` decisions. */
export function breakAdDue(decided: number, every: number): boolean {
  return every > 0 && decided >= every
}
