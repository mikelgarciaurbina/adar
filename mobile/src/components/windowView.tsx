import { createContext, type ComponentType, type ReactNode, type RefAttributes, type RefObject } from 'react'
import { Platform, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeView } from 'expo'
import type { Shortcut, Rail } from '../stores/window'
import type { Division } from '../theme/geometry'

type WindowProps = ViewProps & {
  shortcuts?: boolean
  terminalInput?: boolean
  sheet?: boolean
  onObscured?: () => void
  onRail?: (e:NativeSyntheticEvent<Rail>)=>void
  onDivision?: (e: NativeSyntheticEvent<Division>) => void
  onShortcut?: (e: NativeSyntheticEvent<{ command: Shortcut }>) => void
}

export type WindowControls = { showTerminalKeyboard?(): Promise<void> }
export const WindowRef = createContext<RefObject<WindowControls|null>|null>(null)
export const NativeWindow: ComponentType<WindowProps & RefAttributes<WindowControls>> = requireNativeView('AdarWindow')

export function SheetWindow({children}: {children: ReactNode}) {
  if (Platform.OS !== 'android') return <>{children}</>
  return <NativeWindow sheet style={{ flex: 1 }}>{children}</NativeWindow>
}
