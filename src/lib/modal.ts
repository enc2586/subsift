/** Which element gets focus right after the dialog opens. */
export type ModalFocus =
  /** The browser's own choice (the first focusable element). */
  | 'none'
  /** The dialog itself, so a text field does not open the on-screen keyboard right away. */
  | 'dialog'
  /** The element marked `data-autofocus`. */
  | 'autofocus'

/**
 * Attachment for a `<dialog>` that exists only while it is open: opens it as a native modal (focus
 * trap, inert page, Esc = cancel) and closes it again when it is removed. Closing returns focus
 * the native way.
 */
export function modal(focus: ModalFocus = 'none') {
  return (node: HTMLDialogElement) => {
    if (!node.open) node.showModal()
    if (focus === 'dialog') node.focus()
    else if (focus === 'autofocus') node.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      if (node.open) node.close()
    }
  }
}

/** A click on the ::backdrop targets the dialog itself (the content sits in an inner box). */
export const onBackdrop = (close: () => void) => (e: MouseEvent) => {
  if (e.target === e.currentTarget) close()
}
