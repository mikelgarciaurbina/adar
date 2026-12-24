import { useEffect, useRef } from 'react'
import { useApp } from '@renderer/store/appStore'

export function fontStack(own: string, fallback: string): string {
  const name = own.trim().replace(/["\\]/g, '')
  return name ? `"${name}", ${fallback}` : fallback
}

export function useEditorFont(remeasure: () => void): React.CSSProperties {
  const family = useApp((s) => s.settings.editorFontFamily)
  const size = useApp((s) => s.settings.editorFontSize)
  const shown = useRef(`${size} ${family}`)
  useEffect(() => {
    if (shown.current === `${size} ${family}`) return
    shown.current = `${size} ${family}`
    remeasure()
  }, [family, size])
  return { '--ed-font': fontStack(family, 'var(--font-mono)'), '--ed-font-size': `${size}px` } as React.CSSProperties
}
