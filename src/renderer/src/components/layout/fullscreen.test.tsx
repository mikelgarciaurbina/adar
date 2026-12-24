import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.mock('@renderer/api/client', async (original) => ({ ...(await original<object>()), isElectron: true, isMac: true, platform: 'darwin' }))

import { noteFullscreen } from '@renderer/hooks/useAppEffects'
import { useApp } from '@renderer/store/appStore'
import { TabBar } from './TabBar'

it('keeps room for the window buttons, but not in full screen, where there are none', () => {
  const bar = (fullscreen: boolean) => {
    noteFullscreen({ type: 'window-fullscreen', fullscreen })
    Object.assign(useApp.getInitialState(), { fullscreen: useApp.getState().fullscreen })
    return renderToStaticMarkup(<TabBar />)
  }
  expect(bar(false)).toContain('tb-tabbar-mac')
  expect(bar(true)).not.toContain('tb-tabbar-mac')
})
