import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'
import { createTV } from 'tailwind-variants'

// Subsift's theme (src/app.css) names its own colors, radii, shadows and type scale. Without this,
// tailwind-merge would treat `bg-keep` or `shadow-side` as unknown and keep both classes.
const COLORS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'surface',
  'surface-2',
  'tint',
  'line',
  'lip',
  'raised',
  'ink-2',
  'ink-3',
  'border-strong',
  'on-color',
  'highlight',
  'highlight-foreground',
  'link',
  'blue',
  'blue-lip',
  'blue-soft',
  'green',
  'green-lip',
  'green-soft',
  'green-ink',
  'red',
  'red-lip',
  'red-soft',
  'red-ink',
  'yellow',
  'yellow-lip',
  'yellow-soft',
  'yellow-ink',
  'grape',
  'grape-lip',
  'grape-soft',
  'orange',
  'orange-lip',
  'orange-soft',
  'keep',
  'keep-foreground',
  'keep-ink',
  'unsub',
  'unsub-foreground',
  'unsub-ink',
  'skip',
  'skip-foreground',
  'skip-ink',
  'short',
  'long',
  'scrim',
  'material',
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
      shadow: ['xs', 'sm', 'md', 'lg', 'side', 'lip', 'lip-sm'],
    },
  },
}

const twMerge = extendTailwindMerge(MERGE_CONFIG)

/** tailwind-variants with the same theme, so a variant's `shadow-side` replaces the base shadow. */
export const tv = createTV({ twMergeConfig: MERGE_CONFIG })

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChild<T> = T extends { child?: any } ? Omit<T, 'child'> : T
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WithoutChildren<T> = T extends { children?: any } ? Omit<T, 'children'> : T
export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>
export type WithElementRef<T, U extends HTMLElement = HTMLElement> = T & { ref?: U | null }
