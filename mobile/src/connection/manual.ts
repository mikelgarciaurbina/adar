import { PIN_PREFIX } from '@adar/mobile-protocol'

// Keep native input and its selection intact. Derive wire values separately
// so a paste or an edit in the middle cannot silently truncate either field.
export function manualFields(fingerprint: string, code: string) {
  const pin = fingerprint.replace(/[-:\s]/g, '').toLowerCase()
  const key = code.replace(/[\s-]/g, '')
  const pinError = /[^a-f0-9]/.test(pin) ? 'Usa solo cifras del 0 al 9 y letras de la A a la F.'
    : pin.length > PIN_PREFIX ? 'Sobran caracteres. Copia los seis grupos de cuatro que aparecen junto al QR.' : ''
  const codeError = /\D/.test(key) || key.length > 8 ? 'Copia solo las ocho cifras del código del Mac.' : ''
  return {
    pin, key, pinError, codeError,
    canCheck: !pinError && pin.length === PIN_PREFIX,
    hasCode: !codeError && key.length === 8
  }
}
