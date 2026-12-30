import { useEffect, useMemo, useState } from 'react'
import { FlatList, View } from 'react-native'
import { Archive, ChevronDown, ChevronLeft, Cloud, Ellipsis, Folder, FolderGit2, GitBranch, GitBranchPlus, History, Plus, Tag } from '../components/icons'
import type { Project, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Bar, Button, Card, Dot, Empty, Find, Hint, IconButton, Label, Row, Scroll, Section, Tag as Badge, Tap, Title, Toggle, age, fill, inset, row } from '../components/ui'
import { choose } from '../components/dialogs'
import { permitted, useOnline, useRead } from '../connection/session'
import { pop, selectProject, show, useFilter, useNavigation, type RefSection } from '../stores/navigation'
import { hue, useTheme } from '../theme'
import { stashTitle } from './stashModel'
import { DiffRows, Wait, askName, confirmGit, join, newBranch, newTag, openCommit, short, stashChanges, useWorkspace, type Ref } from './git'
import { refDescription, refMenu, stashMenu, worktreeTitle, type Stash } from './refActions'
import { filterGraph } from './graph'
import { historyPages, laneColours, tipColours } from './graphModel'
import { useHistory } from './history'
import { Cleanup } from './cleanup'
import { Trees } from './worktrees'
import { Remotes } from './remotes'
import { projectLabel } from './projects'

interface Props { p:Project; section?:RefSection; embedded?:boolean; from?:string; branch?:string }
export function References(props:Props) {
  const {p,section,from,branch} = props
  const q = useWorkspace(p)
  if (p.plain) return <Empty title="Esta carpeta aún no usa Git" />
  if (!q.data) return <Wait title="Ramas" query={q} />
  const w = q.data
  switch (section) {
    case 'worktrees': return <Trees p={p} w={w} from={from} branch={branch} />
    case 'cleanup': return <Cleanup p={p} w={w} />
    case 'tags': case 'remotes': case 'modules': return <Remotes p={p} w={w} mode={section} />
    case 'stashes': return <Stashes p={p} w={w} />
    default: return <Branches p={p} w={w} embedded={props.embedded} />
  }
}
function StashContents({p,w,s,restore,setRestore}:{p:Project;w:Workspace;s:Stash;restore:boolean;setRestore:(v:boolean)=>void}) {
  const {sha,index}=s
  const q=useRead(p.id,{kind:'stash',sha,index})
  const online=useOnline()
  const enabled=online && !!q.data && w.state==='none' && !w.status.conflicted.length && permitted(p,'git')
  const kept=!!w.status.staged.length
  const files=q.data?.files??[]
  const note=kept?'Ya hay cambios preparados. Se conservarán y el stash se aplicará sin preparar.':
    restore?'Se intentará restaurar también lo que estaba preparado.':'Se aplicará sin preparar los cambios.'
  const apply=(pop:boolean)=>confirmGit(p,w,{kind:'applyStash',index,sha,pop,restoreIndex:restore&&!kept},
    pop?'Aplicar y retirar':'Aplicar stash',join(stashTitle(s),short(sha),s.ref)+'\n'+note+
      (pop?'\nSe retirará si todo se recupera. Si falta una versión preparada, conservaremos la entrada.':''),pop)
  return <>
    <Card>
      {!q.data ? <Wait query={q}/> : <>
        <DiffRows p={p} files={files.slice(0,6)} target={f=>({kind:'stash',index,sha,path:f.path})} />
        {files.length>6 && <Button variant="link" onPress={()=>openCommit(p,sha,false,index)}>Ver los {files.length} archivos</Button>}
        {!files.length && <Hint style={inset}>No hay diferencias visibles con el commit de origen.</Hint>}
      </>}
      <View style={[row,{padding:12}]}>
        <Button style={fill} disabled={!enabled} onPress={()=>apply(false)}>Aplicar</Button>
        <Button style={fill} disabled={!enabled || !permitted(p,'edit')} onPress={()=>apply(true)}>Aplicar y retirar</Button>
      </View>
    </Card>
    {kept?<Hint style={[inset,{paddingVertical:12}]}>{note}</Hint>:
      <Toggle title="Recuperar también lo preparado" note="Vuelve a dejar el índice como estaba" value={restore} change={setRestore}/>}
  </>
}
function Stashes({p,w}:{p:Project;w:Workspace}) {
  const [text,set] = useFilter(p.id+'.stash')
  const [picked,expand]=useFilter(p.id+'.expandedStash')
  const [keep,toggle]=useFilter(p.id+'.keepStash','yes')
  const t = useTheme()
  const online=useOnline()
  const entries=w.refs.stashes.filter(s=>(s.message+' '+s.branch).toLowerCase().includes(text.toLowerCase()))
  const selected=entries.find(s=>s.sha===picked)??entries[0]
  useEffect(()=>{
    // A Mac stash may arrive while a confirmation is open. Keep the
    // selected entry expanded as its reflog position changes.
    if (!picked && selected) expand(selected.sha)
  },[picked,selected?.sha])
  return <>
    <Title title="Stashes" subtitle={projectLabel(p)} end={<IconButton label="Guardar en stash" icon={Plus}
      disabled={!permitted(p,'git') || !online || w.state!=='none' || !(w.status.staged.length || w.status.unstaged.length)} onPress={()=>stashChanges(p,w)} />} />
    {(!text && w.refs.stashes.length<4)?null:<Bar><Find value={text} set={set} placeholder="Buscar por mensaje o rama" /></Bar>}
    <FlatList style={[fill,{width:'100%',maxWidth:760,alignSelf:'center'}]} data={entries} keyboardShouldPersistTaps="handled"
      keyExtractor={s=>s.ref+'/'+s.sha}
      ListHeaderComponent={entries.length?<Section title={pluralize(entries.length,'guardado')}/>:undefined}
      renderItem={({item:s})=>
        <View style={[inset,{marginBottom:10}]}>
          <View style={[row,{gap:0,backgroundColor:t.panel,borderRadius:12}]}>
            <View style={fill}><Row title={stashTitle(s)} expanded={s===selected} style={s===selected && {backgroundColor:t.selected}} end={false}
              note={join(age(s.date),'sobre '+short(s.baseSha),s.branch)} lines={2}
              onPress={()=>s===selected?openCommit(p,s.sha,false,s.index):expand(s.sha)}/></View>
            <IconButton icon={Ellipsis} color={t.mid} label={'Acciones de '+s.ref} onPress={()=>stashMenu(p,w,s)}/>
          </View>
          {s===selected && <StashContents p={p} w={w} s={s} restore={keep==='yes'} setRestore={v=>toggle(v?'yes':'no')}/>}
        </View>}
      ListEmptyComponent={<Empty title={text?'Sin coincidencias':'No hay cambios guardados en stash'} />} />
  </>
}
function Branches({p,w,embedded}:{p:Project;w:Workspace;embedded?:boolean}) {
  const t = useTheme()
  const trees = useRead(p.id,{kind:'worktrees'})
  const deleted=useNavigation(s=>s.deletedBranch[p.id])
  const online=useOnline()
  const [filter,set] = useFilter(p.id+'.branches')
  const [folders,group] = useFilter(p.id+'.folders')
  const [expanded,toggle] = useState<Set<string>>(new Set())
  // Only what the graph has already read: this list asks for nothing else.
  const log = useHistory(p.id,{history:w.history},false)
  const colours = useMemo(()=>tipColours(historyPages(log.data?.pages??[]),w),[log.data,w])
  const {lanes} = laneColours(t,p.color,colours.get(w.head.sha??''))
  const dot = (r:Ref) => {
    if (r.isHead) return hue(t,p.color)
    const lane = colours.get(r.sha)
    return lane===undefined ? t.dim : lanes[lane%lanes.length]
  }
  const test = (s:string) => s.toLowerCase().includes(filter.trim().toLowerCase())
  const allowed = permitted(p,'git')
  const local = w.refs.branches.filter(r=>test(r.name))
  const remote = w.refs.remotes.filter(r=>!r.isSymbolic && test(r.name))
  const tags = w.refs.tags.filter(r=>test(r.name))
  const results=local.length+remote.length+tags.length
  const open = (section:RefSection)=>show({kind:'refs',section},p.id)
  async function options() {
    const action = await choose('Ramas y referencias',[
      {label:'Crear rama',value:'new',disabled:!allowed,icon:GitBranchPlus},
      {label:folders?'Ver lista plana':'Agrupar por carpetas',value:'group',icon:Folder},
      {label:'Limpiar ramas…',value:'cleanup',disabled:!allowed},
      {label:'Nunca limpiar…',value:'keep',note:w.keptBranches.join(', ') || 'Añadir regla',disabled:!allowed},
      {label:'Reflog y recuperación',value:'rescue',icon:History},
      {label:'Crear tag en HEAD',value:'tag',disabled:!allowed || !w.head.sha,icon:Tag},
      {label:'Guardar en stash',value:'stash',disabled:!allowed,icon:Archive},
      {label:'Fetch',value:'fetch',disabled:!allowed || !w.remotes.length,icon:Cloud},
      {label:'Ver cambios',value:'changes'}
    ],projectLabel(p))
    switch(action) {
      case 'new': return newBranch(p,w)
      case 'group': return group(folders?'':'yes')
      case 'cleanup': return open('cleanup')
      case 'rescue': return show({kind:'rescue'},p.id)
      case 'tag': return newTag(p,w,w.head.sha!)
      case 'stash': return stashChanges(p,w)
      case 'fetch': return show({kind:'sync',mode:'fetch'},p.id)
      case 'changes': return selectProject(p.id,'changes')
      case 'keep': {
        const rule = await choose('Nunca limpiar',[
          {label:'Añadir un nombre o patrón',value:''},
          ...w.keptBranches.map(r=>({label:r,value:r,note:'Toca para retirar la regla'}))
        ])
        if (rule===null) return
        const pattern = rule || await askName('Nunca limpiar','Por ejemplo, release/*','',{mono:true})
        if (pattern) return confirmGit(p,w,{kind:'keep',branch:pattern,keep:!rule},rule?'Retirar regla':'Guardar regla',pattern,!!rule)
      }
    }
  }
  type Item = {id:string;header:string;menu?:boolean}|{id:string;r:Ref}|{id:string;folder:string;count:number}
  const entries:Item[] = []
  function add(list:Ref[],header:string,menu=false) {
    if (!list.length && !menu) return
    entries.push({id:header,header:header+' · '+list.length,menu})
    const groups = new Map<string,Ref[]>()
    for (const r of list) {
      const prefix = folders && !filter && r.name.includes('/') ? r.name.slice(0,r.name.lastIndexOf('/')+1) : ''
      const found = groups.get(prefix)
      if (!found) groups.set(prefix,[r]); else found.push(r)
    }
    for (const [prefix,rs] of groups) {
      if (prefix) {
        const id=header+prefix
        entries.push({id,folder:prefix,count:rs.length})
        if (!expanded.has(id)) continue
      }
      for (const r of rs) entries.push({id:r.fullName,r})
    }
  }
  add(local,'Locales',true)
  add(remote,'Remotas')
  if (filter) add(tags,'Tags')
  return <>
    <Bar style={{gap:3,paddingLeft:embedded?12:2,paddingRight:4}}>
      {!embedded && <IconButton icon={ChevronLeft} label="Volver" onPress={pop} />}
      <Find value={filter} set={set} placeholder="Buscar rama o tag" />
      <IconButton icon={GitBranchPlus} label="Crear rama" disabled={!allowed} onPress={()=>newBranch(p,w)} />
    </Bar>
    <FlatList style={fill} data={entries} keyboardShouldPersistTaps="handled" keyExtractor={item=>item.id}
      ListHeaderComponent={deleted && !w.refs.branches.some(r=>r.name===deleted.branch)?
        <Row title={'Restaurar '+deleted.branch} note={short(deleted.sha)+' · Solo en el Mac'}
          disabled={!allowed||!online} color={t.accent} onPress={()=>confirmGit(p,w,{kind:'branch',name:deleted.branch,from:deleted.sha,checkout:false},
            'Restaurar rama local',deleted.branch+' · '+deleted.sha+'\nSe creará en el mismo commit, sin configurar el seguimiento.')}/>:undefined}
      renderItem={({item})=>{
        if ('header' in item) return <Section title={item.header}
          end={item.menu && <IconButton label="Acciones de ramas" icon={Ellipsis} onPress={options} />} />
        if ('folder' in item) return <Row icon={Folder} title={item.folder} note={pluralize(item.count,'rama')} expanded={expanded.has(item.id)}
          end={expanded.has(item.id)?<ChevronDown size={18} color={t.dim}/>:undefined} onPress={()=>{
          const next = new Set(expanded)
          if (next.has(item.id)) next.delete(item.id); else next.add(item.id)
          toggle(next)
        }} />
        const {r} = item
        const diff = join(!!r.ahead && '↑'+r.ahead,!!r.behind && '↓'+r.behind)
        return <Tap style={[row,inset,{minHeight:50,paddingVertical:8}]} onPress={()=>refMenu(p,w,r,filterGraph)}
          label={r.name+' · '+refDescription(r)}>
          <Dot color={dot(r)} halo={r.isHead} hollow={!r.isHead} />
          <View style={[fill,{gap:2}]}>
            <Label mono strong={r.isHead} size={14} lines={2}>{r.name}</Label>
            {r.type==='branch' ? <Hint lines={1} size={12}>
              {r.worktree?'En uso · '+worktreeTitle(r.worktree):r.upstreamGone?'Upstream eliminado':r.upstream?'Sigue a '+r.upstream:r.isHead?'Rama actual':short(r.sha)}
            </Hint>:<Hint lines={1} mono size={12}>{short(r.sha)}</Hint>}
          </View>
          {r.worktree ? <Badge>worktree</Badge> : !!diff && <Hint color={t.accent}>{diff}</Hint>}
        </Tap>
      }}
      ListFooterComponent={filter ? <Hint style={[inset,{paddingVertical:16}]}>{pluralize(results,'resultado')}</Hint> : <>
        <Section title="Worktrees" end={<IconButton icon={Plus} label="Gestionar worktrees" onPress={()=>open('worktrees')} />} />
        {trees.data?.map(r=><Row key={r.project} icon={r.isCurrent?FolderGit2:Folder} title={r.name} color={r.isCurrent?t.accent:t.mid}
          note={r.isCurrent?'Esta carpeta':r.branch ?? short(r.sha)} onPress={()=>open('worktrees')} />)}
        <Row title="Tags" end={<Badge>{tags.length}</Badge>} onPress={()=>open('tags')} />
        <Row title="Stashes" end={<Badge>{w.refs.stashes.length}</Badge>} onPress={()=>open('stashes')} />
        <Row title="Remotos y submódulos" icon={Cloud} onPress={()=>open('remotes')} />
        <Row title="Limpiar ramas" icon={GitBranch} onPress={()=>open('cleanup')} />
        <Row title="Reflog y recuperación" icon={History} onPress={()=>show({kind:'rescue'},p.id)} />
      </>} />
  </>
}
