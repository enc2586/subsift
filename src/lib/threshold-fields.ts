// The adjustable suggestion thresholds: ranges, defaults and which way grows the group. Pure.

import { DEFAULT_THRESHOLDS } from './stats'
import type { Thresholds } from './stats'
import type { Suggestion } from './types'

export interface ThresholdField {
  key: keyof Thresholds
  /** The suggestion group this threshold feeds. */
  group: Suggestion
  rule: 'settings.staleDays' | 'settings.rareMax' | 'settings.frequent90d' | 'settings.topPercent'
  /** What the number measures, under the dialog title. */
  measure:
    | 'settings.measureStale'
    | 'settings.measureRare'
    | 'settings.measureFrequent90d'
    | 'settings.measureTop'
  unit: 'settings.unitDays' | 'settings.unitTimes' | 'settings.unitPercent'
  /** Slider range: the useful values. */
  min: number
  max: number
  step: number
  /** A haptic pulse each time the slider crosses a multiple of this. */
  detent: number
  /** What can be typed: wider than the slider. */
  lowest: number
  highest: number
  /** Moving this way puts more channels into `group`. */
  growsWhen: 'lower' | 'higher'
  /** Stored value = shown value / scale (the top ratio is shown as a percentage). */
  scale: number
}

export const THRESHOLD_FIELDS: ThresholdField[] = [
  {
    key: 'staleDays',
    group: 'stale',
    rule: 'settings.staleDays',
    measure: 'settings.measureStale',
    unit: 'settings.unitDays',
    min: 30,
    max: 1095,
    step: 5,
    detent: 30,
    lowest: 30,
    highest: 3650,
    growsWhen: 'lower',
    scale: 1,
  },
  {
    key: 'rareMax',
    group: 'rare',
    rule: 'settings.rareMax',
    measure: 'settings.measureRare',
    unit: 'settings.unitTimes',
    min: 1,
    max: 12,
    step: 1,
    detent: 1,
    lowest: 1,
    highest: 50,
    growsWhen: 'higher',
    scale: 1,
  },
  {
    key: 'frequent90d',
    group: 'frequent',
    rule: 'settings.frequent90d',
    measure: 'settings.measureFrequent90d',
    unit: 'settings.unitTimes',
    min: 1,
    max: 30,
    step: 1,
    detent: 1,
    lowest: 1,
    highest: 200,
    growsWhen: 'lower',
    scale: 1,
  },
  {
    key: 'frequentTopRatio',
    group: 'frequent',
    rule: 'settings.topPercent',
    measure: 'settings.measureTop',
    unit: 'settings.unitPercent',
    min: 1,
    max: 50,
    step: 1,
    detent: 5,
    lowest: 1,
    highest: 100,
    growsWhen: 'higher',
    scale: 100,
  },
]

export const shownValue = (t: Thresholds, f: ThresholdField): number =>
  Math.round(t[f.key] * f.scale)

export const defaultValue = (f: ThresholdField): number => shownValue(DEFAULT_THRESHOLDS, f)

/** A typed value within the field's limits; `fallback` when there is no number. */
export function clampValue(f: ThresholdField, v: number | null, fallback: number): number {
  if (v === null || !Number.isFinite(v)) return fallback
  return Math.min(f.highest, Math.max(f.lowest, Math.round(v)))
}

export const withValue = (t: Thresholds, f: ThresholdField, v: number): Thresholds => ({
  ...t,
  [f.key]: v / f.scale,
})
