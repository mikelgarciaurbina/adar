import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/api/client', () => ({ api: {}, setZoom: () => undefined, onAdarEvent: () => () => undefined }))

import { useApp } from './appStore'

const panels = () => {
  const { leftCollapsed, rightCollapsed } = useApp.getState()
  return [leftCollapsed, rightCollapsed]
}
const { toggleFocus, toggleRight } = useApp.getState()

describe('focus mode', () => {
  beforeEach(() => useApp.setState({ leftCollapsed: false, rightCollapsed: false, focus: null }))

  it('hides both panels and puts back only the ones that were there', () => {
    useApp.setState({ leftCollapsed: true })
    toggleFocus()
    expect(panels()).toEqual([true, true])
    toggleFocus()
    expect(panels()).toEqual([true, false])
  })

  it('ends when a panel is brought back by itself, and shows both when both were hidden by hand', () => {
    toggleFocus()
    toggleRight()
    expect(useApp.getState().focus).toBeNull()
    expect(panels()).toEqual([true, false])
    toggleRight()
    toggleFocus()
    expect(panels()).toEqual([false, false])
  })
})
