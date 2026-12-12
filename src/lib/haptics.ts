/** Milliseconds. Much shorter pulses are not felt on many Android vibration motors. */
const PULSE_MS = 20

/** One short pulse. Absent on iOS Safari; a no-op on devices without a vibration motor. */
export function buzz(): void {
  navigator.vibrate?.(PULSE_MS)
}
