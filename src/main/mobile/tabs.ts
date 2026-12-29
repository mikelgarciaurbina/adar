import { randomUUID } from 'node:crypto'
import type { Action, Data } from '@shared/mobile'
import type { AdarEvent } from '@shared/types'
import { tabReply, type TabReply, type TabState } from '@shared/mobileTab'
import { allows, forbidden, hash, RemoteError, stale, type Paired } from './access'
import type { Catalog, Folder } from './catalog'
import type { WriteContext } from './git'

type Request=Extract<AdarEvent,{type:'mobile-tab'}>
type Mode=Request['mode']
type TabAction=Extract<Action,{kind:'desktopTab'}>
export interface TabWindow { present():boolean; show():void }
const idle=():TabState=>({open:false,busy:false,edits:[],commitDraft:false})
const unavailable=()=>new RemoteError('WINDOW','La ventana de Adar no responde. Ábrela en el Mac y vuelve a comprobar la pestaña.',409)

export class DesktopTabs {
  private changing=new Set<string>()
  async withOwner<T>(owner:string,run:()=>Promise<T>) {
    if (this.changing.has(owner)) throw new RemoteError('BUSY','Ya se está cambiando esta pestaña o una sesión. Espera y actualiza.',409)
    this.changing.add(owner)
    try { return await run() } finally { this.changing.delete(owner) }
  }
  private pending=new Map<string,{reply:(value:TabReply)=>boolean;stop:()=>void}>()
  constructor(private catalog:Catalog,private emit:(e:AdarEvent)=>void,private window?:TabWindow) {}

  stop() { for(const p of this.pending.values()) p.stop() }

  reply(raw:unknown) {
    const value=tabReply.safeParse(raw)
    if (!value.success) return false
    return this.pending.get(value.data.id)?.reply(value.data) ?? false
  }

  private ask(f:Folder,mode:Mode,sessions:string[]=[],approve?:()=>void,device?:string) {
    if (!this.window?.present()) throw unavailable()
    const id=randomUUID()
    const limit=mode==='inspect'?5000:30_000
    const expires=Date.now()+limit
    return new Promise<TabState>((resolve,reject)=>{
      let approved=false
      const finish=(error?:unknown,state=idle())=>{
        clearTimeout(timer)
        this.pending.delete(id)
        if (error) reject(error)
        else resolve(state)
      }
      const stop=()=>finish(unavailable())
      const timer=setTimeout(stop,limit)
      timer.unref()
      this.pending.set(id,{stop,reply:value=>{
        if (Date.now()>=expires || !this.window?.present()) { stop();return false }
        if (value.type==='inspect' && mode==='inspect') { finish(undefined,value.state);return true }
        if (value.type==='authorize' && approve && !approved) {
          try { approve();approved=true;return true } catch (e) { finish(e);return false }
        }
        if (value.type==='result' && mode!=='inspect') {
          finish(approved && value.done ? undefined : approved ?
            new RemoteError('UNCONFIRMED','El estado de la pestaña cambió. Compruébala en el Mac.',409) : stale())
          return true
        }
        return false
      }})
      try { this.emit({type:'mobile-tab',id,mode,expires,path:f.path,plain:f.plain,sessions,device}) }
      catch {stop()}
    })
  }
  private sessions(f:Folder) {
    return (this.catalog.backend.terminals?.list() ?? []).filter(t=>t.owner===f.owner).map(t=>({
      id:t.id,startedAt:t.startedAt,name:t.name || 'Terminal',process:t.process || '',busy:t.busy,
      reminders:t.reminders?.map(r=>[r.id,r.since,r.schedule]) ?? []
    })).sort((a,b)=>a.id.localeCompare(b.id))
  }
  private stamp(f:Folder,state:TabState,window:boolean) {
    return hash(JSON.stringify([f.id,window,state,this.sessions(f)]))
  }
  private async inspect(f:Folder) {
    const window=!!this.window?.present()
    const state=window?await this.ask(f,'inspect'):{...idle(),open:(await this.catalog.backend.getSettings()).openTabs.includes(f.path)}
    return {window,state,stamp:this.stamp(f,state,window)}
  }
  async preview(d:Paired,f:Folder):Promise<Data['tab']> {
    const {window,state,stamp}=await this.inspect(f)
    return {
      window,stamp,open:state.open,busy:state.busy,commitDraft:state.commitDraft,edited:state.edits.length,
      names:allows(d,f.id,'files') ? state.edits : [],
      sessions:this.sessions(f).map(t=>({...t,process:allows(d,f.id,'output')?t.process:'',reminders:t.reminders.length}))
    }
  }

  async change(c:WriteContext,a:TabAction) {
    const f=c.folder
    if (!this.window || f.groupId) throw forbidden()
    const {state,stamp,window}=await this.inspect(f)
    c.check()
    if (stamp!==a.stamp) throw stale()
    if (a.mode==='window') {
      if (window || this.window.present()) throw stale()
      this.window.show()
      return {message:'Abriendo la ventana de Adar en el Mac. Comprueba la pestaña cuando termine de cargar.'}
    }
    const closing=a.mode==='close'
    if (!window || state.busy || state.open!==closing || (closing && (state.edits.length || state.commitDraft))) throw stale()
    const ids=this.sessions(f).map(t=>t.id)
    await this.ask(f,a.mode,ids,()=>{
      if (stamp!==this.stamp(f,state,true)) throw stale()
      c.sending()
    },c.device.name)
    return {message:closing?'Pestaña cerrada en el Mac.':'Pestaña abierta en el Mac.'}
  }
}
