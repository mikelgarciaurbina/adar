import { useShortcut } from '../stores/window'
import { projectLabel } from './projectModel'
import { useState } from 'react'
import { FlatList, View } from 'react-native'
import { Check, CheckCheck, Ellipsis, FilePenLine, Filter, GitCommitHorizontal, Minus, Plus, Search, Trash2 } from '../components/icons'
import { pluralize } from '@adar/core/plural'
import { required, type Project, type Target, type Workspace } from '@adar/mobile-protocol'
import { AccessNote, Bar, Button, Dock, Empty, Find, Hint, IconButton, Label, Options, Row, Section, Tag, Tap, TextBox,
  center, fill, inset, row, useLarge } from '../components/ui'
import { choose } from '../components/dialogs'
import { permitted, read, useOnline } from '../connection/session'
import { prefer, usePreferences } from '../stores/preferences'
import { useText } from '../stores/buffers'
import { show, useFilter, useNavigation } from '../stores/navigation'
import { touch, useSize, useTheme } from '../theme'
import { reviewDiscard } from './discard'
import { Undo } from './rescue'
import { fileMarks, lineCounts, localFiles, selectable, type Entry } from './changeModel'
import { askName, baseName, confirmGit, FileName, git, join, OutsideRow, Stats, stashChanges, useWorkspace, Wait } from './git'

import { commitKey, commitReview } from './commitModel'
import { stepId } from './conflictModel'
import { blockedEdit, operationMenu } from './operations'
export function diffKey(p:Project, target:Target) { return p.id + '/' + JSON.stringify(target) }
export async function fileMenu(p:Project,w:Workspace,{file,partial,target}:Entry) {
  const { path } = file
  const staged = target.kind === 'staged'
  const gitAllowed=permitted(p,...required.stage)
  const files=permitted(p,'files')
  const choice = await choose(path,[
    { value:'diff', disabled:!files,label:staged ? 'View what is staged' : 'View unstaged changes' },
    ...(partial ? [{ value:'other', disabled:!files,label:staged ? 'View unstaged changes' : 'View what is staged' }] : []),
    { value:'toggle',disabled:!gitAllowed,label:staged ? 'Unstage' : 'Stage file',icon:staged ? Minus : Plus },
    { value:'edit',label:'Open file',icon:FilePenLine,disabled:!files || file.status === 'deleted' },
    { value:'history',label:'History' },
    { value:'stash',label:'Stash',disabled:!gitAllowed || w.state!=='none' },
    { value:'ignore',label:'Ignore…',disabled:!permitted(p,...required.ignore) || file.status !== 'untracked' },
    { value:'discard',label:'Discard unstaged changes',icon:Trash2,danger:true,disabled:staged || !permitted(p,...required.discard) || w.state!=='none' }
  ])
  switch (choice) {
    case 'diff': show({kind:'diff',target},p.id); break
    case 'other': show({kind:'diff',target:{kind:staged?'unstaged':'staged',path}},p.id); break
    case 'toggle': await git(p,w,{kind:staged?'unstage':'stage',paths:[path]}); break
    case 'edit': show({kind:'editor',path},p.id); break
    case 'history': show({kind:'history',path},p.id); break
    case 'stash': await stashChanges(p,w,[path]); break
    case 'ignore': {
      const pattern = await askName('Ignore file','Rule in the project’s .gitignore','/' + path.replace(/([*?[\]\\])/g,'\\$1'),{mono:true})
      if (pattern) await confirmGit(p,w,{kind:'ignore',pattern},'Add rule',pattern + '\nIt will apply to every untracked file that matches this rule.')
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
  return <Tap label={label} onPress={onPress} disabled={disabled} checked={active} box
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
  const large = useLarge()
  const t = useTheme()
  const { staged,unstaged,conflicted } = w.status
  const { rest,ready,outside,count } = localFiles(w,split)
  const observed=useNavigation(s=>s.conflicts[p.id])
  const prior=w.step && observed?.step===stepId(w)?observed:undefined
  const continuing=w.state!=='none' && w.state!=='bisect' && !conflicted.length && mayCommit
  const visible = (path:string) => path.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  const files = [...rest,...ready].filter(e => visible(e.file.path))
  const entries = files.map(f => f.target)
  const left = outside.filter(({file}) => visible(file.path))
  const empty = !count && !conflicted.length && !outside.length
  const position = p.id + '/changes/scroll'
  const { h } = useSize()
  // The place to come back to must be in the first drawing of the list.
  const [start] = useState(() => useNavigation.getState().positions[position] ?? 0)
  async function options() {
    const action = await choose('Changes in ' + p.name,[
      { label:'Stage all',value:'stage',icon:CheckCheck,disabled:!mayCommit || !rest.length },
      { label:'Unstage all',value:'unstage',icon:Minus,disabled:!mayCommit || !staged.some(selectable) },
      { label:'Stage all and commit',value:'all',icon:GitCommitHorizontal,disabled:!mayCommit || !count || w.state !== 'none' },
      { label:'Amend the last commit',value:'amend',disabled:!mayCommit || !w.head.sha || w.state !== 'none' },
      { label:'Stash',value:'stash',disabled:!mayCommit || w.state!=='none' || !count },
      { label:'View branches and references',value:'refs' },
      { label:'History and recovery',value:'rescue' }
    ],projectLabel(p))
    switch (action) {
      case 'stage': case 'unstage':
        await git(p,w,{ kind:action, paths:(action === 'stage' ? unstaged : staged).filter(selectable).map(f => f.path) }); break
      case 'amend': show({kind:'commitForm',amend:true,draft:commitReview(p.id,w,true)},p.id); break
      case 'all': show({kind:'commitForm',all:true,draft:{...commitReview(p.id,w),all:true}},p.id); break
      case 'stash': await stashChanges(p,w); break
      case 'refs': case 'rescue': show({kind:action},p.id); break
    }
  }
  async function change(entry:Entry) {
    const prepared = entry.target.kind === 'staged'
    if (entry.partial && !split) {
      const choice = await choose(entry.file.path,[{ label:'Stage the rest',value:'stage' },{label:'Unstage what is staged',value:'unstage'},{label:'View both versions',value:'versions'}],
        'This file is partly staged.')
      if (choice === 'versions') return prefer({twoLists:true})
      if (choice) await git(p,w,{kind:choice,paths:[entry.file.path]},{quiet:true})
      return
    }
    await git(p,w,{kind:prepared?'unstage':'stage',paths:[entry.file.path]},{quiet:true})
  }
  return <>
    <Bar>
      <View style={fill}><Options value={split ? 'two' : 'one'} values={[['one','One list'],['two','Two lists']]} onChange={v => prefer({twoLists:v === 'two'})} /></View>
      <IconButton icon={Filter} selected={filter} label="Filter by path" onPress={() => { if (filter) set(''); toggle(!filter) }} />
      <IconButton icon={Ellipsis} label="More actions for changes" onPress={options} />
    </Bar>
    {!mayCommit ? <AccessNote grant="git"/> : !mayRead && <AccessNote grant="files"/>}
    {filter && <Bar><Find value={query} set={set} placeholder="Filter by path" autoFocus /></Bar>}
    {empty && mayCommit && <Undo p={p} w={w}/>}
    {empty ? <Empty icon={CheckCheck} title={w.head.unborn ? 'Make your first commit' : 'All clear in this folder'}
      note={w.head.unborn ? 'Create or edit a file in this project.' : 'There is nothing to commit.'}>
      {!!p.ahead && <Button onPress={() => show({kind:'sync',mode:'push'},p.id)}>Review push</Button>}
      {mayCommit && w.state==='none' && !!w.head.sha && <Button onPress={() => show({kind:'commitForm',amend:true,draft:commitReview(p.id,w,true)},p.id)}>Amend last commit</Button>}
    </Empty> :
      <FlatList data={files} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentOffset={{x:0,y:start}} initialNumToRender={Math.ceil((start+h)/56)} windowSize={9}
        onScroll={e => { useNavigation.getState().positions[position] = e.nativeEvent.contentOffset.y }} scrollEventThrottle={100}
        keyExtractor={e => e.target.kind + '/' + e.file.path}
        ListHeaderComponent={<>
          {mayCommit && <Undo p={p} w={w} />}
          {!!conflicted.length && <Section title={'Conflicts · ' + conflicted.length} />}
          {conflicted.filter(c => visible(c.path)).map(c => <Row key={c.path} title={c.path} color={t.bad} mono onPress={() => show({ kind:'conflict',path:c.path },p.id)} />)}
          {!split && !!files.length && <Section title={pluralize(files.length,'file')} />}
        </>}
        ListEmptyComponent={query && !left.length ? <Row icon={Search} title="No files match" /> : undefined}
        ListFooterComponent={left.length ? <>
          <Section title={'Left out · ' + left.length} />
          {left.map(e => <OutsideRow key={e.file.path} {...e} />)}
        </> : undefined}
        renderItem={({item,index}) => {
          const prepared = item.target.kind === 'staged'
          const isSelected = selected?.path === item.file.path && selected.kind === item.target.kind
          return <>
            {split && (!index || files[index-1].target.kind !== item.target.kind) &&
              <Section title={prepared ? 'Staged · ' + ready.length : 'Changes · ' + rest.length} />}
            <View style={[row,{ minHeight:56,paddingLeft:5,gap:5, backgroundColor:isSelected ? t.selected : undefined }]}>
              {mayCommit && <Checkbox active={prepared} partial={item.partial && !split} onPress={() => change(item)} disabled={!online}
                label={(prepared ? 'Unstage ' : 'Stage ') + item.file.path} />}
              <Tap style={[row,fill,{ minHeight:touch },large && { flexWrap:'wrap',rowGap:2 }]} longPressLabel="File options" onLongPress={() => fileMenu(p,w,item)} label={join((mayRead?'Open diff of ':'Options for ') + item.file.path,fileMarks[item.file.status][1],lineCounts(item.file))}
                onPress={() => !mayRead?fileMenu(p,w,item):show({kind:'diff',target:item.target,entries},p.id,'changes',!!selected)}>
                {prepared && prior?.seen.includes(item.file.path) ?
                  <View style={[fill,{gap:3}]}><FileName file={item.file} stacked/>
                    <Hint color={t.good} size={12}>{prior.local.includes(item.file.path)?'Resolution sent from here':'Resolved on the Mac'}</Hint>
                  </View> : <FileName file={item.file} />}
                {item.partial && split && <Tag color={t.warn}>Partial</Tag>}
                <Stats file={item.file} />
              </Tap>
              <IconButton icon={Ellipsis} label={'Options for ' + item.file.path} onPress={() => fileMenu(p,w,item)} />
            </View>
          </>
        }} />}
    {continuing && <Dock>
      <Button style={fill} variant="main" disabled={!online || blockedEdit(w)}
        onPress={()=>w.state==='merge'?show({kind:'commitForm',draft:commitReview(p.id,w)},p.id):operationMenu(p,w)}>
        {w.state==='merge'?'Review and continue the merge':'Review and continue'}
      </Button>
    </Dock>}
    {mayCommit && !conflicted.length && (count>0 || !!staged.length) && w.state==='none' && <Dock style={{ alignItems:'stretch', flexDirection:'column' }}>
      <TextBox placeholder="Commit summary" value={summary} onChangeText={edit} />
      <View style={row}>
        <Hint style={fill} lines={2}>{staged.length === 1 ? 'Only ' + baseName(staged[0].path) :
          staged.length ? staged.length+' staged' : 'Nothing staged'}</Hint>
        <Button variant="main" onPress={() => show({kind:'commitForm',draft:{...commitReview(p.id,w),all:!staged.length && w.state === 'none'}},p.id)}>Review commit</Button>
      </View>
    </Dock>}
  </>
}
