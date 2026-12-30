import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FlatList, View } from 'react-native'
import { Canvas, Circle, DashPathEffect, Path, RoundedRect } from '@shopify/react-native-skia'
import { CheckCircle, ChevronLeft, ChevronRight, Cloud, GitBranch, ListFilter, LocateFixed, Tag, X } from '../components/icons'
import type { Project, Workspace } from '@adar/mobile-protocol'
import { stashKey, type DisplayRow } from '@adar/git-graph/display'
import { pluralize } from '@adar/core/plural'
import { Banner, Bar, Button, Dock, Dot, Empty, Failure, Find, Hint, IconButton, Label, Tap, age, fill, row } from '../components/ui'
import { choose } from '../components/dialogs'
import { usePanel } from '../components/panels'
import { usePreferences } from '../stores/preferences'
import { here, put, selectProject, show, useFilter, useNavigation } from '../stores/navigation'
import { notify, permitted } from '../connection/session'
import { hue, pillBackground, useTheme, type Theme } from '../theme'
import { night } from '../theme/palette'
import { Wait, allRefs, openCommit, pickRef, short, useWorkspace, type Commit, type Ref } from './git'
import { authorBadge, chunk, graphDescription, graphModel, graphSize, laneColours, linePath, historyPages, modes, referenceDescription, type LogMode, type GraphBlock } from './graphModel'
import { useHistory } from './history'
import { cherryPick } from './commitActions'
import { refMenu } from './refActions'

const paint = (t:Theme,list:string[],index:number) => index < 0 ? t.dim : list[index % list.length]

// `solid` fills the pill of the current branch with its project's colour.
export function RefPill({r,ink,solid,label}:{r:Ref;ink?:string;solid?:string;label?:string}) {
  const t = useTheme()
  const fg = solid ? t.ink : ink ?? t.accent
  const Glyph = r.type==='tag' ? Tag : r.type==='remote' ? Cloud : null
  return <View style={[row,{ gap:5, maxWidth:'100%', flexShrink:1, backgroundColor:solid ?? pillBackground(t,fg),
    borderColor:solid ?? fg + '55', borderWidth:1,borderRadius:6,paddingHorizontal:7,paddingVertical:2 }]}>
    {Glyph && <Glyph size={12} color={fg} />}
    <Label style={{flexShrink:1}} mono strong={!!solid} lines={label?2:undefined} size={12} color={fg}>{label ?? r.name}</Label>
  </View>
}

// One native surface per virtualized block keeps long, multi-lane graphs inexpensive.
const Lanes = memo(function Lanes({block,head,selected,t,lanes,step,first,count}:{
  block:GraphBlock;head:string|null;selected:string;t:Theme;lanes:string[];step:number;first:number;count:number
}) {
  const x = (lane:number) => 16 + (lane-first)*step
  const width = x(first+count-1)+16
  // Group paths by paint and skip invisible lanes. A 40-lane graph on a
  // five-lane phone otherwise allocates hundreds of invisible Skia nodes.
  const strokes = new Map<string,{ink:string;dashed:boolean;path:string}>()
  for (const {item,y,height} of block.cells) for(const edge of item.edges) {
    if (Math.max(edge.from,edge.to)<first || Math.min(edge.from,edge.to)>=first+count) continue
    const ink=paint(t,lanes,edge.color)
    const id=ink+(edge.dashed?'d':'s')
    const entry=strokes.get(id) ?? {ink,dashed:!!edge.dashed,path:''}
    entry.path+=linePath(edge,y,height,x)
    strokes.set(id,entry)
  }
  return <Canvas pointerEvents="none" style={{position:'absolute',top:0,left:0,width,height:block.height}}>
    {Array.from(strokes,([id,stroke]) =>
      <Path key={id} path={stroke.path} style="stroke" color={stroke.ink} strokeWidth={2}>
        {stroke.dashed && <DashPathEffect intervals={[4,3]} />}
      </Path>)}
    {block.cells.map(({item,y,height}) => {
      if (item.lane<first || item.lane>=first+count) return null
      const cy = y + height/2, cx = x(item.lane)
      const current = item.key === head
      const ink = paint(t,lanes,item.color)
      const radius = item.kind==='commit' && item.isMerge ? 5 : 6
      return <GroupNode key={item.key} cx={cx} cy={cy} ink={ink} radius={radius} item={item} t={t}
        current={current} active={item.key===selected} />
    })}
  </Canvas>
})
function GroupNode({cx,cy,ink,radius,item,t,current,active}:{
  cx:number;cy:number;ink:string;radius:number;item:DisplayRow;t:Theme;current:boolean;active:boolean
}) {
  if (item.kind==='stash') return <>
    <RoundedRect x={cx-7} y={cy-7} width={14} height={14} r={3} color={t.bg} />
    <RoundedRect x={cx-7} y={cy-7} width={14} height={14} r={3} style="stroke" strokeWidth={2} color={ink} />
    <Path path={`M${cx-3} ${cy} h6`} color={ink} style="stroke" strokeWidth={2} />
  </>
  return <>
    {current && <Circle cx={cx} cy={cy} r={13} color={ink + '38'} />}
    {active && <Circle cx={cx} cy={cy} r={11} style="stroke" strokeWidth={2} color={t.text} />}
    <Circle cx={cx} cy={cy} r={radius+1} color={t.bg} />
    <Circle cx={cx} cy={cy} r={radius} color={ink} style={current || (item.kind==='commit' && item.isMerge) ? 'fill':'stroke'} strokeWidth={2.2}>
      {item.kind==='wip' && <DashPathEffect intervals={[3,3]} />}
    </Circle>
  </>
}

export function Graph({p,selected,implicit}:{p:Project;selected?:string;implicit?:boolean}) {
  const q = useWorkspace(p)
  if (p.plain) return <Empty icon={GitBranch} title="Esta carpeta aún no usa Git">
    <Button onPress={() => show({kind:'newProject'},p.id)}>Opciones del proyecto</Button>
  </Empty>
  if (!q.data) return <Wait query={q} label="Leyendo las ramas…" />
  return <History key={p.id} p={p} w={q.data} selected={selected} implicit={implicit} />
}

const graphKey = (p:Project) => 'graph.'+p.id
export function filterGraph(p:Project,r:Ref,only:boolean) {
  put('graph',p.id,only?{sha:r.sha}:undefined)
  put('filters',graphKey(p)+'.scope',only ? 'only':'hide')
  put('filters',graphKey(p)+'.ref',r.fullName)
  put('filters',graphKey(p),'')
  selectProject(p.id,'graph')
}
function History({p,w,selected,implicit}:{p:Project;w:Workspace;selected?:string;implicit?:boolean}) {
  const key = graphKey(p)
  const t = useTheme()
  const { width, scale, h } = usePanel()
  const [text,setText] = useFilter(key)
  const [by,setBy] = useFilter(key+'.by','all')
  const [scope,setScope] = useFilter(key+'.scope')
  const [target,setTarget] = useFilter(key+'.ref')
  const [locate,setLocate] = useFilter('locate.'+p.id)
  const [zoom,setZoom] = useFilter(key+'.zoom')
  const [from,setFrom] = useFilter(key+'.from')
  const [seen,mark] = useFilter(key+'.seen')
  const [previous,setPrevious] = useFilter(key+'.previous')
  const selection = useNavigation(s => s.graph[p.id])
  const picked = selected ?? (selection?.stash!=null ? stashKey(selection.sha) : selection?.sha) ?? ''
  const [list,setList] = useState<Commit[] | null>(null)
  const [needle,search] = useState(text.trim())
  const limit = usePreferences(s => s.lanes)
  const mode = by as LogMode
  useEffect(() => {
    const timeout = setTimeout(() => search(text.trim()),350)
    return () => clearTimeout(timeout)
  },[text])
  const refs = useMemo(() => allRefs(w),[w])
  const ref = refs.find(r => r.fullName===target)
  const revisions = useMemo(() => {
    if (!target) return
    if (scope==='sha') return [target]
    if (!ref) return
    return scope==='only' ? [ref.sha] : [...new Set(refs.filter(r => r.fullName!==target).map(r => r.sha))]
  },[scope,target,refs,ref])
  const filtered = !!needle || !!revisions
  const invalid = !!revisions && (!revisions.length || revisions.length>128)
  const log = useHistory(p.id,{history:revisions ? undefined : w.history,search:needle ? {mode,text:needle} : undefined, revisions},!invalid)
  const commits = useMemo(() => historyPages(log.data?.pages ?? []),[log.data])
  const last = useRef<ReturnType<typeof graphModel> | null>(null)
  const model = useMemo(() => graphModel(commits,w,scale,filtered,!!needle,last.current?.page,{width,zoom:!!zoom,limit}),[commits,w,scale,filtered,needle,width,zoom,limit])
  const headColour = model.rows[model.index.get(w.head.sha ?? '') ?? -1]?.color
  const {lanes,inks} = useMemo(() => laneColours(t,p.color,headColour),[t,p.color,headColour])
  const old = model.index.get(previous) ?? -1
  const listRef = useRef<FlatList<GraphBlock>>(null)
  const positions = useNavigation.getState().positions
  const location = useRef(positions[key] ?? 0)
  const [height,setHeight] = useState(0)
  const revealed=useRef<string | undefined>(undefined)
  const stamp = [needle,scope,target,by].join('\0')
  const lastStamp = useRef(stamp)
  const matching = needle && by==='all' ? refs.filter(r => r.name.toLowerCase().includes(needle.toLowerCase())) : []
  const { step,count,left } = graphSize(model.maxLanes,width,!!zoom,limit)
  const beyond = Math.max(0,model.maxLanes-count)
  const lane = model.rows[model.index.get(picked) ?? -1]?.lane
  const first = Math.min(beyond,Math.max(0,Number(from || 0)))
  function jump(offset:number) {
    positions[key] = location.current = Math.max(0,offset)
    listRef.current?.scrollToOffset({offset:location.current,animated:false})
  }
  function clear() { setText(''); search(''); setTarget(''); setScope(''); setBy('all'); setFrom('') }
  function go(sha?:string|null) {
    clear()
    if (sha) {
      const d=here().detail
      if (d?.kind==='commit' || d?.kind==='diff') openCommit(p,sha,d.kind==='commit')
      else put('graph',p.id,{sha})
      setLocate(sha)
    } else jump(0)
  }
  useEffect(() => {
    if (implicit && !selection && !locate) return
    if (lane != null && (lane<first || lane>=first+count)) setFrom(String(Math.max(0,lane-Math.floor(count/2))))
  },[lane,count,picked,locate,implicit,selection])
  useEffect(() => {
    if (filtered || !commits[0] || !log.isSuccess) return
    const next = commits[0].sha
    if (seen!==next) { setPrevious(seen); mark(next) }
  },[filtered,commits,log.isSuccess])
  useLayoutEffect(() => {
    if (!log.data) return
    const previousModel = last.current
    last.current = model
    const changed = lastStamp.current!==stamp
    lastStamp.current = stamp
    if (locate) {
      if (filtered && scope!=='sha') { clear(); return }
      const y = model.offset(locate)
      if (y==null && (scope!=='sha' || target!==locate)) {
        setScope('sha'); setTarget(locate)
        return
      }
      setLocate('')
      requestAnimationFrame(() => jump((y ?? 0)-80))
      return
    }
    if (changed) jump(0)
    else if (!previousModel && location.current>0) requestAnimationFrame(() => jump(location.current))
    else if (previousModel && location.current>1) {
      const anchor = previousModel.anchor(location.current)
      const y = anchor && model.offset(anchor.key)
      if (anchor && y != null && Math.abs(y+anchor.inset-location.current)>1) jump(y+anchor.inset)
    }
  },[model,locate,log.data,stamp])
  useLayoutEffect(() => {
    if (!selected || implicit) { revealed.current=undefined; return }
    if (revealed.current===selected || !height || !model.index.has(selected) || locate) return
    const frame=requestAnimationFrame(()=>{
      revealed.current=selected
      const offset=model.reveal(selected,location.current,height)
      if (offset!==undefined) jump(offset)
    })
    return ()=>cancelAnimationFrame(frame)
  },[selected,model,height,locate,implicit])

  async function options() {
    const option = await choose('Filtrar el grafo',[
      {label:'Ramas, tags y stashes',value:'refs',icon:GitBranch},
      {label:'Aislar una rama o tag',value:'only'},
      {label:'Ocultar una rama o tag',value:'hide'},
      {label:zoom ? 'Reducir carriles':'Ampliar grafo',value:'zoom'},
      {label:'Seleccionar para cherry-pick',value:'pick',disabled:!permitted(p,'git') || w.state!=='none' || !!w.status.conflicted.length},
      {label:'Comparar con HEAD',value:'compare',disabled:!w.head.sha},
      ...Object.entries(modes).map(([m,title]) => ({label:'Buscar · '+title,value:m,checked:m===by,disabled:m==='content' && !permitted(p,'files')})),
      {label:'Mostrar todo',value:'clear'}
    ],ref ? ref.name : undefined)
    if (!option) return
    switch (option) {
      case 'refs': return show({kind:'refs'},p.id)
      case 'zoom': return setZoom(zoom ? '' : 'yes')
      case 'clear': return clear()
      case 'pick': return setList([])
      case 'compare': {
        const r = await pickRef('Comparar desde',refs)
        if (r) show({kind:'compare',from:r.sha,to:w.head.sha ?? undefined},p.id)
        return
      }
      case 'only': case 'hide': {
        const r = await pickRef(option==='only'?'Aislar':'Ocultar',refs)
        if (r) { setTarget(r.fullName); setScope(option) }
        return
      }
      default: setBy(option)
    }
  }
  const open = useCallback((r:DisplayRow) => {
    if (r.kind==='wip') return selectProject(p.id,'changes')
    if (r.kind==='stash') return openCommit(p,r.stash.sha,here().detail?.kind==='commit',r.stash.index)
    if (list) {
      const c = r.commit
      if (c.parents.length>1) { notify('Elige commits sin merge para cherry-pick.'); return }
      setList(list.some(x => x.sha===c.sha) ? list.filter(x => x.sha!==c.sha) : [...list,c])
      return
    }
    openCommit(p,r.key,here().detail?.kind==='commit')
  },[p,list])
  const openRef = useCallback(async (references:Ref[]) => {
    const r = references.length===1 ? references[0] : await pickRef('Referencias de este commit',references)
    if (r) return refMenu(p,w,r,filterGraph)
  },[p,w])
  // Keep the cell renderer stable through layout measurements, read
  // markers, typing a filter and query progress. Each cell has ten rows.
  const visible = useCallback(({item:b}:{item:GraphBlock}) => <View style={{height:b.height}}>
    {b.cells.map(({item:r,refs,height,label,inline}) => {
      const commit = r.kind==='commit' ? r.commit : undefined
      const current = r.key===w.head.sha
      const active = r.key===picked || !!list?.some(c=>c.sha===r.key)
      const ref = refs[0]
      const subject = r.kind==='commit' ? r.commit.subject : r.kind==='stash' ? r.stash.message :
        pluralize(model.changes,'archivo')+' sin commit'
      const at = commit?.authorDate ?? (r.kind==='stash'?r.stash.date:0)
      const date = at ? age(at) : ''
      const badge=commit && (width-left)/scale>=320 ? authorBadge(commit.authorName) : undefined
      const authorColour=t.hues[badge?.colour??0]
      const hidden = r.lane<first || r.lane>=first+count
      const ink = paint(t,inks,r.color)
      return <Tap key={r.key} onPress={() => open(r)} selected={active} longPressLabel="Ver referencias"
        onLongPress={ref ? () => openRef(refs) : undefined}
        label={[current && 'HEAD',ref && referenceDescription(refs),graphDescription(r,model.rows,model.index,subject),commit?.authorName,date].filter(Boolean).join(' · ')}
        style={[row,{height,paddingLeft:left+5,paddingRight:12,gap:5}]}>
        {hidden && <View pointerEvents="none" style={{position:'absolute',left:r.lane<first?1:left-17,zIndex:2,
          backgroundColor:t.bg,borderRadius:9,borderColor:ink,borderWidth:1}}>
          {r.lane<first ? <ChevronLeft size={14} color={ink}/> : <ChevronRight size={14} color={ink}/>}
        </View>}
        <View style={[fill,inline?row:{gap:4}]}>
          {ref && <Tap label={'Ver referencias · '+refs.map(r=>r.name).join(', ')} hitSlop={9} onPress={() => openRef(refs)}
            style={[row,{alignSelf:inline?'center':'flex-start',maxWidth:inline?'55%':'100%',gap:6}]}>
            <RefPill r={ref} ink={ink} label={label} solid={current && ref.isHead ? hue(night,p.color) : undefined} />
            {refs.length>1 && <Hint style={{paddingHorizontal:6,borderRadius:10,backgroundColor:t.hover}}>{'+'+(refs.length-1)}</Hint>}
          </Tap>}
          {r.kind==='stash' && <Hint style={{alignSelf:inline?'center':'flex-start',backgroundColor:t.hover,borderRadius:4,paddingHorizontal:6}}>stash</Hint>}
          <View style={[row,inline && fill,{gap:6}]}>
            {!filtered && commit && (model.index.get(r.key) ?? 0)<old && <Dot color={t.info} />}
            <Label style={fill} medium={current || active} color={!active && ((r.kind==='commit' && r.isMerge) || model.loose.has(r.key)) ? t.dim:t.text}
              lines={1} size={15}>{subject || '(sin mensaje)'}</Label>
            {!!badge?.letters && <View style={{width:22*scale,height:22*scale,borderRadius:11*scale,alignItems:'center',
              justifyContent:'center',backgroundColor:pillBackground(t,authorColour)}}>
              <Label size={10} medium lines={1} color={authorColour}>{badge.letters}</Label>
            </View>}
            {!!date && <Hint size={12}>{date}</Hint>}
            {active && list && <CheckCircle size={16} color={t.accent} />}
          </View>
        </View>
      </Tap>
    })}
    <Lanes block={b} head={w.head.sha} selected={picked} t={t} lanes={lanes} first={first} count={count} step={step} />
  </View>,[w.head.sha,picked,list,model,width,left,scale,t,lanes,inks,p.color,first,count,open,openRef,filtered,old,step])
  return <>
    <Bar style={{gap:0,paddingRight:2}}>
      <Find value={text} set={setText} placeholder={by==='all'?'Buscar en el grafo':modes[mode]} onSubmit={() => search(text.trim())} />
      <IconButton label="Filtrar el grafo" icon={ListFilter} onPress={options} selected={filtered} />
      <IconButton label="Volver a HEAD" icon={LocateFixed} onPress={() => go(w.head.sha)} />
    </Bar>
    {(target || by!=='all') && <Bar>
      <Label style={fill} size={14} lines={1}>{target ? (scope==='sha'?'Desde '+short(target):(scope==='only'?'Solo ':'Sin ')+(ref?.name ?? 'referencia eliminada')) : modes[mode]}</Label>
      <Button small variant="link" onPress={clear}>Mostrar todo</Button>
    </Bar>}
    {matching.length>0 && <Button small variant="quiet" onPress={() => openRef(matching)} icon={GitBranch}>{pluralize(matching.length,'referencia')}</Button>}
    {(beyond>0 || !!zoom) && <Bar style={{gap:3,paddingHorizontal:3}}>
      <IconButton label="Carriles anteriores" icon={ChevronLeft} onPress={() => setFrom(String(Math.max(0,first-count)))} disabled={!first} />
      <Hint style={fill} size={12}>{beyond>0?`Carriles ${first+1}–${first+count} de ${model.maxLanes}`:pluralize(model.maxLanes,'carril','carriles')}</Hint>
      <Button small variant="link" onPress={() => setZoom(zoom?'':'yes')}>{zoom?'Reducir':'Ampliar'}</Button>
      <IconButton label="Carriles siguientes" icon={ChevronRight} onPress={() => setFrom(String(Math.min(beyond,first+count)))} disabled={first===beyond} />
    </Bar>}
    {invalid ? <Empty title="Elige una rama para aislarla" note="La selección debe conservar entre 1 y 128 referencias.">
      <Button onPress={clear}>Mostrar todo</Button></Empty> :
      !log.data ? <Wait query={log} label="Dibujando el grafo…" /> :
      !model.blocks.length ? <Empty title={filtered?'Sin coincidencias':'Todavía no hay commits'} icon={GitBranch}>
        <Button onPress={filtered ? clear : () => selectProject(p.id,'changes')}>{filtered?'Mostrar todo':'Ver cambios'}</Button></Empty> :
      <FlatList ref={listRef} style={fill} data={model.blocks} keyExtractor={b => b.cells[0].item.key}
        onLayout={e=>setHeight(e.nativeEvent.layout.height)}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" renderItem={visible}
        initialNumToRender={Math.max(1,Math.ceil(h/(chunk*48)))} maxToRenderPerBatch={2} windowSize={5} removeClippedSubviews={false}
        getItemLayout={(_,i) => ({ index:i,length:model.blocks[i]?.height ?? 0,offset:model.blocks[i]?.offset ?? 0 })}
        onScroll={e => { positions[key] = location.current = e.nativeEvent.contentOffset.y }} scrollEventThrottle={64}
        onEndReachedThreshold={1.5} onEndReached={() => { if (!log.isFetching && !log.isError && log.hasNextPage) void log.fetchNextPage() }}
        ListFooterComponent={log.isError ? <Failure error={log.error} retry={log.refetch} /> : log.hasNextPage ?
          <Button variant="quiet" busy={log.isFetching} onPress={() => log.fetchNextPage()}>Cargar más historial</Button> : undefined}
      />}
    {list && <Dock>
      <IconButton label="Cancelar selección" icon={X} onPress={() => setList(null)} />
      <Button style={fill} variant="main" disabled={!list.length} onPress={async () => {
        if (await cherryPick(p,w,list)) setList(null)
      }}>{'Cherry-pick · '+list.length}</Button>
    </Dock>}
  </>
}
