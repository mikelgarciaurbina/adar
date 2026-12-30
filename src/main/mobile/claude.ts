// An optional, synchronous Claude Code PermissionRequest hook. The only
// recipient of a decision is the original, still-open local HTTP response.
// This socket never accepts decisions, never listens on TCP, and never handles
// a URL, a command or a response suggested by terminal output.
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { agentRequest, type Action, type AgentRequest } from '@shared/mobile'
import { agentIn, groupOwner, type TerminalInfo } from '@shared/terminal'
import { claudeHooks } from '../terminal/manager'
import { allows, stale, type Paired } from './access'
import type { Catalog, Folder } from './catalog'

type Decision=Extract<Action,{kind:'agentDecision'}>
// `project` is the folder it started in, once that is known: Adar opens its
// terminals again before its folders, when it starts.
type Slot={session:string; owner:string; project?:string; settings:string; header:string; token:string; typed:number}
type Offer={
  slot:Slot; folder:Folder; request:AgentRequest; response:ServerResponse; startedAt:number; agentRun?:string
  clients:Set<Paired>; seen:boolean; input:Record<string,unknown>; timer:NodeJS.Timeout
}
const hook=z.object({
  hook_event_name:z.literal('PermissionRequest'),cwd:z.string(),session_id:z.string().min(1).max(128),
  tool_name:agentRequest.shape.tool, tool_input:z.record(z.string(),z.unknown()),
  // Named subagents and external tools have their own scope and permissions.
  agent_id:z.undefined().optional(),mcp_server:z.undefined().optional()
})
const question=z.strictObject({
  questions:z.tuple([z.strictObject({
    header:z.string().optional(),question:z.string().min(1).max(1500).refine(v=>!!v.trim()),
    options:z.array(z.strictObject({label:z.string().min(1).max(300),description:z.string().max(800)})).min(1).max(10),
    multiSelect:z.literal(false).optional()
  })])
})
const MAX_BODY=64*1024
const hookGrants=['output','agents','terminal'] as const
const quoted=(path:string)=>"'" + path.replaceAll("'","'\\''") + "'"
const remove=(file:string)=>{try {unlinkSync(file)} catch { /* already closed */ }}
export function asRequest(body:unknown,cwd:string,now:number) {
  const valid=hook.safeParse(body)
  if (!valid.success || valid.data.cwd!==cwd || /[\p{Cc}\p{Cf}]/u.test(cwd)) return
  const {tool_name:tool,tool_input:input}=valid.data
  let prompt:AgentRequest['question']
  if (tool==='AskUserQuestion') {
    const form=question.safeParse(input)
    if (!form.success) return
    const q=form.data.questions[0]
    if (new Set(q.options.map(o=>o.label)).size!==q.options.length || /[\p{Cc}\p{Cf}]/u.test(q.question)) return
    prompt={text:q.question,options:q.options}
  } else {
    const main=tool==='Bash'?input.command:input.file_path
    if (typeof main!=='string' || !main.trim() || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cf}]/u.test(main)) return
  }
  // Serialize every argument, including optional flags. Escaped tabs and
  // newlines stay visible. A truncated or directionally misleading command
  // is never offered as a one-tap approval.
  const args=JSON.stringify(input,null,2)
  if (/[\p{Cf}\u2028\u2029]/u.test(args)) return
  const result=agentRequest.safeParse({id:randomUUID(),tool,cwd,args,question:prompt,expires:now+45_000})
  return result.success?{request:result.data,input}:undefined
}

export class ClaudeRequests {
  private root=''
  private listener?:Server
  private slots=new Map<string,Slot>()
  private offers=new Map<string,Offer>()
  private reconnects=new Map<Paired,NodeJS.Timeout>()
  /** `devices` are the ones that may answer now, none while the service is
   * down. `linked` are the ones that could once it is back. */
  constructor(private catalog:Catalog,private devices:()=>readonly Paired[],
    private present:(d:Paired)=>boolean,private changed:(project:string)=>void,private now=Date.now,
    private linked=devices) {}

  private allowed(f:Folder,tool?:AgentRequest['tool']) {
    if (f.groupId) return []
    return this.devices().filter(d=>allows(d,f.id,...hookGrants) &&
      (tool!=='Read' || allows(d,f.id,'files')) &&
      (tool!=='Edit' && tool!=='Write' || allows(d,f.id,'files','edit')))
  }
  private socket() {
    this.root ||= mkdtempSync(join(tmpdir(),'adar-hooks-'))
    const path=join(this.root,'ask')
    if (Buffer.byteLength(path)>100) throw stale()
    return path
  }
  private open() {
    if (this.listener) return
    const path=this.socket()
    const listener=createServer({requestTimeout:3000,headersTimeout:3000,maxHeaderSize:4096},(req,res)=>{
      res.on('error',()=>{})
      void this.accept(req,res).catch(()=>{if (!res.destroyed) res.end()})
    })
    listener.maxConnections=32
    listener.maxRequestsPerSocket=1
    listener.on('error',()=>{if (this.listener===listener) this.stop()})
    listener.listen(path)
    listener.unref()
    this.listener=listener
  }
  resume() {
    if (this.slots.size && this.devices().length) {
      try {this.open()} catch {this.stop()}
    }
  }
  // Claude reads its hooks once, when it starts. A session started with the
  // service down gets them too: the command ends at once while nothing listens,
  // and who may answer is looked at again with every request.
  private eligible(owner:string,f?:Folder) {
    return this.linked().some(d=>f ? !f.groupId && allows(d,f.id,...hookGrants) :
      !owner.startsWith(groupOwner('')) && d.access.some(a=>!this.catalog.byId(a.project) && allows(d,a.project,...hookGrants)))
  }
  settings(id:string,owner:string):string|undefined {
    const f=this.catalog.byPath(owner)
    if (process.platform==='win32' || !this.eligible(owner,f)) return
    try {
      if (f) this.catalog.verify(f)
      const path=this.socket()
      if (this.devices().length) this.open()
      const key=join(this.root,randomUUID())
      const header=key+'.header', settings=key+'.json'
      const token='Bearer '+randomBytes(32).toString('hex')
      const socket=quoted(path)
      // No inherited proxy, curlrc, retries or redirects. Only a successful
      // complete response is printed. Failure always leaves Claude's UI alone.
      const cmd='[ -S '+socket+' ] || exit 0; reply=$(/usr/bin/curl --disable --silent --fail --noproxy '+quoted('*')+
        ' --max-time 50 --unix-socket '+socket+' --header '+quoted('@'+header)+
        ' --header '+quoted('Content-Type: application/json')+' --data-binary @- http://localhost/ask) && printf %s "$reply"; exit 0'
      try {
        writeFileSync(header,'Authorization: '+token+'\n',{mode:0o600,flag:'wx'})
        writeFileSync(settings,JSON.stringify(claudeHooks(cmd)),{mode:0o600,flag:'wx'})
      } catch {
        remove(header);remove(settings);return
      }
      this.slots.set(id,{session:id,owner,project:f?.id,settings,header,token,typed:0})
      return settings
    } catch {return}
  }
  // A folder that takes the place of the one the session started in never
  // speaks for it, even if it is shared too.
  private folder(slot:Slot) {
    const f=this.catalog.byPath(slot.owner)
    if (!f || (slot.project ??= f.id)!==f.id) throw stale()
    this.catalog.verify(f)
    return f
  }
  private terminal(slot:Slot) {
    const f=this.folder(slot)
    const t=this.catalog.backend.terminals?.list().find(t=>t.id===slot.session)
    return t && t.owner===f.owner && agentIn(t)==='claude'?t:undefined
  }
  private async accept(req:IncomingMessage,res:ServerResponse) {
    res.setHeader('Connection','close')
    const slot=[...this.slots.values()].find(s=>s.token===req.headers.authorization)
    if (!slot || req.method!=='POST' || req.url!=='/ask' || req.headers.host!=='localhost' || req.headers.origin!==undefined ||
      req.headers['content-type']!=='application/json' || !(Number(req.headers['content-length'])<=MAX_BODY)) return res.end()
    const parts:Buffer[]=[]
    let bytes=0
    for await(const part of req) {
      bytes+=part.length
      if (bytes>MAX_BODY) return res.destroy()
      parts.push(part)
    }
    const now=this.now()
    const folder=this.folder(slot)
    const pending=asRequest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts))),folder.path,now)
    const t=this.terminal(slot)
    if (!t || !pending || res.destroyed || now-slot.typed<1000 || this.slots.get(t.id)!==slot) return res.end()
    const clients=new Set(this.allowed(folder,pending.request.tool).filter(this.present))
    if (!clients.size) return res.end()
    // Parallel prompts are ambiguous to a person at the keyboard. Leave
    // both on the Mac instead of silently substituting the latest request.
    if (this.offers.has(t.id)) {this.cancel(t.id);return res.end()}
    const offer:Offer={slot,folder,...pending,clients,startedAt:t.startedAt,agentRun:t.agentRun,response:res,seen:t.state==='needs-you',
      timer:setTimeout(()=>this.finish(offer),pending.request.expires-now)}
    offer.timer.unref()
    this.offers.set(t.id,offer)
    res.once('close',()=>this.finish(offer))
    this.changed(folder.id)
  }
  private finish(o:Offer,decision?:object) {
    if (this.offers.get(o.slot.session)!==o) return
    this.offers.delete(o.slot.session)
    clearTimeout(o.timer)
    if (!o.response.destroyed && !o.response.writableEnded) o.response.end(decision?
      JSON.stringify({hookSpecificOutput:{hookEventName:'PermissionRequest',decision}}):'')
    this.changed(o.folder.id)
  }
  private valid(o:Offer,t:TerminalInfo,d:Paired) {
    return t.startedAt===o.startedAt && t.agentRun===o.agentRun && t.owner===o.folder.owner && agentIn(t)==='claude' &&
      this.now()<o.request.expires && !o.response.writableEnded && !o.response.destroyed && !o.response.socket?.destroyed &&
      o.clients.has(d) && this.present(d) && this.allowed(o.folder,o.request.tool).includes(d)
  }
  request(t:TerminalInfo,d:Paired) {
    const offer=this.offers.get(t.id)
    if (offer && this.valid(offer,t,d)) return offer.request
  }
  decide(f:Folder,d:Paired,a:Decision) {
    const o=this.offers.get(a.session)
    if (!o || o.folder!==f || a.request!==o.request.id || a.startedAt!==o.startedAt) throw stale()
    const t=this.terminal(o.slot)
    if (!t || !this.valid(o,t,d)) throw stale()
    const q=o.request.question, reply=a.reply
    if (q && reply.kind==='answer') {
      this.finish(o,{behavior:'allow',updatedInput:{...o.input,answers:{[q.text]:reply.text}}})
    } else if (!q && reply.kind!=='answer') this.finish(o,{behavior:reply.kind})
    else throw stale()
    return {message:'Respuesta enviada a Claude Code. Comprueba el resultado en la terminal.'}
  }
  state(t:TerminalInfo) {
    const o=this.offers.get(t.id)
    if (!o) return
    if (t.state==='needs-you') o.seen=true
    if (agentIn(t)!=='claude' || t.startedAt!==o.startedAt || t.agentRun!==o.agentRun || t.state==='finished' ||
      (o.seen && t.state!=='needs-you')) this.finish(o)
  }
  input(id:string) {
    const slot=this.slots.get(id)
    if (slot) slot.typed=this.now()
    this.cancel(id)
  }
  cancel(id:string) {const o=this.offers.get(id);if (o) this.finish(o)}
  waiting(id:string) { return this.offers.has(id) }
  connected(device:Paired) {
    clearTimeout(this.reconnects.get(device))
    this.reconnects.delete(device)
  }
  disconnected(device:Paired) {
    // A replacement WSS connection may arrive just after the old one closes.
    // Keep only the original hook open briefly. valid() requires a live peer
    // even during this interval. Input, expiry and revocation always win.
    if (this.present(device) || ![...this.offers.values()].some(o=>o.clients.has(device))) return
    this.connected(device)
    const timer=setTimeout(()=>{
      if (this.reconnects.get(device)!==timer) return
      this.connected(device)
      if (!this.present(device)) this.withdraw(device.id)
    },5000)
    this.reconnects.set(device,timer.unref())
  }
  withdraw(id:string) {
    for (const d of this.reconnects.keys()) if (d.id===id) this.connected(d)
    for (const o of this.offers.values()) {
      for (const d of o.clients) if (d.id===id) o.clients.delete(d)
      if (!o.clients.size) this.finish(o)
    }
  }
  exit(id:string) {
    this.cancel(id)
    const slot=this.slots.get(id)
    if (!slot) return
    this.slots.delete(id)
    remove(slot.header)
    remove(slot.settings)
  }
  stop() {
    for (const timer of this.reconnects.values()) clearTimeout(timer)
    this.reconnects.clear()
    for (const o of this.offers.values()) this.finish(o)
    this.listener?.close()
    this.listener?.closeAllConnections()
    this.listener=undefined
  }
  dispose() {
    this.stop()
    for (const id of this.slots.keys()) this.exit(id)
    if (this.root) try { rmdirSync(this.root) } catch { /* OS temporary directory */ }
    this.root=''
  }
}
