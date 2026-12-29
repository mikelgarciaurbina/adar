import { endpoint, SERVICE_PORT } from '@adar/mobile-protocol'

export type Site = { kind:'external'; href:string; origin:string; secure:boolean }
type Rejected = { kind:'unsafe'|'local'|'adar' }
export function pageAddress(input:string,adar?:string):Site|Rejected {
  if (input.length>4096 || /[\p{Cc}\p{Cf}\\]/u.test(input) || !/^https?:\/\/[^/?#@\s]+(?:[/?#]|$)/i.test(input)) return {kind:'unsafe'}
  try {
    const url=new URL(input)
    if (url.username || url.password || !url.hostname || url.href.length>4096) return {kind:'unsafe'}
    const host=url.hostname.toLowerCase().replace(/\.+$/,'')
    if (!host || host==='localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      /^(?:127|0)\./.test(host) || /^\[(?:::1?|::ffff:[\da-f:]+)\]$/i.test(host)) return {kind:'local'}
    // Reserve the control port for the native transport even through a DNS alias.
    if (url.port===String(SERVICE_PORT)) return {kind:'adar'}
    if (adar) {
      const paired=new URL(adar)
      if (host===paired.hostname.toLowerCase() && url.port===paired.port) return {kind:'adar'}
    }
    return {kind:'external',href:url.href,origin:url.origin,secure:url.protocol==='https:'}
  } catch { return {kind:'unsafe'} }
}

/** Match only an address actually printed by this terminal. Do not copy
 * a path or a token to a guessed address, or probe a port on the Mac.
 * The page still needs an explicit open and its own valid TLS certificate. */
export function privatePage(input:string,printed:readonly string[],adar?:string) {
  if (!adar || !endpoint.safeParse(adar).success || pageAddress(input,adar).kind!=='local') return
  const local=new URL(input)
  const paired=new URL(adar)
  if (local.hostname.endsWith('.local') || !local.port || local.port===paired.port) return
  for (const candidate of printed.slice(0,40)) {
    const page=pageAddress(candidate,adar)
    if (page.kind!=='external' || !page.secure) continue
    const link=new URL(page.href)
    if (link.hostname===paired.hostname && link.port===local.port && link.pathname===local.pathname &&
      link.search===local.search && link.hash===local.hash) return page.href
  }
}
