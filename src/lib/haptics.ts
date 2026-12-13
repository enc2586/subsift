/** Milliseconds. Much shorter pulses are not felt on many Android vibration motors. */
const PULSE_MS = 20

/** One short pulse. Absent on iOS Safari; a no-op on devices without a vibration motor. */
export function buzz(): void {
  navigator.vibrate?.(PULSE_MS)
}

/** Touch device whose browser can vibrate (Android phones and tablets). Hidden on iPhone and desktop. */
export function canVibrate(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return false
  return matchMedia('(pointer: coarse)').matches
}
