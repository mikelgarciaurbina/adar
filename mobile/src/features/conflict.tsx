import { FoldActions } from '../components/foldActions'
import { projectLabel } from './projectModel'
import { useMemo, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Check, ChevronLeft, ChevronRight, Ellipsis, FileText, PencilLine, RotateCcw, RotateCw } from '../components/icons'
import { nextConflictPath, type ChunkChoice, type Side } from '@adar/core/conflicts'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import { AccessNote, Banner, Button, Card, Denied, Dock, Empty, Hint, IconButton, Label, Scroll, Tag, Tap, TextBox, Title, fill, inset, row } from '../components/ui'
import { Code, parseCode } from '../components/code'
import { usePanel } from '../components/panels'
import { choose, confirm } from '../components/dialogs'
import { notify, permitted, useLink, useOnline, useRead } from '../connection/session'
import { here, put, selectProject, show, useNavigation } from '../stores/navigation'
import { usePreferences } from '../stores/preferences'
import { touch, useTheme } from '../theme'
import { decisions, foldRows, forInput, initial, observedFiles, parseFile, preview, resolutionKey, resolutionState, resultRows,
  selectVersion, sideRows, sideTitle, type Cursor, type Decisions, type ReadRow, type Resolution } from './conflictModel'
import { syntax } from './syntax'
import { Wait, baseName, copy, getWorkspace, git, join, short, useWorkspace } from './git'
import { operationMenu } from './operations'

export function Conflict({p,path}:{p:Project;path:string}) {
  const q = useWorkspace(p)
  const canRead = permitted(p,'files')
  const active=q.data?.status.conflicted.some(c=>c.path===path)
  const saved=useNavigation(s=>s.resolutions[resolutionKey(p.id,path)])
  const f = useRead(p.id,{kind:'conflicts',path},canRead && active===true)
  if (!canRead) return <><Title title={baseName(path)} /><Denied grant="files" /></>
  if (!q.data) return <Wait title={path} query={q} />
  if (!active) return <><Title title={baseName(path)} /><Empty title="This conflict is no longer pending"
    note={saved?.base?'The operation changed on the Mac. Your local edit is kept, unsaved.':'The state of the folder changed.'}>
    {saved?.base && !saved.base.binary && saved.whole!=='delete' &&
      <Button onPress={()=>copy(preview(saved.base!,saved).text??'')}>Copy local result</Button>}
    <Button onPress={()=>selectProject(p.id,'changes')}>View changes</Button>
  </Empty></>
  if (!f.data) return <Wait title={path} query={f} />
  return <Editor key={p.id+path} p={p} w={q.data} file={f.data} saved={saved}/>
}

function Lines({path,rows,size,go}:{path:string;rows:ReadRow[];size:number;go?:(region:number)=>void}) {
  const t=useTheme()
  const [shown,unfold]=useState<Record<number,number>>({})
  const styleFor=useMemo(()=>syntax(path,rows.map(r=>r.text),parseCode),[path,rows])
  const at=useMemo(()=>new Map(rows.map((r,i)=>[r,i])),[rows])
  if (!rows.length) return <Hint style={{paddingHorizontal:12}}>No lines</Hint>
  return foldRows(rows,shown).map(r=>{
    if ('fold' in r) return <Tap key={'fold'+r.fold} style={{minHeight:touch,justifyContent:'center',paddingHorizontal:12,backgroundColor:t.hover}}
      onPress={()=>unfold(old=>({...old,[r.fold]:(old[r.fold]??0)+100}))}>
      <Hint>{r.hidden+' more lines · Show'}</Hint>
    </Tap>
    const i=at.get(r)!
    if (r.open) return <View key={i} style={{gap:6,paddingHorizontal:12,paddingVertical:10,backgroundColor:t.warn+'16'}}>
      <View style={[row,{justifyContent:'space-between'}]}>
        <Tag color={t.warn}>Not resolved</Tag>
        {go && <Button small onPress={()=>go(r.chunk!)}>{'Go to conflict '+(r.chunk!+1)}</Button>}
      </View>
      {!go && <Hint>Choose a version, use both or write the result here.</Hint>}
    </View>
    if (r.empty) return <Hint key={i} style={{paddingHorizontal:12,paddingVertical:4}}>No lines</Hint>
    return <View key={i} style={[row,{alignItems:'flex-start',paddingLeft:4,paddingRight:10}]}>
      <Hint mono size={size-1} style={{width:44,textAlign:'right'}} importantForAccessibility="no" accessibilityElementsHidden>{r.line??''}</Hint>
      <Label mono size={size} selectable style={fill}><Code value={r.text} index={i} styleFor={styleFor}/></Label>
    </View>
  })
}

function ResultText({code,full,value,editable,focus,cursor,onChange,onCursor}:{
  code:number;full:boolean;value:string;editable:boolean;focus:boolean;cursor?:Cursor
  onChange:(value:string)=>void;onCursor:(cursor:Cursor)=>void
}) {
  const {h}=usePanel()
  // Supply an initial selection only. Controlling it on each keystroke can
  // move the IME's composition range while typing or dictating.
  const [restore,clear]=useState(cursor)
  return <TextBox multiline mono accessibilityLabel="Editable result of the conflict" editable={editable}
    autoFocus={focus && !cursor} placeholder="Write how it should end up"
    style={{fontSize:code,minHeight:116,maxHeight:full?h*.72:h*.45,borderRadius:0}}
    value={value} selection={restore} onChangeText={onChange}
    onSelectionChange={e=>{
      const s=e.nativeEvent.selection
      if (restore) clear(undefined)
      onCursor(s)
    }}/>
}

function Editor({p,w,file,saved}:{p:Project;w:Workspace;file:Data['conflicts'];saved?:Resolution}) {
  const t = useTheme()
  const online = useOnline()
  const {width,scale,h} = usePanel()
  const sideBySide = width/scale>=680
  const code = usePreferences(s=>s.code)
  const state=saved??initial
  const key=resolutionKey(p.id,file.path)
  const {base,operation,stale}=resolutionState(w,file,saved)
  const past=saved?.undo??[]
  const next=saved?.redo??[]
  const [busy,working] = useState(false)
  const typed=useRef(0)
  const order=useRef(w.status.conflicted.map(c=>c.path))
  const epoch=useLink(s=>s.epoch)
  const {index,choices,manual,whole,regions} = state
  const parsed=useMemo(()=>parseFile(base),[base])
  const model=useMemo(()=>preview(base,state,parsed),[parsed,index,choices,manual,whole,regions])
  const {chunks,pending,text,choiceOnly,markers,region,first} = model
  const chunk = chunks[index]
  const mayWrite = permitted(p,'git','edit','files') && !base.symlink
  const full=!!saved?.full
  const inRegion=!full && region!=null && !choiceOnly
  const entry=inRegion?region:forInput(text??'')
  const undecided=(i:number)=>pending.some(c=>c.index===i) && regions?.[i]==null
  const unread=inRegion && undecided(index)
  // Marks left in a text written by hand can only be removed by hand.
  const marked=inRegion ? !unread && pending.some(c=>c.index===index) : markers && !pending.some(c=>undecided(c.index))
  const writing=!!saved?.writing || marked
  const shown=unread?'':entry
  // The whole file is edited once every region has its text. Before that Git's
  // own marks would be part of what is edited.
  const editable=whole!=='delete' && !choiceOnly && (inRegion || !pending.length || manual!=null)
  const part=full || choiceOnly || !chunk ? undefined : index
  const versions=useMemo(()=>({ours:sideRows(base,parsed,'ours',part),theirs:sideRows(base,parsed,'theirs',part)}),[base,parsed,part])
  const result=useMemo(()=>resultRows(base,state,parsed,inRegion?index:undefined),[base,parsed,inRegion,index,choices,manual,whole,regions])
  function persist(value:Resolution|undefined) {
    if (epoch===useLink.getState().epoch) put('resolutions',key,value)
  }
  function change(update:Decisions,checkpoint=true,typing=false) {
    if (!typing) typed.current=0
    const history=checkpoint?[...past.slice(-15),decisions(state)]:past
    persist({base,operation,full,...update,undo:history,redo:[],cursor:typing?saved?.cursor:undefined,writing:typing})
  }
  function undo(redo=false) {
    const target=(redo?next:past).at(-1)
    if (!target || busy) return
    typed.current=0
    const undo=redo?[...past,decisions(state)]:past.slice(0,-1)
    const future=redo?next.slice(0,-1):[...next,decisions(state)]
    persist({base,operation,full:target.manual!=null || full,...target,undo,redo:future,writing:saved?.writing})
  }
  function move(i:number) {
    typed.current=0
    persist({...saved,...state,base,operation,full:false,index:i,cursor:undefined,writing:false})
  }
  function write(on:boolean) {
    typed.current=0
    persist({...saved,...state,base,operation,cursor:undefined,writing:on})
  }
  function toggle() {
    typed.current=0
    persist({...saved,...state,base,operation,full:!full,cursor:undefined,writing:false})
  }
  function edit(value:string) {
    const entry=shown
    const now=Date.now()
    const checkpoint=now-typed.current>900 || Math.abs(value.length-entry.length)>1 || value.endsWith('\n')!==entry.endsWith('\n')
    if (checkpoint) typed.current=now
    const edits={...regions,[index]:value}
    // Nothing written in a region nobody has decided leaves it undecided.
    // "Leave this conflict empty" says that it stays without lines.
    if (!value && choices[index]==null) delete edits[index]
    change(inRegion?{index,choices,regions:edits}:{index,choices,regions,manual:value},checkpoint,true)
  }
  function cursor(s:Cursor) {
    const current=useNavigation.getState().resolutions[key]
    if (current && current.index===index && (current.cursor?.start!==s.start || current.cursor.end!==s.end))
      persist({...current,cursor:{start:s.start,end:s.end}})
  }
  async function select(side:ChunkChoice|'delete') {
    if (!mayWrite || busy) return
    const all=choiceOnly || !chunk || full || side==='delete'
    const replaces=manual!=null || (all?Object.keys(regions??{}).length>0:regions?.[index]!=null)
    if (replaces && !await confirm('Replace the manual edit',all?'The result of the whole file will change.':'The result of this conflict will change.','Replace',true)) return
    if (all) {
      if (side!=='ours' && side!=='theirs' && side!=='delete') return
      change({index,choices,regions,whole:side==='delete'||base[side]==null?'delete':side})
    } else change(selectVersion(state,side))
  }
  const rebase = w.state==='rebase' || w.state==='rebase-interactive'
  const version = (side:Side) => stale || w.state==='revert' ? undefined : side==='ours'?w.head.sha:w.step?.sha
  const name = (side:Side) => join(rebase && (side==='ours'?'Base':'Commit'),
    sideTitle(side==='ours'?base.oursLabel:base.theirsLabel,version(side)))
  function pane(side:Side) {
    const ink = side==='ours'?t.accent:t.good
    const label=name(side)
    const source = base[side]
    const chosen = manual==null && (whole ? whole===side || (whole==='delete' && source==null):chunk && regions?.[index]==null && choices[index]===side)
    const sha=version(side)
    const action=chosen?'Chosen':source==null?'Delete':full?'Use file':'Use'
    return <Card style={[sideBySide && fill,{alignSelf:'stretch',backgroundColor:ink+'0c'}]}>
      <View style={[row,{padding:9,gap:5,backgroundColor:ink+'12'}]}>
        <View style={fill}>
          <Label color={ink} mono size={13}>{label}</Label>
          {!!sha && <Hint mono size={11}>{short(sha)}</Hint>}
        </View>
        <Button small icon={chosen?Check:undefined} label={join(action,label)} onPress={()=>select(side)} disabled={!mayWrite || busy}>
          {action}
        </Button>
      </View>
      <View style={{maxHeight:full?h*.55:h*.25}}>
        <ScrollView key={String(full)+index} nestedScrollEnabled contentContainerStyle={{paddingVertical:9}}>
          {source===null || base.nonUtf8 || base.binary ? <Hint style={{paddingHorizontal:12}}>
            {source===null?'File not there':base.nonUtf8?'Text in another encoding':'Binary content'}
          </Hint> : <Lines path={base.path} rows={versions[side]} size={code}/>}
        </ScrollView>
      </View>
    </Card>
  }
  async function more() {
    const opt = await choose('Versions of '+baseName(base.path),[
      {label:full?'Go to conflict':'View whole file',value:'full'},
      {label:'View common ancestor',value:'base',disabled:base.base==null || base.binary},
      {label:'Leave this conflict empty',value:'none',disabled:!mayWrite || !chunk || full || choiceOnly},
      {label:'Delete the file',value:'delete',danger:true,disabled:!mayWrite},
      {label:'Back to the initial result',value:'initial',disabled:!mayWrite},
      {label:'View operation in progress',value:'operation',disabled:w.state==='none'}
    ],base.path)
    if (opt==='full') toggle()
    if (opt==='base') await confirm('Common ancestor',base.base ?? '','Close')
    if (opt==='initial') change(initial)
    if (opt==='delete' || opt==='none') return select(opt)
    if (opt==='operation') return operationMenu(p,w)
  }
  async function save() {
    if (!model.valid || busy || stale || !mayWrite || !online) return
    const path = base.path
    const note = join(projectLabel(p),path)+'\n'+(whole==='delete'?'The file will be deleted on the Mac.':
      whole?'Whole file from '+name(whole):'The reviewed result will be saved and staged.')+
      (w.state!=='none'?'\nThe rest of the operation stays pending.':'')
    const page=here()
    if (!await confirm('Mark as resolved',note,'Save',whole==='delete') || page!==here()) return
    working(true)
    try {
      await git(p,w,{kind:'resolve',path,version:base.version,resolution:whole ?? 'content',content:whole?undefined:text ?? ''},{quiet:true})
      if (epoch!==useLink.getState().epoch) return
      persist(undefined)
      put('conflicts',p.id,observedFiles(w,useNavigation.getState().conflicts[p.id],path))
      const live=await getWorkspace(p)
      if (here()!==page || epoch!==useLink.getState().epoch) return
      const next = nextConflictPath(order.current,path,live.status.conflicted.map(c=>c.path))
      if (next) show({kind:'conflict',path:next},p.id,'changes',true)
      else {
        selectProject(p.id,'changes')
        if (live.state==='none') notify('Conflicts resolved.')
      }
    } finally { working(false) }
  }
  const other=pending.find(c=>c.index>index) ?? pending[0]
  return <>
    <Title title={baseName(base.path)} subtitle={join(chunk && !full && 'Conflict '+(index+1)+' of '+chunks.length,projectLabel(p))} end={
      <View style={[row,{gap:0}]}>
        <IconButton label={full?'Go to conflict':'View whole file'} icon={FileText} selected={full} onPress={toggle} />
        <IconButton label="More conflict options" icon={Ellipsis} onPress={more} />
      </View>} />
    {stale && <Banner title="The file or the step changed on the Mac. Your result is kept, unsaved."
      action={<Button small onPress={async ()=>{
        if (!await confirm('Reload versions','This local edit will be lost.','Reload',true)) return
        persist(undefined)
      }}>Reload</Button>}/>}
    {!mayWrite && !base.symlink && <AccessNote grant={permitted(p,'git')?'edit':'git'}/> }
    <Scroll style={[inset,{paddingVertical:14,gap:12}]}>
      {stale && !base.binary && text!=null && <Button onPress={()=>copy(text)}>Copy local result</Button>}
      {base.symlink && <Banner title="Conflict in a link. Resolve it on the Mac." />}
      {base.merged===null && !base.symlink && <Banner title="The file is no longer in the folder. Choose one of the versions or confirm its deletion."/>}
      {chunks.length>1 && !full && <View style={row}>
        <IconButton label="Previous conflict" icon={ChevronLeft} onPress={()=>move(index-1)} disabled={!index} />
        <Hint style={fill}>{pending.length===1?'1 conflict left':pending.length+' conflicts left'}</Hint>
        <IconButton label="Next conflict" icon={ChevronRight} onPress={()=>move(index+1)} disabled={index>=chunks.length-1} />
      </View>}
      <View style={{flexDirection:sideBySide?'row':'column',gap:12}}>
        {pane('ours')}{pane('theirs')}
      </View>
      {!choiceOnly && !full && chunk && <Button disabled={!mayWrite || busy} onPress={async ()=>{
        const order = await choose('Use both versions',[
          {label:name('ours')+' first',value:'both-ours-first'},{label:name('theirs')+' first',value:'both-theirs-first'}
        ] as const)
        if (order) await select(order)
      }}>Use both versions…</Button>}
      <Card>
        <View style={[row,{paddingLeft:12,paddingRight:4,gap:0}]}>
          <View style={fill}>
            <Label medium>Result</Label>
            {inRegion && <Hint size={12}>{join('Conflict '+(index+1),pending.every(c=>c.index>=index) && 'line '+first)}</Hint>}
            {!inRegion && !choiceOnly && <Hint size={12}>Whole file</Hint>}
          </View>
          {mayWrite && editable && !marked && <Button small variant="quiet" icon={writing?Check:PencilLine} disabled={busy}
            label={writing?'Stop editing the result':'Edit the result by hand'} onPress={()=>write(!writing)}>{writing?'Done':'Edit'}</Button>}
          <IconButton label="Undo" icon={RotateCcw} onPress={()=>undo()} disabled={!past.length || busy}/>
          <IconButton label="Redo" icon={RotateCw} onPress={()=>undo(true)} disabled={!next.length || busy}/>
        </View>
        {whole==='delete' || choiceOnly ? <Hint style={{padding:12}}>{whole==='delete'?'Delete file':whole?name(whole):'Choose a version'}</Hint> :
          writing && editable ? <ResultText key={base.version+':'+index+':'+inRegion} code={code} full={!inRegion}
            editable={mayWrite && !busy} focus={!!saved?.writing} value={shown} onChange={edit} cursor={saved?.cursor} onCursor={cursor}/> :
          <ScrollView key={'read'+index+inRegion} nestedScrollEnabled style={{maxHeight:inRegion?h*.45:h*.72}} contentContainerStyle={{paddingVertical:9}}>
            <Lines path={base.path} rows={result} size={code} go={inRegion?undefined:move}/>
          </ScrollView>}
      </Card>
      {markers && (!pending.length || regions?.[index]!=null && pending.some(c=>c.index===index)) &&
        <Banner title="Remove every conflict marker before saving." />}
    </Scroll>
    <FoldActions extra={mayWrite && <>
      {(['ours','theirs'] as const).map(side=><Button key={side} style={{margin:9}} onPress={()=>select(side)}>
        {(base[side]==null?'Delete as in ':'Use ')+name(side)}
      </Button>)}
      <Button style={{margin:9}} variant="quiet" icon={RotateCcw} onPress={()=>undo()} disabled={!past.length}>Undo</Button>
    </>}>
    {mayWrite && <Dock>
      {other && other.index!==index && !full ? <Button style={fill} variant="main" onPress={()=>move(other.index)}>Next conflict left</Button> :
        <Button style={fill} variant={whole==='delete'?'danger':'main'} busy={busy} onPress={save}
          disabled={!model.valid || !online || stale}>{whole==='delete'?'Delete and mark resolved':'Save and mark resolved'}</Button>}
    </Dock>}
    </FoldActions>
  </>
}
