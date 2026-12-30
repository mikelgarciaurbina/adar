import { createContext, useContext, useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

// The keyboard of a sheet is not the one of the page below, which keeps its
// layout, and with it the scroll of a list or the size of a terminal.
export const Covered = createContext(false)

export function useKeyboard() {
  const covered = useContext(Covered)
  const [shown, set] = useState(Keyboard.isVisible())
  useEffect(() => {
    const on = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',() => set(true))
    const off = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',() => set(false))
    return () => { on.remove(); off.remove() }
  },[])
  return shown && !covered
}
