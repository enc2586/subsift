/**
 * The arcade design (A안, docs/DESIGN.md): its display face, stylesheet, press and spring set-up,
 * and root component. main.ts imports this or src/classic/index.ts, never both.
 */
// Jua (OFL-1.1): the display face for titles and numbers, bundled and served from our origin.
import '@fontsource/jua/index.css'
import './app.css'
import { installMotion } from './lib/motion'
import { installPress } from './lib/press'

installMotion()
installPress()

export { default } from './App.svelte'
