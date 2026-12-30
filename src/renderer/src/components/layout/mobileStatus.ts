// How many phones are connected, kept for the whole window: main says it only when it changes, and each tab draws a
// toolbar of its own that would start with nothing.

import { create } from 'zustand'
import { isElectron, isMac, onAdarEvent } from '@renderer/api/client'

export const useMobileStatus = create<{ online: number; controlling: number }>()(() => ({ online: 0, controlling: 0 }))

if (isElectron && isMac) {
  onAdarEvent((e) => {
    if (e.type === 'mobile-status') useMobileStatus.setState({ online: e.online, controlling: e.controlling })
  })
}
