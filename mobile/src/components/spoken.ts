import type { AccessibilityRole, AccessibilityState, AccessibilityValue } from 'react-native'

interface State { selected?: boolean; checked?: boolean; expanded?: boolean; disabled?: boolean; radio?: boolean; box?: boolean; press?: boolean }
interface Spoken { accessibilityRole?: AccessibilityRole; accessibilityState: AccessibilityState; accessibilityValue?: AccessibilityValue }

// What a screen reader says of a control besides its name. React Native adds
// "checked", "radio button" or "expanded" in English on iOS, whatever the
// language of the app. There the system's own traits say what is selected and
// whether a switch is on, and the rest is told in the app's words.
export function spoken({ selected, checked, expanded, disabled, radio, box, press }: State, ios: boolean): Spoken {
  const toggle = checked !== undefined && !box && !radio
  if (!ios) return {
    accessibilityRole: radio ? 'radio' : toggle ? 'switch' : checked !== undefined ? 'checkbox' : press ? 'button' : undefined,
    accessibilityState: { disabled, selected, expanded, checked: radio ? !!selected : checked }
  }
  const words = [box && checked !== undefined && (checked ? 'Checked' : 'Not checked'),
    expanded !== undefined && (expanded ? 'Expanded' : 'Collapsed')].filter(Boolean).join(', ')
  return {
    accessibilityRole: toggle ? 'switch' : press ? 'button' : undefined,
    accessibilityState: { disabled, selected, ...(toggle ? { checked } : {}) },
    accessibilityValue: words ? { text: words } : undefined
  }
}
