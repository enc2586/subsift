import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'
import { createTV } from 'tailwind-variants'

// Subsift's theme (src/app.css) names its own colors, radii, shadows and type scale. Without this,
// tailwind-merge would treat `bg-keep` or `shadow-side` as unknown and keep both classes.
const COLORS = [
  'foreground',
  'card',
  'card-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted-foreground',
  'accent',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'tint',
  'line',
  'ink-2',
  'ink-3',
  'on-color',
  'highlight',
  'link',
  'blue',
  'blue-soft',
  'green',
  'green-soft',
  'green-ink',
  'red',
  'red-soft',
  'red-ink',
  'yellow',
  'yellow-soft',
  'yellow-ink',
  'orange-lip',
  'orange-soft',
  'keep',
  'unsub',
  'skip',
  'skip-foreground',
  'short',
  'long',
]

const MERGE_CONFIG = {
  extend: {
    theme: {
      color: COLORS,
      radius: ['2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'],
      text: [
        '2xs',
        'xs',
        'sm',
        'md',
        'base',
        'lg',
        'xl',
        '22',
        '2xl',
        '26',
        '3xl',
        '30',
        '34',
        '40',
        '44',
        '56',
        '64',
      ],
      leading: ['none', 'tight', 'snug', 'compact', 'normal', 'relaxed'],
      tracking: ['tight', 'snug', 'normal', 'wide', 'wider'],
      shadow: ['xs', 'sm', 'md', 'lg', 'side', 'lip'],
    },
  },
}

const twMerge = extendTailwindMerge(MERGE_CONFIG)

/** tailwind-variants with the same theme, so a variant's `shadow-side` replaces the base shadow. */
export const tv = createTV({ twMergeConfig: MERGE_CONFIG })

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null }
