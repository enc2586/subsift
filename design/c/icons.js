/**
 * One inline icon set for C: 24px grid, 2.5px stroke, round ends (DESIGN.md "아이콘").
 * Paths follow src/ui/Icon.svelte so the board maps onto the app's set.
 */
const circle = (cx, cy, r) =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

const ICONS = {
  check: [24, 'M5 12.5l4.5 4.5L19 7.5'],
  x: [24, 'M6.5 6.5l11 11M17.5 6.5l-11 11'],
  clock: [24, `${circle(12, 12, 8.5)}M12 7.5V12l3 2`],
  undo: [24, 'M9 14l-5-5 5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  info: [24, `${circle(12, 12, 9)}M12 11v5.5M12 7.75v.25`],
  home: [24, 'M4 11l8-7 8 7M6 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.5'],
  settings: [
    24,
    `M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z${circle(12, 12, 3)}`,
  ],
  globe: [
    24,
    `${circle(12, 12, 9)}M3 12h18M12 3c-2.4 2.5-3.6 5.5-3.6 9s1.2 6.5 3.6 9c2.4-2.5 3.6-5.5 3.6-9S14.4 5.5 12 3`,
  ],
  lock: [
    24,
    'M6.5 10.5h11A1.5 1.5 0 0 1 19 12v6.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5V12a1.5 1.5 0 0 1 1.5-1.5M8 10.5V8a4 4 0 0 1 8 0v2.5',
  ],
  'chevron-left': [24, 'M14.5 5.5 8 12l6.5 6.5'],
  'chevron-right': [24, 'm9.5 5.5 6.5 6.5-6.5 6.5'],
  upload: [
    24,
    'M12 15.5V4M7.5 8.5 12 4l4.5 4.5M4.5 14.5v3.5A1.5 1.5 0 0 0 6 19.5h12a1.5 1.5 0 0 0 1.5-1.5v-3.5',
  ],
  copy: [
    24,
    'M10 8h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1M5 16a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1',
  ],
  download: [24, 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2'],
  archive: [24, 'M4 5h16v4H4zM5.5 9v9.5A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4'],
  share: [
    24,
    'M12 3.5v11M8 7.5l4-4 4 4M6 11.5H5.5a1 1 0 0 0-1 1V19a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-6.5a1 1 0 0 0-1-1H18',
  ],
  external: [24, 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  shield: [24, 'M12 3.5 5 6v5.5c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6zM9 12l2.2 2.2L15.5 10'],
  replay: [24, 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4'],
  'arrow-left': [24, 'M19 12H5M11 6l-6 6 6 6'],
  'arrow-right': [24, 'M5 12h14M13 6l6 6-6 6'],
}

const NS = 'http://www.w3.org/2000/svg'

/** Decorative icon; the control next to it carries the name. */
export function icon(name, size = 24) {
  const [grid, d] = ICONS[name]
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('class', 'ic')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', `0 0 ${grid} ${grid}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('d', d)
  svg.append(path)
  return svg
}
