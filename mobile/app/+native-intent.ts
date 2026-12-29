// Pairing and switching Macs always start inside Adar. An external URL
// cannot select an account, replace an open editor or interrupt a session.
export function redirectSystemPath({ initial }: { path: string; initial: boolean }) {
  return initial ? '/' : null
}
