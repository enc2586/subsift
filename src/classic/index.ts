/**
 * The classic design (the previous shadcn/HIG look), kept as a choice in 설정: its stylesheet and
 * the few components only it draws. The rest are the shared ones in src/ui, which draw the classic
 * look where lib/design.ts says CLASSIC. main.ts imports this or src/arcade.ts, never both.
 */
import './app.css'
import { classicParts } from '../lib/classic-parts'
import DemoDeck from './onboarding/DemoDeck.svelte'
import Piles from './result/Piles.svelte'
import SummaryBento from './SummaryBento.svelte'
import Picks from './unsub/Picks.svelte'
import UnsubArt from './unsub/UnsubArt.svelte'

Object.assign(classicParts, { DemoDeck, Piles, SummaryBento, Picks, UnsubArt })

export { default } from '../App.svelte'
