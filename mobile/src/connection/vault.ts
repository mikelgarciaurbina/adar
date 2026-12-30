import * as SecureStore from 'expo-secure-store'
import { z } from 'zod'
import { digest, endpoint, opaqueId } from '@adar/mobile-protocol'
import type { Credential, Identity } from './transport'

const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
// SecureStore is asynchronous. Keep each profile change atomic with respect
// to other writers. A late draft preference or receipt write must never land
// behind a subsequent Forget or cause a stale switch back to another Mac.
let tail=Promise.resolve()
function write<T>(action:()=>Promise<T>) {
  const operation=tail.then(action)
  tail=operation.then(()=>{},()=>{})
  return operation
}
const store = (key: string, value: unknown) => SecureStore.setItemAsync('adar.' + key, JSON.stringify(value), options)
export const keep = (key: string, value: unknown) => write(()=>store(key,value))
const drop = (key: string) => SecureStore.deleteItemAsync('adar.' + key, options)

const refuse = (): never => { throw Error('Could not read the securely stored data.') }
async function read<T>(key: string, shape: z.ZodType<T>, fallback: T, damaged: () => T = refuse): Promise<T> {
  const data = await SecureStore.getItemAsync('adar.' + key, options)
  if (data === null) return fallback
  try { return shape.parse(JSON.parse(data)) } catch { return damaged() }
}
export async function load<T>(key:string,shape:z.ZodType<T>,fallback:T,strict=false) {
  await tail
  return read(key,shape,fallback,strict ? refuse : ()=>fallback)
}
/** A stored value that cannot be read counts as `damaged`. Storage that does
 * not answer is not a damaged value: that still rejects, to be tried again. */
export async function recover<T>(key:string,shape:z.ZodType<T>,fallback:T,damaged:T) {
  await tail
  return read(key,shape,fallback,()=>damaged)
}
/** Only for display settings. One that this version cannot read takes its
 * default and leaves the others alone. */
export function fieldByField<T extends object>(shape:z.ZodObject<{[K in keyof T]:z.ZodType<T[K]>}>,defaults:T) {
  const fields=shape.shape as Record<string,z.ZodType>
  return z.object(Object.fromEntries(Object.entries(fields)
    .map(([key,field])=>[key,field.catch(defaults[key as keyof T])]))) as unknown as z.ZodType<T>
}
const profile = z.object({ id: opaqueId, url: endpoint, mac: z.string(), device: z.string() })
const credential = z.object({ url: endpoint, pin: digest, token: digest })
const linked = z.object({ last: opaqueId.nullable(), list: profile.array() })
const empty = { last:null, list:[] }
export const profiles = () => load('profiles',linked,empty,true)
export const secret = (id: string) => load('secret.' + opaqueId.parse(id),credential.nullable(),null,true)
export function remember(identity: Identity, value: Credential) {
  return write(async()=>{
    const stored = await read('profiles',linked,empty)
    const next=profile.parse(identity)
    const auth=credential.parse(value)
    if (auth.url!==next.url || stored.list.some(item=>item.id===next.id))
      throw Error('Unexpected pairing identity.')
    // A replacement may use the same private address. Do not silently
    // remove the old pairing and its unresolved operation identifiers.
    await store('secret.' + next.id, auth)
    try { await store('profiles', { list:[next,...stored.list],last:next.id }) }
    catch (e) {
      await drop('secret.' + next.id).catch(()=>{})
      throw e
    }
  })
}
export function forget(id: string) {
  const key=opaqueId.parse(id)
  return write(async()=>{
    // Try to delete the credential even when the profile index is damaged.
    await drop('secret.'+key)
    const cleared=await Promise.allSettled(['receipts.', 'visit.', 'groups.'].map(prefix=>drop(prefix+key)))
    if (cleared.some(v=>v.status==='rejected')) throw Error('Could not clear pairing data.')
    const { last, list } = await read('profiles',linked,empty)
    await store('profiles', {list:list.filter(p=>p.id!==id),last:last===id ? null : last})
  })
}
export function last(id: string | null) {
  return write(async()=>{
    const stored=await read('profiles',linked,empty)
    if (id && !stored.list.some(p=>p.id===id)) throw Error('Unknown Mac.')
    await store('profiles',{...stored,last:id})
  })
}
