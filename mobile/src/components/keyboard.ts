import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

export function useKeyboard() {
  const [shown, set] = useState(Keyboard.isVisible())
  useEffect(() => {
    const on = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',() => set(true))
    const off = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',() => set(false))
    return () => { on.remove(); off.remove() }
  },[])
  return shown
}
