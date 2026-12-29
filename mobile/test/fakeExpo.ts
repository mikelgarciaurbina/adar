// Only the OS boundary is simulated. The transport, secure store wrapper,
// timers, query cache and WSS event handlers are the same as in the app.
export { randomUUID } from 'node:crypto'
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1
export const secrets = new Map<string,string>()
export const blocked = new Set<string>()
export const paused = new Map<string,Promise<void>>()
function available(key:string) {
  if (blocked.has(key)) throw Error('storage unavailable')
}
export async function getItemAsync(key:string) {
  available(key)
  return secrets.get(key) ?? null
}
export async function setItemAsync(key:string,value:string) {
  available(key)
  await paused.get(key)
  secrets.set(key,value)
}
export async function deleteItemAsync(key:string) {
  available(key)
  secrets.delete(key)
}

type Listener=(e:{id:string,code:number}|{id:string,value:string})=>void
type Response = { status:number; body:string }
export const wire = {
  connected: '',
  listeners:new Set<Listener>(),
  request: async (_route:string,_body:string):Promise<Response> => {throw Error('no fixture')},
  reply(value:unknown) { for(const f of [...wire.listeners]) f({id:wire.connected,value:JSON.stringify(value)}) },
  close(code:number) { for(const f of [...wire.listeners]) f({id:wire.connected,code}) }
}

export function requireNativeModule(name:string) {
  if (name!=='AdarTransport') throw Error('unexpected Expo dependency')
  return {
    addListener(event:string,listener:Listener) {
      if (event!=='onSocket') throw Error('unexpected event')
      wire.listeners.add(listener)
      return {remove:()=>wire.listeners.delete(listener)}
    },
    async start(id:string,_ip:string,_pin:string,route:string,_token:string,body:string) {
      if (route==='events') { wire.connected=id;return }
      return wire.request(route,body)
    },
    async cancel(id:string) { if (wire.connected===id) wire.connected='' },
    async send() {}
  }
}
