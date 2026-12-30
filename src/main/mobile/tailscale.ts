// Read-only Tailscale integration. Never configure a proxy, publish a name,
// change the network or bind to a wildcard, LAN or loopback address.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import { isTailAddress, SERVICE_PORT } from '@shared/mobile'
import { forbidden, hash } from './access'

const runFile = promisify(execFile)
const paths = ['/Applications/Tailscale.app/Contents/MacOS/tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale']
const unavailable = 'Connect Tailscale on this Mac, then try again.'
type Node={ID?:string;HostName?:string;TailscaleIPs?:string[];Expired?:boolean}
type Status={BackendState?:string;Self?:Node;Peer?:Record<string,Node>}
export type Host={url:string;node:string;name:string}
export function privateAddress(status: unknown) {
  const s=status as Status
  const ip=s?.Self?.TailscaleIPs?.find(ip=>typeof ip==='string' && isTailAddress(ip))
  if (!ip || s.BackendState!=='Running' || !s.Self?.ID || s.Self.Expired) throw new Error(unavailable)
  return 'https://'+ip+':'+SERVICE_PORT
}
export function tunnelAt(ip:string,interfaces=networkInterfaces()) {
  return isTailAddress(ip) && Object.entries(interfaces).some(([name,addrs])=>
    /^utun\d+$/.test(name) && addrs?.some(a=>a.family==='IPv4' && a.address===ip && !a.internal))
}
export function nodesOf(s:Status) {
  const hosts=new Map<string,string>()
  for (const n of [s.Self,...Object.values(s.Peer ?? {})]) {
    if (!n?.ID || n.Expired) continue
    for (const ip of n.TailscaleIPs ?? []) if (isTailAddress(ip)) hosts.set(ip,hash(n.ID))
  }
  return hosts
}
export interface Network {
  inspect():Promise<Host>
  bind(host:Host):{address:string;port:number}
  peer(ip:string):Promise<string>
  current(ip:string,node:string):boolean
  watch(host:Host,port:number,lost:(reason:string)=>void):void
  stop():void
}

/** The command did not answer. Unlike everything it can say, this tells nothing about the network. */
class NoAnswer extends Error {}
const RETRIES=3, RETRY_MS=10_000

async function tailscale(args:string[]) {
  const file=paths.find(p=>existsSync(p))
  if (!file) throw new Error('Install Tailscale on this Mac and sign in.')
  const {stdout}=await runFile(file,args,{
    timeout:5000,maxBuffer:8*1024*1024,
    // A GUI launch from Finder has no TTY. Make the Standalone and App
    // Store variants answer as a CLI without opening their app.
    env:{...process.env,TAILSCALE_BE_CLI:'1'}
  }).catch(()=>{throw new Error(unavailable)})
  return stdout
}

export class Tailscale implements Network {
  private generation=0
  private monitor?:NodeJS.Timeout
  private local=''
  private nodes=new Map<string,string>()
  private verified=new Map<string,Promise<string>>()

  constructor(private ask=tailscale,private tunnel=(ip:string)=>tunnelAt(ip)) {}
  private async json(args:string[]) {
    const answer=await this.ask(args).catch((e:Error)=>{throw new NoAnswer(e.message)})
    try { return JSON.parse(answer) }
    catch { throw new NoAnswer(unavailable) }
  }
  async inspect():Promise<Host> {
    const generation=this.generation
    const s:Status=await this.json(['status','--json'])
    const url=privateAddress(s),ip=new URL(url).hostname
    if (generation!==this.generation || !this.tunnel(ip)) throw new Error(unavailable)
    this.local=ip
    this.nodes=nodesOf(s)
    this.verified.clear()
    const name=s.Self?.HostName?.replace(/[\p{Cf}\p{Cc}]/gu,'').trim().slice(0,80)
    return {url,node:this.nodes.get(ip)!,name:name || 'Mac'}
  }
  bind(host:Host) {
    if (!this.tunnel(this.local) || new URL(host.url).hostname!==this.local ||
      this.nodes.get(this.local)!==host.node) throw new Error(unavailable)
    return {address:this.local,port:SERVICE_PORT}
  }
  async peer(ip:string) {
    const expected=this.nodes.get(ip)
    if (!expected || !isTailAddress(ip) || !this.tunnel(this.local)) throw forbidden()
    let check=this.verified.get(ip)
    if (!check) {
      // Only a known node can trigger a lookup. Share the result until the
      // next status refresh, including simultaneous reads during start-up.
      check=this.json(['whois','--json',ip]).then(value=>{
        const node=value?.Node?.StableID
        if (!node || typeof node!=='string' || hash(node)!==expected) throw forbidden()
        return expected
      }).catch(()=>{
        // Throttle a failing CLI per node without poisoning this peer's
        // entire refresh interval after a brief wake-up or network change.
        setTimeout(()=>{if(this.verified.get(ip)===check)this.verified.delete(ip)},1000).unref()
        throw forbidden()
      })
      this.verified.set(ip,check)
    }
    const result=await check
    if (this.nodes.get(ip)!==result) throw forbidden()
    return result
  }
  current(ip:string,node:string) {return this.nodes.get(ip)===node && this.tunnel(this.local)}
  watch(host:Host,_port:number,lost:(reason:string)=>void) {
    const gen=this.generation
    let failed=0,since=0
    const next=(ms:number)=>{
      this.monitor=setTimeout(check,ms)
      this.monitor.unref()
    }
    const check=async()=>{
      try {
        const seen=await this.inspect()
        if (gen!==this.generation) return
        if (seen.url!==host.url || seen.node!==host.node) return lost('The Tailscale address or identity changed.')
        failed=0
        next(10_000)
      } catch (e) {
        if (gen!==this.generation) return
        // A busy Mac can leave the command without an answer. Ask again a few
        // times and not for long, only while the tunnel is still there. An
        // answer that says something else always stops at once.
        if (!failed++) since=Date.now()
        if (e instanceof NoAnswer && failed<=RETRIES && Date.now()-since<RETRY_MS && this.tunnel(this.local)) return next(1000)
        lost(unavailable)
      }
    }
    next(10_000)
  }
  stop() {
    this.generation++
    clearTimeout(this.monitor)
    this.nodes.clear()
    this.local=''
    this.verified.clear()
  }
}
