import { create } from 'zustand'
import { z } from 'zod'
import { allAlerts } from '../connection/activity'
import { fieldByField, keep, recover } from '../connection/vault'
import { panelSizes, type PanelLayout } from '../theme/geometry'

const fraction = z.number().min(0).max(1)
const settings = z.object({
  theme: z.enum(['system','dark','light']), scale: z.number().min(.9).max(1.6),
  code: z.number().min(9).max(26), font: z.number().min(8).max(24),
  cursor: z.enum(['block','bar','underline']), wrap: z.boolean(), side: z.boolean(), twoLists: z.boolean(),
  lanes: z.number().int().min(2).max(20), notices: z.boolean(), lock: z.boolean(), shortcuts: z.boolean(),
  panelSizes: z.partialRecord(z.enum(Object.keys(panelSizes) as PanelLayout[]),z.tuple([fraction,fraction])).default({}),
  sidebar: z.boolean(), autoSplit: z.boolean(),
  alerts:z.object({needs:z.boolean(),finished:z.boolean(),reviews:z.boolean()}).default(allAlerts),
  family:z.enum(['geist','system']).default('geist'), alt:z.boolean().default(false),
  muted: z.array(z.string())
})
export type Preferences = z.infer<typeof settings>
const defaults: Preferences = {
  theme: 'system', scale: 1, code: 14, font: 13, cursor: 'block', wrap: false,
  side: true, twoLists: false, lanes: 5, notices: true, lock: false, shortcuts: true,
  alerts:allAlerts, family:'geist', alt:false, panelSizes: {}, sidebar: true, autoSplit: true, muted: []
}
export const usePreferences = create<Preferences>(() => defaults)
export async function prefer(change: Partial<Omit<Preferences,'lock'>>) {
  const before=usePreferences.getState()
  const values = settings.parse({ ...before, ...change })
  usePreferences.setState(values)
  try { await keep('preferences', values) }
  catch (e) {
    // Roll back only the options this write still owns.
    const current=usePreferences.getState()
    const keys=(Object.keys(change) as (keyof Preferences)[]).filter(key=>current[key]===values[key])
    usePreferences.setState(Object.fromEntries(keys.map(key=>[key,before[key]])))
    throw e
  }
}
// Do not display a changed lock until the device confirmed it. Ordinary
// layout saves must never re-enable or disable the user's authentication.
export async function setLocalLock(lock:boolean) {
  await keep('localLock',lock)
  usePreferences.setState({lock})
}
export async function initializePreferences() {
  const saved = await recover('preferences', fieldByField(settings,defaults), defaults, defaults)
  // The lock protects what the app shows. Where its value cannot be read
  // ask for authentication, whatever happened to the display settings.
  const earlier = await recover('preferences', settings.pick({lock:true}), {lock:false}, {lock:true})
  const lock = await recover('localLock', z.boolean(), earlier.lock, true)
  usePreferences.setState({...saved,lock})
}
