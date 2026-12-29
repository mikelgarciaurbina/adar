import { beforeEach, expect, it, vi } from 'vitest'
import type { TabReply } from '@shared/mobileTab'
import type { AdarEvent } from '@shared/types'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

const calls=vi.hoisted(()=>[] as unknown[][])
const reply=vi.hoisted(()=>vi.fn(async (_reply:TabReply)=>true))
vi.mock('@renderer/api/client',()=>({
  api:new Proxy({},{get:(_,method:string)=>async (...args:unknown[])=>{
    calls.push([method,...args])
    if (method==='openRepo') return {path:args[0],name:'Project',head:{sha:null,branch:'dev'},state:'none'}
    if (method==='getRefs') return {head:{branch:'dev',sha:null},tags:[],remotes:[],branches:[],stashes:[]}
    if (method==='getStatus') return {conflicted:[],unstaged:[],staged:[]}
    if (method==='getLog') return {commits:[],hasMore:false}
    if (method==='updateSettings') return {...DEFAULT_SETTINGS,...args[0] as object}
    return []
  }}),mobileTabReply:reply, isMac:true,isElectron:true,platform:'darwin',newOpId:()=>'op',setZoom:()=>{},onAdarEvent:()=>()=>{}
}))

import {useApp} from '@renderer/store/appStore'
import {useTerminals} from '@renderer/components/terminal/terminalStore'
import {useEditor,type EditorDoc} from '@renderer/components/editor/editorStore'
import {mobileTab} from './mobileTab'

const path='/project'
const request=(mode:'close'|'open'|'inspect'):Extract<AdarEvent,{type:'mobile-tab'}>=>({
  type:'mobile-tab',id:'request',expires:Date.now()+5000,mode,path,plain:false,sessions:['our']
})
const edit=()=>useEditor.setState({docs:{a:{dirty:true,repo:path,name:'draft.ts'} as EditorDoc}})
const open=()=>useApp.getState().tabs.some(t=>t.path===path)
beforeEach(async()=>{
  reply.mockReset().mockResolvedValue(true)
  useEditor.setState({docs:{}})
  useApp.setState({tabs:[],ready:true,modal:null,busy:{},settings:DEFAULT_SETTINGS})
  useTerminals.setState({ready:true,starting:{},infos:{
    our:{id:'our',owner:path} as TerminalInfo,
    other:{id:'other',owner:'/elsewhere'} as TerminalInfo
  }})
  await useApp.getState().openRepo(path)
  calls.length=0
})
it('refuses to close if the desktop has new work, a different session or no longer authorizes it',async()=>{
  for (const change of [{sessions:['other']},{sessions:[]},{expires:1}]) {
    await mobileTab({...request('close'),...change})
    expect(open()).toBe(true)
  }
  reply.mockResolvedValueOnce(false)
  await mobileTab(request('close'))
  expect(open()).toBe(true)
  reply.mockImplementationOnce(async()=>{edit();return true})
  await mobileTab(request('close'))
  expect(open()).toBe(true)
  expect(calls.filter(([m])=>m==='terminalClose')).toEqual([])
  await mobileTab(request('inspect'))
  expect(reply).toHaveBeenLastCalledWith(expect.objectContaining({state:expect.objectContaining({open:true,edits:['draft.ts']})}))
})
it('closes only the explicitly reviewed sessions and reopens the project through the normal desktop path',async()=>{
  await mobileTab(request('close'))
  expect(open()).toBe(false)
  expect(calls.filter(([m])=>m==='terminalClose')).toEqual([['terminalClose','our']])
  expect(reply).toHaveBeenLastCalledWith({type:'result',id:'request',done:true})
  await useApp.getState().openRepo('/elsewhere')
  await mobileTab(request('open'))
  expect(calls).toContainEqual(['openRepo',path])
  expect(open()).toBe(true)
  expect(useApp.getState().activePath).toBe('/elsewhere')
})
it.each(['review','work-review','rebase','conflict'] as const)('leaves a %s in progress alone',async kind=>{
  useApp.setState(s=>({tabs:s.tabs.map(t=>({...t,center:{kind} as typeof t.center}))}))
  await mobileTab(request('close'))
  expect(open()).toBe(true)
  expect(reply).not.toHaveBeenCalledWith({type:'authorize',id:'request'})
})
