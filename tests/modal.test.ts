import { describe, expect, it } from 'vitest'

// Pins the `<dialog>` open/close helper that Summary, ThresholdSheet, CriteriaSheet, Import and
// Deck each carried their own copy of. jsdom has no `showModal`, so the element is a fake that
// records calls.

type Focus = 'none' | 'dialog' | 'autofocus'

/** Today's logic, copied from the five components (they differ only in the focus line). */
function modal(focus: Focus = 'none') {
  return (node: HTMLDialogElement) => {
    if (!node.open) node.showModal()
    if (focus === 'dialog') node.focus()
    if (focus === 'autofocus') node.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      if (node.open) node.close()
    }
  }
}

const onBackdrop = (close: () => void) => (e: MouseEvent) => {
  if (e.target === e.currentTarget) close()
}

class FakeDialog {
  open = false
  calls: string[] = []
  autofocus: { focus: () => void } | null = null
  showModal() {
    this.calls.push('showModal')
    this.open = true
  }
  close() {
    this.calls.push('close')
    this.open = false
  }
  focus() {
    this.calls.push('focus dialog')
  }
  querySelector(selector: string) {
    this.calls.push(`querySelector ${selector}`)
    return this.autofocus
  }
}

function fake(withAutofocus = true) {
  const dialog = new FakeDialog()
  if (withAutofocus) dialog.autofocus = { focus: () => dialog.calls.push('focus autofocus') }
  return dialog
}

const asNode = (d: FakeDialog) => d as unknown as HTMLDialogElement

describe('modal()', () => {
  it("'none' (the default) only opens the dialog and never moves focus", () => {
    for (const attach of [modal(), modal('none')]) {
      const d = fake()
      attach(asNode(d))
      expect(d.calls).toEqual(['showModal'])
      expect(d.open).toBe(true)
    }
  })

  it("'dialog' focuses the dialog itself after showModal", () => {
    const d = fake()
    modal('dialog')(asNode(d))
    expect(d.calls).toEqual(['showModal', 'focus dialog'])
  })

  it("'autofocus' focuses the [data-autofocus] element after showModal", () => {
    const d = fake()
    modal('autofocus')(asNode(d))
    expect(d.calls).toEqual(['showModal', 'querySelector [data-autofocus]', 'focus autofocus'])
  })

  it("'autofocus' with no [data-autofocus] element does nothing more", () => {
    const d = fake(false)
    modal('autofocus')(asNode(d))
    expect(d.calls).toEqual(['showModal', 'querySelector [data-autofocus]'])
  })

  it('does not call showModal again on a dialog that is already open', () => {
    const d = fake()
    d.open = true
    modal('dialog')(asNode(d))
    expect(d.calls).toEqual(['focus dialog'])
  })

  it('the cleanup closes a dialog that is still open', () => {
    const d = fake()
    const cleanup = modal()(asNode(d))
    cleanup()
    expect(d.calls).toEqual(['showModal', 'close'])
    expect(d.open).toBe(false)
  })

  it('the cleanup leaves a dialog that already closed itself alone (Escape, native cancel)', () => {
    const d = fake()
    const cleanup = modal('autofocus')(asNode(d))
    d.open = false
    d.calls.length = 0
    cleanup()
    expect(d.calls).toEqual([])
  })
})

describe('onBackdrop()', () => {
  const click = (target: object, currentTarget: object) => ({ target, currentTarget }) as MouseEvent

  it('closes when the click lands on the dialog itself (the ::backdrop)', () => {
    const dialog = {}
    let closed = 0
    onBackdrop(() => closed++)(click(dialog, dialog))
    expect(closed).toBe(1)
  })

  it('ignores a click that lands on something inside the dialog', () => {
    let closed = 0
    onBackdrop(() => closed++)(click({}, {}))
    expect(closed).toBe(0)
  })
})
