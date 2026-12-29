// Terminal payloads travel outside JSON. Header (network order): stream id, keyboard
// lease (0 for output), and sequence. Output positions index the Mac's UTF-16 replay.
// Each input lease starts at sequence 1. Never acknowledge or replay keystrokes as output.
const HEADER = 16
const encoder = new TextEncoder()
export const frame = (channel: number, epoch: number, seq: number, data: string): ArrayBuffer => {
  const body = encoder.encode(data)
  const buffer = new ArrayBuffer(HEADER + body.length)
  const header = new DataView(buffer)
  header.setUint32(0, channel)
  header.setUint32(4, epoch)
  header.setFloat64(8, seq)
  new Uint8Array(buffer, HEADER).set(body)
  return buffer
}

export function decode(buffer: ArrayBuffer | Uint8Array, limit: number) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (bytes.length <= HEADER || bytes.length > HEADER + limit) return null
  const head = new DataView(bytes.buffer, bytes.byteOffset, HEADER)
  const seq = head.getFloat64(8)
  const channel = head.getUint32(0)
  if (!channel || !Number.isSafeInteger(seq) || seq < 0) return null
  try {
    const data = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(HEADER))
    return { channel, epoch: head.getUint32(4), seq, data }
  } catch {
    return null
  }
}
