import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useApp } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS } from '@shared/types'
import { CodeEditor } from './CodeEditor'

it('gives the editor the font of the settings', () => {
  const html = () => renderToStaticMarkup(<CodeEditor docKey="/p/a.ts" onEscape={() => false} />)
  expect(html()).toContain('--ed-font:var(--font-mono);--ed-font-size:13px')
  Object.assign(useApp.getInitialState(), { settings: { ...DEFAULT_SETTINGS, editorFontFamily: 'Menlo', editorFontSize: 16 } })
  expect(html()).toContain('--ed-font:&quot;Menlo&quot;, var(--font-mono);--ed-font-size:16px')
})
