import { useMemo, useState } from 'react'
import { FlatList, View } from 'react-native'
import { GitCommitHorizontal, History } from '../components/icons'
import type { Data, Project } from '@adar/mobile-protocol'
import { Button, Dock, Empty, Hint, IconButton, Label, Tap, Title, age, fill, row } from '../components/ui'
import { permitted, useRead } from '../connection/session'
import { show } from '../stores/navigation'
import { usePreferences } from '../stores/preferences'
import { touch, useTheme } from '../theme'
import { CommitRow, Wait, join, openCommit, short } from './git'
import { Code, parseCode } from '../components/code'
import { syntax } from './syntax'

type Props={p:Project;path:string}
type Line=Data['blame'][number]
const committed=(line:Line)=>!!line.sha && !/^0+$/.test(line.sha)

export function FileHistory({p,path}:Props) {
  const query=useRead(p.id,{kind:'history',path})
  return <>
    <Title title="Historial del archivo" subtitle={join(path,p.name,p.branch)}
      end={<IconButton icon={GitCommitHorizontal} label="Autoría por línea" disabled={!permitted(p,'files')} onPress={()=>show({kind:'blame',path},p.id,undefined,true)}/>}/>
    {query.data?<FlatList style={fill} data={query.data} keyExtractor={c=>c.sha}
      renderItem={({item})=><CommitRow p={p} commit={item} note={join(item.authorName,age(item.authorDate))}/>}
      ListEmptyComponent={<Empty title="Este archivo todavía no tiene commits" note={p.name}/>}/>:<Wait query={query}/>}
  </>
}
export function FileBlame({p,path,rev}:Props & {rev?:string}) {
  const t=useTheme()
  const size=usePreferences(s=>s.code)
  const query=useRead(p.id,{kind:'blame',path,rev})
  const styleFor=useMemo(()=>syntax(path,query.data??[],parseCode),[path,query.data])
  const [picked,select]=useState(0)
  const line=query.data?.[picked]
  function cell(l:Line,i:number) {
    const saved=committed(l)
    const color=saved?t.lanes[(parseInt(l.sha.slice(-4),16)||0)%t.lanes.length]:t.accent
    const name=saved?l.authorName.split(/\s+/).slice(0,2).map(s=>s.at(0)).join(''):'—'
    return <Tap selected={picked===i} label={join('Línea '+l.lineNo,saved?l.authorName:'Sin commit',l.content)}
      onPress={()=>select(i)} longPressLabel="Abrir commit" onLongPress={saved ? ()=>openCommit(p,l.sha) : undefined}
      style={[row,{gap:7,paddingHorizontal:9,minHeight:touch,borderLeftWidth:3,borderLeftColor:color}]}>
      <Label style={{width:22}} color={t.mid} mono size={12} lines={1}>{name}</Label>
      <Hint mono size={11} style={{width:72}} lines={1}>{saved?short(l.sha):'Sin commit'}</Hint>
      <Hint mono style={{textAlign:'right',width:36}} size={12}>{l.lineNo}</Hint>
      <Label mono size={size} style={{paddingVertical:4,flex:1}}><Code value={l.content} index={i} styleFor={styleFor}/></Label>
    </Tap>
  }
  return <>
    <Title title="Autoría por línea" subtitle={join(rev?short(rev):'Carpeta',path,p.name,rev?undefined:p.branch)}
      end={<IconButton icon={History} label="Historial" onPress={()=>show({kind:'history',path},p.id,undefined,true)}/>} />
    {query.data?<FlatList style={fill} data={query.data} keyExtractor={l=>String(l.lineNo)}
      renderItem={({item,index})=>cell(item,index)}
      ListEmptyComponent={<Empty title="Sin líneas que atribuir" note="Comprueba si ya se añadió este archivo a Git."/>}/>:<Wait query={query}/>}
    {line && <Dock>
      <View style={fill}>
        <Label medium lines={2} size={14}>{committed(line)?line.summary:'Cambios sin commit'}</Label>
        <Hint lines={2}>{join(committed(line) && line.authorName,committed(line) && age(line.authorDate),'Línea '+line.lineNo)}</Hint>
      </View>
      <Button small onPress={()=>committed(line)?openCommit(p,line.sha):show({kind:'editor',path,line:line.lineNo},p.id)}>
        {committed(line)?'Ver commit':'Ver archivo'}
      </Button>
    </Dock>}
  </>
}
