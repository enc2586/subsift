<script module lang="ts">
  /** Outline icons, each drawn on the grid it was designed for: [viewBox size, path]. */
  const circle = (cx: number, cy: number, r: number) =>
    `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

  const ICONS = {
    check: [24, 'M5 12.5l4.5 4.5L19 7.5'],
    /* A channel opened from the manual unsubscribe list */
    'circle-check': [24, `${circle(12, 12, 9)}M8 12.25l2.75 2.75L16 9.5`],
    x: [24, 'M6.5 6.5l11 11M17.5 6.5l-11 11'],
    clock: [24, `${circle(12, 12, 8.5)}M12 7.5V12l3 2`],
    undo: [24, 'M9 14l-5-5 5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
    alert: [24, `${circle(12, 12, 9)}M12 7.5v5M12 16.25v.25`],
    info: [24, `${circle(12, 12, 9)}M12 11v5.5M12 7.75v.25`],
    /* A card being swiped: the deck */
    cards: [
      24,
      'M8 5.5h9a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 18V7A1.5 1.5 0 0 1 8 5.5M4 8v10',
    ],
    tap: [24, `${circle(12, 12, 3.5)}${circle(12, 12, 8.5)}`],
    'arrow-left': [24, 'M19 12H5M11 6l-6 6 6 6'],
    'arrow-right': [24, 'M5 12h14M13 6l6 6-6 6'],
    'arrow-up': [24, 'M12 19V5M6 11l6-6 6 6'],
    share: [
      24,
      'M12 3.5v11M8 7.5l4-4 4 4M6 11.5H5.5a1 1 0 0 0-1 1V19a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-6.5a1 1 0 0 0-1-1H18',
    ],
    /* Result screen tools: copy links, download a file */
    copy: [
      24,
      'M10 8h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1M5 16a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1',
    ],
    download: [24, 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2'],
    external: [24, 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
    settings: [
      24,
      `M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z${circle(12, 12, 3)}`,
    ],
    maximize: [24, 'M8 4H4v4M16 4h4v4M20 16v4h-4M8 20H4v-4'],
    minimize: [24, 'M4 8h4V4M20 8h-4V4M16 20v-4h4M8 20v-4H4'],
    'chevron-left': [20, 'M12.5 4.5 7 10l5.5 5.5'],
    'chevron-right': [16, 'm6 3.5 4.5 4.5L6 12.5'],
    'chevron-down': [16, 'm4 6 4 4 4-4'],
    crown: [16, 'M2.5 5l3 2.75L8 3.5l2.5 4.25 3-2.75-1.25 6.5h-8.5zM3.75 13.5h8.5'],
    plus: [16, 'M8 3.5v9M3.5 8h9'],
    minus: [16, 'M3.5 8h9'],
    lock: [
      16,
      'M4.5 7h7A1.5 1.5 0 0 1 13 8.5V12a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12V8.5A1.5 1.5 0 0 1 4.5 7M5.5 7V5a2.5 2.5 0 0 1 5 0v2',
    ],
    upload: [
      20,
      'M10 13V3.5M6.5 7 10 3.5 13.5 7M4 12v3.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V12',
    ],
    /* Settings: which design the app is drawn in */
    palette: [
      24,
      `M12 3.5a8.5 8.5 0 0 0 0 17c1 0 1.6-.7 1.6-1.5 0-.4-.15-.75-.4-1.05-.25-.3-.4-.65-.4-1.05 0-.9.7-1.6 1.6-1.6h1.6a4.5 4.5 0 0 0 4.5-4.5C20.5 7 16.7 3.5 12 3.5${circle(7.75, 11.5, 1)}${circle(10, 7.5, 1)}${circle(14.5, 7.5, 1)}`,
    ],
    globe: [
      20,
      `${circle(10, 10, 7.5)}M2.5 10h15M10 2.5c-2 2.1-3 4.6-3 7.5s1 5.4 3 7.5c2-2.1 3-4.6 3-7.5s-1-5.4-3-7.5`,
    ],
    /* Two people: comparing with others */
    users: [
      20,
      `${circle(7.5, 6.5, 2.75)}M2.5 16.5a5 5 0 0 1 10 0${circle(14, 7, 2.25)}M14 11.5a4 4 0 0 1 3.5 5`,
    ],
    bars: [20, 'M4 16.5V10M10 16.5V4M16 16.5v-4.5'],
    list: [20, 'M5 4.5h10M5 10h10M5 15.5h6'],
    /* Takeout's content-type chip: a bulleted list */
    'list-bullet': [20, 'M7.5 5h9M7.5 10h9M7.5 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01'],
    /* Takeout's format chip: a page with a folded corner */
    file: [20, 'M11.5 2.5H5.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V6.5zM11.5 2.5v4h4'],
    /* Settings rows */
    shuffle: [
      24,
      'M3 7h3.5c2 0 3.2.9 4.3 2.6l2.4 4.8c1.1 1.7 2.3 2.6 4.3 2.6H21M3 17h3.5c1.4 0 2.4-.4 3.2-1.2M14.3 8.2c.8-.8 1.8-1.2 3.2-1.2H21M18 4l3 3-3 3M18 14l3 3-3 3',
    ],
    vibrate: [
      24,
      'M9.5 5h5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 17.5v-11A1.5 1.5 0 0 1 9.5 5M4 9l-1.5 1.5L4 12l-1.5 1.5L4 15M20 9l1.5 1.5L20 12l1.5 1.5L20 15',
    ],
    flame: [
      24,
      'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z',
    ],
    replay: [24, 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4'],
    home: [24, 'M4 11l8-7 8 7M6 9.5V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.5'],
    trash: [
      24,
      'M4 6.5h16M18 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V6.5M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1.5M10 11v5.5M14 11v5.5',
    ],
    sliders: [
      20,
      `M3.5 6h8M15 6h1.5M3.5 14h1.5M8.5 14h8${circle(13, 6, 1.75)}${circle(6.75, 14, 1.75)}`,
    ],
  } as const

  export type IconName = keyof typeof ICONS
</script>

<script lang="ts">
  let {
    name,
    size = 20,
    class: className = '',
  }: { name: IconName; size?: number; class?: string } = $props()

  const icon = $derived(ICONS[name])
</script>

<!-- Always decorative: the control or text next to it carries the meaning. -->
<svg
  class={['icon', className]}
  width={size}
  height={size}
  viewBox="0 0 {icon[0]} {icon[0]}"
  aria-hidden="true"
  focusable="false"
>
  <path d={icon[1]} />
</svg>

<style>
  .icon {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.25;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* The same line weight on screen, whatever grid or size the icon uses. */
  path {
    vector-effect: non-scaling-stroke;
  }

  /* Classic design: a lighter line */
  :global([data-design='classic']) .icon {
    stroke-width: 2;
  }
</style>
