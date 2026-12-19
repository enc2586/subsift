/**
 * The app-wide toast, shown by App.svelte on every screen: saves that failed outside the deck's own
 * status, and the unhandled-rejection safety net in main.ts. Screens with a toast of their own
 * (Result, Settings) keep it for their other messages.
 */
let message = $state('')

export const appToast = {
  get message(): string {
    return message
  },
  show(text: string): void {
    message = text
  },
  clear(): void {
    message = ''
  },
}
