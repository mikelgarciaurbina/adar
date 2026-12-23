import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { FormDialog } from './dialogs'
import { openedOver, returnKeyboard, returnKeyboardTo, tabTarget } from './modalFocus'

vi.mock('react-dom', async (original) => ({ ...(await original<typeof import('react-dom')>()), createPortal: (node: unknown) => node }))

vi.stubGlobal('document', { body: {}, activeElement: null })

describe('Tab in a dialog', () => {
  const stops = ['close', 'cancel', 'confirm']
  it('goes round at both ends', () => {
    expect(tabTarget(stops, 'confirm', false)).toBe('close')
    expect(tabTarget(stops, 'close', true)).toBe('confirm')
  })
  it('is left to the browser in between', () => {
    expect(tabTarget(stops, 'cancel', false)).toBeNull()
    expect(tabTarget(stops, 'cancel', true)).toBeNull()
  })
  it('comes in from outside, as from the terminal behind', () => {
    expect(tabTarget(stops, null, false)).toBe('close')
    expect(tabTarget(stops, null, true)).toBe('confirm')
    expect(tabTarget([], null, false)).toBeNull()
  })
})

describe('the button a question starts on', () => {
  const footer = (danger: boolean, startOnCancel = false) =>
    renderToStaticMarkup(<FormDialog req={{ id: 1, kind: 'form', opts: { title: 'Close this terminal?', confirmLabel: 'Close', danger, startOnCancel, fields: [] }, resolve: () => undefined }} />)
  const focused = (html: string) => /<button[^>]*data-autofocus[^>]*><span>([^<]+)/.exec(html)?.[1]
  it('is the one that does it, or Cancel when it cannot be undone', () => {
    expect(focused(footer(false))).toBe('Close')
    expect(focused(footer(true))).toBe('Cancel')
    expect(focused(footer(false, true))).toBe('Cancel')
  })
})

describe('the keyboard when a dialog closes', () => {
  const el = (inDialog = false) => ({ tagName: 'BUTTON', isConnected: true, focus: vi.fn(), closest: () => (inDialog ? {} : null) })
  const open = (over: object) => openedOver(over as Element)

  it('goes back to what had it', () => {
    const terminal = el()
    returnKeyboard(open(terminal))
    expect(terminal.focus).toHaveBeenCalledOnce()
  })
  it('goes to the dialog below, or past one that was replaced', () => {
    const terminal = el()
    open(terminal)
    const button = el(true)
    const before = open(button)
    returnKeyboard(before)
    expect(button.focus).toHaveBeenCalledOnce()
    expect(terminal.focus).not.toHaveBeenCalled()
    button.isConnected = false
    returnKeyboard(before)
    expect(terminal.focus).toHaveBeenCalledOnce()
  })
  it('goes to the terminal shown meanwhile, and nowhere once something else took it', () => {
    const [terminal, other] = [el(), el()]
    const before = open(terminal)
    returnKeyboardTo(other)
    returnKeyboard(before)
    expect(other.focus).toHaveBeenCalledOnce()
    expect(terminal.focus).not.toHaveBeenCalled()
    vi.stubGlobal('document', { body: {}, activeElement: {} })
    returnKeyboard(before)
    expect(other.focus).toHaveBeenCalledOnce()
  })
})
