import { useState } from 'react'
import { pluralize } from '@adar/core/plural'
import { Keyboard, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { chooseImage, pictureLabel } from './attachment'
import { ArrowUp, Bot, Check, ChevronDown, ChevronUp, Clock, GitBranch, Keyboard as KeyboardIcon, Paperclip, Play, Plus, Square, SquareCheck, SquareTerminal, X } from '../components/icons'
import { acceptsImagePath, type MobileTerminal, type Project, type Snapshot, type Target } from '@adar/mobile-protocol'
import { MARKS } from '@adar/core/marks'
import { Banner, Bar, Button, Card, Denied, Dock, Dot, Empty, Hint, IconButton, Label, Line, Row, Scroll,
  Section, Tag, Tap, TextBox, Title, age, fill, inset, row, useLarge, type Icon } from '../components/ui'
import { LOCALE, due } from '../components/dates'
import { usePanel } from '../components/panels'
import { accessHelp } from '../connection/permissions'
import { launcherPlan } from './sessionModel'
import { choose, confirm, inform } from '../components/dialogs'
import { branch } from '../components/navigation'
import { notify, permitted, run, sessionName, sync, terminals, useLink, useOnline, useRead } from '../connection/session'
import { here, pop, put, selectProject, show, useFilter, useHeld, useNavigation } from '../stores/navigation'
import { Problem } from '../connection/transport'
import { agentKey, composerKey, composing, useBuffers, useText } from '../stores/buffers'
import { composerText, eligibleAgent, launchedAgent, offerMessage, trackAgentDraft } from '../stores/workMessages'
import type { WorkMessage } from './reviewModel'
import { useTheme } from '../theme'
import { pickProject, projectLabel } from './projects'
import { shortProject } from './projectModel'

import { CommitRow, FileName, Stats, join, short, useWorkspace } from './git'
import { observedFiles, state, type AgentState as State } from './turnModel'
const order: State[] = ['needs-you','working','finished','idle','unknown']
const names: Record<State,string> = {
  'needs-you': 'Needs an answer', working: 'Working', finished: 'Finished', idle: 'Idle', unknown: 'State unknown'
}
export const agentStatus=(s:MobileTerminal)=>names[state(s)]
export function agents(data: Snapshot) {
  return data.terminals.filter(s => s.agent).sort((a,b) => order.indexOf(state(a)) - order.indexOf(state(b)) || b.since - a.since)
}
export function AgentMark({ name, size = 24 }: { name: string; size?: number }) {
  const t = useTheme()
  const path = Object.hasOwn(MARKS,name) ? MARKS[name as keyof typeof MARKS] : null
  return path ? <Svg viewBox="0 0 24 24" width={size} height={size}>
    <Path d={path} fillRule="evenodd" fill={name === 'claude' ? t.hues[4] : name === 'gemini' ? t.info : t.text} />
  </Svg> : <Bot size={size} color={t.mid} />
}
const marks = new Map<string,Icon>()
// The same component each time, or a list would draw its icons again.
export function agentIcon(name:string):Icon {
  let icon = marks.get(name)
  if (!icon) marks.set(name,icon = ({ size }) => <AgentMark name={name} size={size} />)
  return icon
}

export function goAgent(s: MobileTerminal, line?: string,work?:WorkMessage) {
  const replace = here().detail?.kind === 'agent'
  if (line) {
    const data=useLink.getState().data
    const p=data?.projects.find(p=>p.id===s.project)
    const current=eligibleAgent(data?.terminals??[],s.project,agentKey(s))
    if (!p || !permitted(p,'agents','output','terminal','files') || !current || current.agent!==s.agent) {
      notify('The session or the access changed. Choose an available agent.')
      return
    }
    offerMessage(s,line,work)
  }
  show({ kind: 'agent', session: s.id, startedAt:s.startedAt, agentRun:s.agentRun },s.project,undefined,replace)
}
export function Agents({ data, selected }: { data: Snapshot; selected?: string }) {
  const t = useTheme()
  const sessions = agents(data)
  const { narrow } = usePanel()
  const large = useLarge()
  async function launch() {
    const p = await pickProject('Launch in…',data.projects)
    if (p) show({ kind:'launcher' },p.id)
  }
  if (!sessions.length) return <Empty icon={Bot} title="No active agents" note="When an agent needs an answer, it will show here.">
    <Button icon={Plus} onPress={launch}>Launch an agent</Button>
  </Empty>
  return <Scroll id="agents" style={{ paddingTop: 7 }}>
    {order.map(status => {
      const current = sessions.filter(s => state(s) === status)
      if (!current.length) return null
      const next = current[(current.findIndex(s => s.id === selected)+1) % current.length]
      return <View key={status}>
        <Section title={names[status]} style={{ gap:6,paddingLeft:12 }}
          end={status === 'needs-you' && <Button small onPress={() => goAgent(next)}>Next one waiting</Button>}>
          <Dot color={status === 'idle' || status === 'unknown' ? t.dim : t.accent} halo={status === 'needs-you'}
            hollow={status === 'idle'} working={status === 'working'} unknown={status === 'unknown'} />
        </Section>
        {current.map(s => {
          const p = data.projects.find(p => p.id === s.project)!
          const similarName = sessions.some(a => a.id !== s.id && a.project === s.project && a.agent === s.agent)
          const project = data.projects.some(other => other.name === p.name && other.id !== p.id) ? shortProject(p) : p.name
          const name = sessionName(s)
          const count = s.turn?.paths.length ?? 0
          return <Tap key={s.id} onPress={() => goAgent(s)} selected={s.id === selected}
            label={[name, name!==s.name && s.name, projectLabel(p), names[status], s.reopened && 'Terminal reopened', s.message].filter(Boolean).join(', ')}
            style={[row, inset, { minHeight: 62, paddingVertical: 9, gap:12 }]}>
            <AgentMark name={s.agent!} />
            <View style={[fill, { gap:3 }]}>
              <Label medium lines={2}>{name}</Label>
              <Hint lines={narrow ? 2 : 1}>{project + ' / '}<Hint mono size={12}>{branch(p)}</Hint>
                {similarName && ' · ' + s.name + ' ' + new Date(s.startedAt).toLocaleTimeString(LOCALE,{ hour:'2-digit', minute:'2-digit' })}</Hint>
              {s.reopened && <Hint color={t.info}>Terminal reopened</Hint>}
              {s.message ? <Label color={t.mid} lines={1} size={13}>{s.message}</Label> : !permitted(p,'output') && <Hint>State only</Hint>}
              {large && <Hint>{[age(s.since),count && count + (s.turn?.truncated ? '+' : '') + (count === 1 ? ' file' : ' files')].filter(Boolean).join(' · ')}</Hint>}
            </View>
            {!large && <View style={{ alignItems: 'flex-end', gap: 5 }}>
              <Hint>{age(s.since)}</Hint>
              {!!count && <Hint color={t.mid}>{count + (s.turn?.truncated ? '+' : '') + (count === 1 ? ' file' : ' files')}</Hint>}
            </View>}
          </Tap>
        })}
      </View>
    })}
    <View style={[inset,{ marginTop:14 }]}><Button icon={Plus} onPress={launch}>Launch an agent</Button></View>
  </Scroll>
}
export function Launcher({ p, shell, prompt, work }: { p: Project; shell?: boolean; prompt?: string; work?:WorkMessage }) {
  const [picked,set] = useHeld('launcher',shell ? '' : p.launchers.find(l => !!l.agent)?.id)
  const [busy, running] = useState(false)
  const { width,h } = usePanel()
  const online = useOnline()
  const t = useTheme()
  const { choice, name, reason } = launcherPlan(p,picked,!!prompt)
  async function launch() {
    if (reason || !name || busy || !online) return
    const page=here()
    if (!await confirm('Start ' + name, projectLabel(p) + '\nA new session will open on the Mac.' +
      (prompt ? ' Review the draft when the session is ready.\n\n'+composerText('',prompt).value : ''), 'Start') || page!==here()) return
    running(true)
    try {
      const result = await run(p.id,{ kind: 'openTerminal', launcher: choice?.id,
        cols: Math.max(50, Math.min(140, Math.floor(width / 8))), rows: Math.max(18,Math.min(56,Math.floor((h - 220)/16))) })
      if (!result.session) return
      await sync()
      if (here()!==page) return
      const data=useLink.getState().data
      const current=data?.terminals.find(t=>t.id===result.session && t.project===p.id && t.startedAt===result.startedAt)
      if (prompt && (!launchedAgent(current,result,choice?.agent) ||
        !permitted(data?.projects.find(q=>q.id===p.id),'agents','terminal','files','output'))) {
        pop()
        notify('The new session cannot be written to. The message is still in the private review.')
        return
      }
      if (!current) {
        notify('The Mac opened the session but it is no longer available. Check the terminals.',{project:p.id})
        return
      }
      put('lastSession',p.id,{id:current.id,startedAt:current.startedAt})
      selectProject(p.id,'terminal')
      if (choice?.agent) goAgent(current,prompt,work)
    } finally { running(false) }
  }
  return <>
    <Title title={shell ? 'New terminal' : 'Launch an agent'} subtitle={projectLabel(p)} />
    <Scroll>
      <Section title="New session on the Mac" />
      {(prompt?p.launchers.filter(l=>l.agent):[{ id:'',name:'Terminal',agent:null },...p.launchers]).map(l => <Tap key={l.id} radio selected={picked === l.id} onPress={() => set(l.id)}
        style={[row,inset,{ minHeight: 56 }]}>
        {l.agent ? <AgentMark name={l.agent} /> : <SquareTerminal size={22} color={t.mid} />}
        <Label style={fill} medium>{l.name}</Label>
        {l.id === picked && <Check size={18} color={t.accent} />}
      </Tap>)}
      <Hint style={[inset,{ marginTop: 18 }]}>Launchers use the programs, permissions and accounts set up on this Mac.</Hint>
      {!!reason && <Hint style={[inset,{ marginTop: 16 }]} color={t.warn}>{reason}</Hint>}
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} icon={Play} disabled={!!reason || !online} onPress={launch}>{name ? 'Start ' + name : 'Choose a launcher'}</Button></Dock>
  </>
}

function Excerpt({ p,s,target,entries }: { p:Project; s:MobileTerminal; target:Target; entries:Target[] }) {
  const t=useTheme()
  const file=useRead(p.id,{kind:'diff',target,context:3},permitted(p,'files'))
  const code=file.data?.hunks[0]?.lines.slice(0,9) ?? []
  const line=code.find(l=>l.type==='add')?.newLine ?? code[0]?.newLine
  if (!permitted(p,'files')) return <Hint style={inset}>Viewing the diff needs permission to read files.</Hint>
  return <View style={{backgroundColor:t.panel}}>
    <Bar>
      <Hint style={fill}>{target.kind==='staged'?'Staged now':'Unstaged now'}</Hint>
      <Button small onPress={()=>show({kind:'diff',target,entries},p.id)}>View diff</Button>
    </Bar>
    {code.map((l,i)=>{
      const color=l.type==='add'?t.good:l.type==='del'?t.bad:t.dim
      return <View key={i} style={[row,{gap:7,paddingVertical:2,backgroundColor:l.type==='context'?t.bg:color+'20'}]}>
        <Hint style={{width:42,textAlign:'right'}} mono color={color}>{l.newLine ?? l.oldLine}</Hint>
        <Label style={fill} color={l.type==='context'?t.text:color} mono size={13} lines={1}>
          {l.type==='add'?'+ ':l.type==='del'?'− ':'  '}{l.content}
        </Label>
      </View>
    })}
    {!!line && <Bar>
      <Hint style={fill} lines={2}>{'Reference to line '+line}</Hint>
      <Button small onPress={()=>goAgent(s,target.path+':'+line)}>Ask</Button>
    </Bar>}
    {file.isError && <Hint style={inset}>Could not load the excerpt.</Hint>}
  </View>
}
const hour=(at:number)=>new Date(at).toLocaleTimeString(LOCALE,{hour:'2-digit',minute:'2-digit'})
export function AgentInfo({ s,p,close }: { s: MobileTerminal; p: Project; close?: () => void }) {
  const t = useTheme()
  const w = useWorkspace(p)
  const turn=s.turn
  const {rows,entries,interrupted,others}=observedFiles(turn,w.data)
  const scope=['turn',p.id,s.id,s.startedAt,turn?.since].join('/')
  const [picked,expand]=useFilter(scope+'/file')
  const [selection,chooseFiles]=useFilter(scope+'/selected','[]')
  const saved:string[]=JSON.parse(selection)
  const selected=entries.map(e=>e.path).filter(path=>saved.includes(path))
  const preview=picked || entries[0]?.path
  const canCommit=permitted(p,'git') && !interrupted && !!entries.length
  const title=turn?'Changes during this turn':'Project activity'
  const started=turn && join(hour(turn.since)+' – '+(turn.until?hour(turn.until):'now'),turn.worktree && 'Worktree')
  function toggle(path:string) {
    chooseFiles(JSON.stringify(selected.includes(path)?selected.filter(v=>v!==path):[...selected,path]))
  }
  return <>
    <Title title={title} subtitle={join(sessionName(s),shortProject(p))} back={close ?? false} />
    <Scroll id={scope} style={{paddingTop:10}}>
      {s.state==='needs-you' && <Banner title={s.message || 'The agent is waiting for an answer in its terminal.'} color={t.accent}/>}
      <View style={[inset,{gap:6,paddingBottom:8}]}>
        <Label size={14} medium>{join(names[state(s)],started ?? age(s.since))}</Label>
        {!p.plain && <Hint>{turn?'Another session, or someone at the Mac, may also have changed these files. The diff shows them as they are now.':'No turn has been seen in this session yet.'}</Hint>}
        {!!turn?.partial && <Hint color={t.warn}>Only the part of the turn that Adar could see is shown.</Hint>}
        {!!turn?.truncated && <Hint color={t.warn}>There is more activity than fits in this summary.</Hint>}
      </View>
      {!!turn && !rows.length && <Row title="No changes seen" note="Files that were already modified before the turn only show if they change again."/>}
      {rows.map(({path,file,target,partial,conflict})=><View key={path}>
        <View style={[row,{gap:0,paddingRight:7}]}>
          <Row style={fill} title={file?<FileName file={file}/>:path} mono={!file}
            label={target?'View changes in '+path:'View '+path}
            note={conflict?'Conflicted':partial?'Partly staged':!target && w.data?'No pending changes':undefined}
            end={target && file?<View style={[row,{gap:6}]}><Stats file={file}/>{preview===path?<ChevronUp color={t.mid} size={16}/>:<ChevronDown color={t.mid} size={16}/>}</View>:undefined}
            expanded={target && file && !conflict?preview===path:undefined}
            onPress={()=>conflict?show({kind:'conflict',path},p.id):target?expand(preview===path?'-':path):show({kind:'history',path},p.id)} />
          {canCommit && !!target && <IconButton icon={selected.includes(path)?SquareCheck:Square} selected={selected.includes(path)}
            label={(selected.includes(path)?'Leave out of the commit: ':'Include in the commit: ')+path} onPress={()=>toggle(path)}/>}
        </View>
        {preview===path && target && <Excerpt p={p} s={s} target={target} entries={entries}/>}
        <Line/>
      </View>)}
      {!p.plain && <>
        {interrupted && <Banner title="Check Changes before committing. There is an operation in progress, a partly staged file or a different branch."/>}
        {!!others && <Hint style={[inset,{paddingVertical:12}]}>{others+(others===1?' pending file is':' pending files are')+' not from this turn.'}</Hint>}
        <Row icon={GitBranch} title={turn?.branch ?? branch(p)} mono note={join(turn?.head && 'Started at '+short(turn.head),
          turn?.moved && 'Now '+branch(p)) || undefined} end={<Tag>{p.ahead+' to push'}</Tag>}/>
        {!!turn && <Section title={'Commits of the turn · '+turn.commits.length}/>}
        {turn?.commits.map(c=><CommitRow key={c.sha} p={p} commit={c} note={hour(c.at)}/>)}
        {turn?.pushes.map((push,i)=><Row key={i} icon={ArrowUp} title={'Push to '+push.upstream} note={join(hour(push.at),pluralize(push.count,'commit'))}/>)}
        <Row title="View all the project’s changes" note={pluralize(p.changes,'file')} onPress={()=>selectProject(p.id,'changes')}/>
      </>}
      {!!s.reminders?.length && <Section title="Active reminders" />}
      {s.reminders?.map(r => <Row icon={Clock} key={r.id} title={r.next ? due(r.next) : 'Time not confirmed'}
        note={r.recurring ? 'Repeats' : 'Once'} />)}
      {!!s.reminders?.length && <Hint color={t.warn} style={inset}>{s.reminders.length === 1 ? 'Closing the terminal loses this reminder.' : 'Closing the terminal loses these reminders.'}</Hint>}
    </Scroll>
    {!p.plain && <Dock>
      <Button style={fill} onPress={() => show({kind:'work',session:agentKey(s)},p.id)}>Review</Button>
      <Button style={fill} variant="main" disabled={!canCommit || !selected.length}
        onPress={() => show({kind:'commitForm',paths:selected},p.id)}>{selected.length?'Commit · '+selected.length:'Commit'}</Button>
    </Dock>}
  </>
}

export function AgentComposer({ s,p,control,take,close,squeezed }: {
  squeezed: boolean;
  s: MobileTerminal; p: Project; control: boolean; take: () => void; close: () => void
}) {
  const t = useTheme()
  const online = useOnline()
  const key = agentKey(s)
  const [text,set] = useText(key)
  const [attachment,attach] = useText(key + '/attachment')
  const [file, name] = useText(key + '/filename')
  const [meta,describe] = useText(key+'/format')
  const busy=useBuffers(s=>!!s.preparing[key])
  const pendingDraft=useNavigation(state=>state.agentDrafts[composerKey(s)])
  const [reference,editReference]=useText(key+'/reference')
  const [editing,showReference]=useState(!!reference)
  // Through a PTY even a pasted newline can be interpreted as Enter. Show
  // the exact single-line input and wait for an explicit send in the terminal.
  const {value,problem}=composerText(text,reference)
  const session = { session: s.id, startedAt: s.startedAt, agentRun: s.agentRun ?? '' }
  const enabled = permitted(p,'agents','output','terminal')
  const images=acceptsImagePath(s.agent) && !p.groupSession
  const pending=s.pendingImages?.filter(f=>f.id!==attachment) ?? []
  const target = projectLabel(p) + '\n' + sessionName(s) + ' · ' + new Date(s.startedAt).toLocaleTimeString(LOCALE)
  function sameTarget() {
    const data=useLink.getState().data
    const t=data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    return !!t?.agentRun && t.agentRun===s.agentRun && t.agent===s.agent &&
      permitted(data?.projects.find(q=>q.id===p.id),'files','edit','agents','output')
  }
  function selectImage(id='',file='',detail='') { attach(id);name(file);describe(detail) }
  async function pick(current:()=>boolean) {
    if (!images || !sameTarget()) return
    const selection=await chooseImage((s.agent==='codex'?'Codex':'Claude Code')+' · '+target,()=>current() && sameTarget())
    if (!selection || !current() || !sameTarget()) return
    const result=await run(p.id,{kind:'attach',...session,file:selection.file,data:selection.data})
    if (result.session && current() && sameTarget()) selectImage(result.session,selection.file,selection.meta)
  }
  async function remove(current:()=>boolean,id=attachment) {
    await run(p.id,{kind:'removeAttachment',...session,id})
    if (current() && id===attachment) selectImage()
    await sync()
  }
  async function recover(current:()=>boolean) {
    const id=await choose('Screenshots not sent',pending.map(f=>({value:f.id,label:f.file,note:pictureLabel(f)})),target)
    const item=pending.find(f=>f.id===id)
    if (!item || !current() || !sameTarget()) return
    const action=await choose(item.file,[
      {label:'Add to the draft',value:'use'},
      {label:'Remove from the Mac',value:'remove',danger:true}
    ],target+'\n'+pictureLabel(item))
    if (!current() || !sameTarget()) return
    if (action==='remove') await remove(current,item.id)
    if (action==='use') selectImage(item.id,item.file,pictureLabel(item))
  }
  async function prepare(current:()=>boolean) {
    if (pendingDraft) return
    if (!enabled) {
      await inform('Permissions to write to the agent',<View style={[inset,{gap:10}]}>
        <Label medium>{target}</Label>
        <Label>{accessHelp(['agents','output','terminal'],p)}</Label>
      </View>,'Back to the draft')
      return
    }
    const epoch=terminals.lease(s.id)
    if (!control || !epoch) return take()
    if (problem || !value) return
    if (!await confirm('Prepare message',target + '\n\n' + value + (file ? '\nAttachment · ' + file : '') +
      '\n\nCheck the text in the terminal and press Enter to send it.', 'Prepare in the terminal')) return
    if (!current()) return
    if (terminals.lease(s.id)!==epoch) { notify('Control changed. Review the message again.'); return }
    const live=useLink.getState().data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    if (!live?.agent || !live.agentRun || live.agentRun!==s.agentRun || live.agent!==s.agent || live.request || live.state==='working' || live.state==='needs-you') {
      notify('The agent’s state changed. Check the terminal.'); return
    }
    try {
      const result = await run(p.id,{ kind:'agentDraft',...session,epoch,text:value,attachment:attachment || undefined },undefined,
        id=>trackAgentDraft(s,id,text,reference,attachment))
      const saved=useBuffers.getState().messages
      if (current() && !saved[key] && !saved[key+'/reference'] && !saved[key+'/attachment']) close()
      notify(result.message)
    } catch (e) {
      if (current() && e instanceof Problem && e.code==='ATTACHMENT_GONE') selectImage()
      throw e
    }
  }
  const blocked = s.state === 'needs-you' || s.state === 'working'
  return <View style={{ backgroundColor:t.panel, borderTopColor:t.edge, borderTopWidth:1 }}>
    <Bar panel style={squeezed?{display:'none'}:undefined}>
      <Bot size={19} color={t.accent} />
      <View style={fill}><Label medium size={14} lines={1}>{sessionName(s)}</Label><Hint lines={1}>{projectLabel(p)}</Hint></View>
      <IconButton icon={X} label="Keep the draft and go back to the terminal" onPress={close} />
    </Bar>
    <View style={[inset,{ gap:8, paddingVertical:9 },squeezed && {paddingHorizontal:6,paddingVertical:4}]}>
      <View style={squeezed?[row,{gap:5}]:{gap:8}}>
        {(editing || !!reference) && <TextBox multiline editable={!busy} onFocus={()=>showReference(true)} accessibilityLabel="Reference for the agent" style={squeezed?[fill,{maxHeight:64}]:{maxHeight:110}} value={reference} onChangeText={editReference}/>}
        <TextBox multiline editable={!busy} accessibilityLabel="Message for the agent" placeholder="Message for the agent" value={text} onChangeText={set}
          style={squeezed?[fill,{maxHeight:64}]:{minHeight:64,maxHeight:120}} />
        {squeezed && <IconButton icon={KeyboardIcon} label="Hide the keyboard and show options" onPress={()=>Keyboard.dismiss()}/>}
      </View>
      {!squeezed && !!file && <Row icon={Paperclip} title={file} note={join(meta,'On the Mac · not sent')} end={<IconButton icon={X} label="Remove attachment" onPress={()=>composing(key,remove)} disabled={busy || !online} />} />}
      {!squeezed && !file && !!pending.length && <Button small variant="link" disabled={!online || busy}
        onPress={()=>composing(key,recover)}>View screenshots not sent on the Mac · {pending.length}</Button>}
      {!squeezed && blocked && <Hint color={t.warn}>Wait for the turn to finish, or answer the request directly in the terminal.</Hint>}
      {!squeezed && !!problem && <Hint color={t.warn}>{problem}</Hint>}
      {!squeezed && pendingDraft && <Button small variant="link" onPress={()=>show({kind:'activityResult',receipt:pendingDraft.id})}>Check on the Mac whether it was prepared</Button>}
      <View style={[row,squeezed && {display:'none'}]}>
        {!file && images && <IconButton icon={Paperclip} label="Attach a screenshot from this device" onPress={()=>composing(key,pick)} disabled={!online || busy || !enabled || !permitted(p,'files','edit')} />}
        <Button style={fill} variant="main" busy={busy} onPress={()=>composing(key,prepare)} disabled={!online || enabled && (!value || !!problem || blocked || !!pendingDraft)}>{!enabled ? 'View permissions' : !control ? 'Take control' : 'Review message'}</Button>
      </View>
    </View>
  </View>
}
