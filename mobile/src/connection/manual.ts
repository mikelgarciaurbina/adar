import { PIN_PREFIX } from '@adar/mobile-protocol'

// Keep native input and its selection intact. Derive wire values separately
// so a paste or an edit in the middle cannot silently truncate either field.
export function manualFields(fingerprint: string, code: string) {
  const pin = fingerprint.replace(/[-:\s]/g, '').toLowerCase()
  const key = code.replace(/[\s-]/g, '')
  const pinError = /[^a-f0-9]/.test(pin) ? 'Use only digits from 0 to 9 and letters from A to F.'
    : pin.length > PIN_PREFIX ? 'Too many characters. Copy the six groups of four shown beside the QR code.' : ''
  const codeError = /\D/.test(key) || key.length > 8 ? 'Copy only the eight digits of the Mac’s code.' : ''
  return {
    pin, key, pinError, codeError,
    canCheck: !pinError && pin.length === PIN_PREFIX,
    hasCode: !codeError && key.length === 8
  }
}
