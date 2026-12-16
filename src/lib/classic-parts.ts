/**
 * Components that only the classic design draws (src/classic). The shared components in src/ui
 * render them under `{#if CLASSIC}` but must not import them, or every arcade visitor would
 * download them: src/classic/index.ts (the classic entry, loaded before mounting) fills this in.
 * Only type imports here, which the build erases.
 */
import type DemoDeck from '../classic/onboarding/DemoDeck.svelte'
import type Piles from '../classic/result/Piles.svelte'
import type SummaryBento from '../classic/SummaryBento.svelte'
import type Picks from '../classic/unsub/Picks.svelte'
import type UnsubArt from '../classic/unsub/UnsubArt.svelte'

export interface ClassicParts {
  DemoDeck: typeof DemoDeck
  Piles: typeof Piles
  SummaryBento: typeof SummaryBento
  Picks: typeof Picks
  UnsubArt: typeof UnsubArt
}

/** Empty in the arcade design; set by src/classic/index.ts before the app mounts. */
export const classicParts = {} as ClassicParts
