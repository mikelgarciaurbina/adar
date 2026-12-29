export const root = document.getElementById('root')!
export function tell(type: string, value?: unknown, instance?:number) {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ type, value, instance }))
}
declare global {
  interface Window { ReactNativeWebView?: { postMessage(message: string): void } }
}

export function listen<T>(receive: (data: T) => void) {
  const handled = new WeakSet<MessageEvent>()
  const listener = (ev: MessageEvent) => {
    if (handled.has(ev)) return
    handled.add(ev)
    if (typeof ev.data !== 'string') return
    try { receive(JSON.parse(ev.data)) } catch { tell('error') }
  }
  window.addEventListener('message', listener)
  document.addEventListener('message', listener as EventListener)
  window.addEventListener('error', () => tell('error'))
  tell('ready')
}
