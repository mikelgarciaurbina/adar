import { useShortcut } from '../stores/window'
import { projectLabel } from './projectModel'
import { useState } from 'react'
import { FlatList, View } from 'react-native'
import { Check, CheckCheck, Ellipsis, FilePenLine, Filter, GitCommitHorizontal, Minus, Plus, Search, Trash2 } from 'lucide-react-native'
import { required, type Project, type Target, type Workspace } from '@adar/mobile-protocol'
import { AccessNote, Bar, Button, Dock, Empty, Find, Hint, IconButton, Label, Options, Row, Section, Tag, Tap, TextBox,
  center, fill, inset, row } from '../components/ui'
import { ask, choose, confirm } from '../components/dialogs'
import { permitted, read, useOnline } from '../connection/session'
import { prefer, usePreferences } from '../stores/preferences'
import { useText } from '../stores/buffers'
import { show, useFilter, useNavigation } from '../stores/navigation'
import { touch, useTheme } from '../theme'
import { reviewDiscard } from './discard'
import { Undo } from './rescue'
import { baseName, confirmGit, FileName, git, Stats, stashChanges, useWorkspace, Wait, type Change } from './git'

import { commitKey, commitReview } from './commitModel'
import { stepId } from './conflictModel'
import { blockedEdit, operationMenu } from './operations'
export function diffKey(p:Project, target:Target) { return p.id + '/' + JSON.stringify(target) }
type Entry = { file:Change; target:Target; partial:boolean }
export function localFiles(w:Workspace,split:boolean) {
  const { unstaged,staged } = w.status
  const prepared = new Set(staged.map(f => f.path))
  const dirty = new Set(unstaged.map(f => f.path))
  const rest: Entry[] = unstaged.map(file => ({ file, target:{kind:'unstaged',path:file.path},partial:prepared.has(file.path) }))
  const ready: Entry[] = staged.filter(file => split || !dirty.has(file.path))
    .map(file => ({file,target:{kind:'staged',path:file.path},partial:dirty.has(file.path)}))
  return { rest,ready }
}
export async function fileMenu(p:Project,w:Workspace,{file,partial,target}:Entry) {
  const { path } = file
  const staged = target.kind === 'staged'
  const gitAllowed=permitted(p,...required.stage)
  const files=permitted(p,'files')
  const choice = await choose(path,[
    { value:'diff', disabled:!files,label:staged ? 'Ver lo preparado' : 'Ver cambios sin preparar' },
    ...(partial ? [{ value:'other', disabled:!files,label:staged ? 'Ver cambios sin preparar' : 'Ver lo preparado' }] : []),
    { value:'toggle',disabled:!gitAllowed,label:staged ? 'Quitar de preparados' : 'Preparar archivo',icon:staged ? Minus : Plus },
    { value:'edit',label:'Abrir archivo',icon:FilePenLine,disabled:!files || file.status === 'deleted' },
    { value:'history',label:'Historial' },
    { value:'stash',label:'Guardar en stash',disabled:!gitAllowed || w.state!=='none' },
    { value:'ignore',label:'Ignorar…',disabled:!permitted(p,...required.ignore) || file.status !== 'untracked' },
    { value:'discard',label:'Descartar cambios sin preparar',icon:Trash2,danger:true,disabled:staged || !permitted(p,...required.discard) || w.state!=='none' }
  ])
  switch (choice) {
    case 'diff': show({kind:'diff',target},p.id); break
    case 'other': show({kind:'diff',target:{kind:staged?'unstaged':'staged',path}},p.id); break
    case 'toggle': await git(p,w,{kind:staged?'unstage':'stage',paths:[path]}); break
    case 'edit': show({kind:'editor',path},p.id); break
    case 'history': show({kind:'history',path},p.id); break
    case 'stash': await stashChanges(p,w,[path]); break
    case 'ignore': {
      const pattern = await ask('Ignorar archivo','Regla en .gitignore del proyecto','/' + path.replace(/([*?[\]\\])/g,'\\$1'),{mono:true})
      if (pattern) await confirmGit(p,w,{kind:'ignore',pattern},'Añadir regla',pattern + '\nAfectará a todos los archivos sin seguimiento que coincidan con esta regla.')
      break
    }
    case 'discard': {
      const data=await read(p.id,{kind:'diff',target:{kind:'unstaged',path},context:3})
      if (await reviewDiscard(p,data)) await git(p,w,{kind:'discard',paths:[path],reviewed:{source:'unstaged',context:3,version:data.version}})
      break
    }
  }
}
function Checkbox({ active,partial,onPress,label,disabled }: {
  active:boolean;partial:boolean;onPress:()=>unknown;label:string;disabled:boolean
}) {
  const t = useTheme()
  const Glyph = partial ? Minus : Check
  return <Tap label={label} onPress={onPress} disabled={disabled} selected={active && !partial}
    style={[center,{ width:touch,minHeight:touch,backgroundColor:t.bg }]}>
    <View style={[center,{ width:22,height:22,borderWidth:1,borderColor:active || partial ? t.accent : t.dim,
      borderRadius:6, backgroundColor:active || partial ? t.fill : t.bg }]}>
      {(active || partial) && <Glyph color={t.ink} size={16} strokeWidth={2.2} />}
    </View>
  </Tap>
}
export function Changes({ p, selected }: { p:Project; selected?:Target }) {
  const q = useWorkspace(p)
  if (!q.data) return <Wait query={q} />
  return <ChangesList p={p} w={q.data} selected={selected} />
}
function ChangesList({ p,w,selected }: { p:Project;w:Workspace;selected?:Target }) {
  const [query, set] = useFilter(p.id + '/changes')
  const [filter, toggle] = useState(!!query)
  useShortcut('find',filter?undefined:()=>toggle(true))
  const [summary, edit] = useText(commitKey(p.id,w) + '/title')
  const mayCommit=permitted(p,...required.commit)
  const mayRead=permitted(p,'files')
  const split = usePreferences(s => s.twoLists)
  const online = useOnline()
  const t = useTheme()
  const { staged,unstaged,conflicted } = w.status
  const { rest,ready } = localFiles(w,split)
  const observed=useNavigation(s=>s.conflicts[p.id])
  const prior=w.step && observed?.step===stepId(w)?observed:undefined
  const continuing=w.state!=='none' && w.state!=='bisect' && !conflicted.length && mayCommit
  const visible = (path:string) => path.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const files = [...rest,...ready].filter(e => visible(e.file.path))
  const entries = files.map(f => f.target)
  const count = new Set([...staged,...unstaged].map(f => f.path)).size
  const position = p.id + '/changes/scroll'
  async function options() {
    const action = await choose('Cambios en ' + p.name,[
      { label:'Preparar todo',value:'stage',icon:CheckCheck,disabled:!mayCommit || !unstaged.length },
      { label:'Quitar todo de preparados',value:'unstage',icon:Minus,disabled:!mayCommit || !staged.length },
      { label:'Preparar todo y hacer commit',value:'all',icon:GitCommitHorizontal,disabled:!mayCommit || !count || w.state !== 'none' },
      { label:'Modificar el último commit',value:'amend',disabled:!mayCommit || !w.head.sha || w.state !== 'none' },
      { label:'Guardar en stash',value:'stash',disabled:!mayCommit || w.state!=='none' || !count },
      { label:'Ver ramas y referencias',value:'refs' },
      { label:'Historial y recuperación',value:'rescue' }
    ],projectLabel(p))
    switch (action) {
      case 'stage': case 'unstage':
        await git(p,w,{ kind:action, paths:(action === 'stage' ? unstaged : staged).map(f => f.path) }); break
      case 'amend': show({kind:'commitForm',amend:true,draft:commitReview(p.id,w,true)},p.id); break
      case 'all': show({kind:'commitForm',all:true,draft:{...commitReview(p.id,w),all:true}},p.id); break
      case 'stash': await stashChanges(p,w); break
      case 'refs': case 'rescue': show({kind:action},p.id); break
    }
  }
  async function change(entry:Entry) {
    const prepared = entry.target.kind === 'staged'
    if (entry.partial && !split) {
      const choice = await choose(entry.file.path,[{ label:'Preparar el resto',value:'stage' },{label:'Quitar lo preparado',value:'unstage'},{label:'Ver ambas versiones',value:'versions'}],
        'Este archivo está parcialmente preparado.')
      if (choice === 'versions') return prefer({twoLists:true})
      if (choice) await git(p,w,{kind:choice,paths:[entry.file.path]},{quiet:true})
      return
    }
    await git(p,w,{kind:prepared?'unstage':'stage',paths:[entry.file.path]},{quiet:true})
  }
  return <>
    <Bar>
      <View style={fill}><Options value={split ? 'two' : 'one'} values={[['one','Una lista'],['two','Dos listas']]} onChange={v => prefer({twoLists:v === 'two'})} /></View>
      <IconButton icon={Filter} selected={filter} label="Filtrar por ruta" onPress={() => { if (filter) set(''); toggle(!filter) }} />
      <IconButton icon={Ellipsis} label="Más acciones de cambios" onPress={options} />
    </Bar>
    {!mayCommit ? <AccessNote grant="git"/> : !mayRead && <AccessNote grant="files"/>}
    {filter && <Bar><Find value={query} set={set} placeholder="Filtrar por ruta" autoFocus /></Bar>}
    {count + conflicted.length === 0 && mayCommit && <Undo p={p} w={w}/>}
    {count + conflicted.length === 0 ? <Empty icon={CheckCheck} title={w.head.unborn ? 'Prepara tu primer commit' : 'Todo al día en esta carpeta'}
      note={w.head.unborn ? 'Crea o edita un archivo en este proyecto.' : 'No hay cambios sin guardar en Git.'}>
      {!!p.ahead && <Button onPress={() => show({kind:'sync',mode:'push'},p.id)}>Revisar push</Button>}
      {mayCommit && w.state==='none' && !!w.head.sha && <Button onPress={() => show({kind:'commitForm',amend:true,draft:commitReview(p.id,w,true)},p.id)}>Modificar último commit</Button>}
    </Empty> :
      <FlatList data={files} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentOffset={{x:0,y:useNavigation.getState().positions[position] ?? 0}}
        onScroll={e => { useNavigation.getState().positions[position] = e.nativeEvent.contentOffset.y }} scrollEventThrottle={100}
        keyExtractor={e => e.target.kind + '/' + e.file.path}
        ListHeaderComponent={<>
          {mayCommit && <Undo p={p} w={w} />}
          {!!conflicted.length && <Section title={'Conflictos · ' + conflicted.length} />}
          {conflicted.filter(c => visible(c.path)).map(c => <Row key={c.path} title={c.path} color={t.bad} mono onPress={() => show({ kind:'conflict',path:c.path },p.id)} />)}
          {!split && <Section title={files.length + (files.length === 1 ? ' archivo' : ' archivos')} />}
        </>}
        ListEmptyComponent={query ? <Row icon={Search} title="Ningún archivo coincide" /> : undefined}
        renderItem={({item,index}) => {
          const prepared = item.target.kind === 'staged'
          const isSelected = selected?.path === item.file.path && selected.kind === item.target.kind
          return <>
            {split && (!index || files[index-1].target.kind !== item.target.kind) &&
              <Section title={prepared ? 'Preparados · ' + staged.length : 'Cambios · ' + unstaged.length} />}
            <View style={[row,{ minHeight:56,paddingLeft:5,gap:5, backgroundColor:isSelected ? t.selected : undefined }]}>
              {mayCommit && <Checkbox active={prepared} partial={item.partial && !split} onPress={() => change(item)} disabled={!online}
                label={(prepared ? 'Quitar de preparados ' : 'Preparar ') + item.file.path} />}
              <Tap style={[row,fill,{ minHeight:touch }]} longPressLabel="Opciones de archivo" onLongPress={() => fileMenu(p,w,item)} label={(mayRead?'Abrir diff de ':'Opciones de ') + item.file.path}
                onPress={() => !mayRead?fileMenu(p,w,item):show({kind:'diff',target:item.target,entries},p.id,'changes',!!selected)}>
                {prepared && prior?.seen.includes(item.file.path) ?
                  <View style={[fill,{gap:3}]}><FileName file={item.file} stacked/>
                    <Hint color={t.good} size={12}>{prior.local.includes(item.file.path)?'Resolución enviada desde aquí':'Resuelto en el Mac'}</Hint>
                  </View> : <FileName file={item.file} />}
                {item.partial && split ? <Tag color={t.warn}>Parcial</Tag> : <Stats file={item.file} />}
              </Tap>
              <IconButton icon={Ellipsis} label={'Opciones de ' + item.file.path} onPress={() => fileMenu(p,w,item)} />
            </View>
          </>
        }} />}
    {continuing && <Dock>
      <Button style={fill} variant="main" disabled={!online || blockedEdit(w)}
        onPress={()=>w.state==='merge'?show({kind:'commitForm',draft:commitReview(p.id,w)},p.id):operationMenu(p,w)}>
        {w.state==='merge'?'Revisar y continuar el merge':'Revisar y continuar'}
      </Button>
    </Dock>}
    {mayCommit && !conflicted.length && count>0 && w.state==='none' && <Dock style={{ alignItems:'stretch', flexDirection:'column' }}>
      <TextBox placeholder="Resumen del commit" value={summary} onChangeText={edit} />
      <View style={row}>
        <Hint style={fill} lines={2}>{staged.length === 1 ? 'Solo ' + baseName(staged[0].path) :
          staged.length ? staged.length + ' preparados' : 'Nada preparado'}</Hint>
        <Button variant="main" onPress={() => show({kind:'commitForm',draft:{...commitReview(p.id,w),all:!staged.length && w.state === 'none'}},p.id)}>Revisar commit</Button>
      </View>
    </Dock>}
  </>
}
