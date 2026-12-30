import { useMemo, useState } from 'react'
import { projectLabel } from './projectModel'
import { View } from 'react-native'
import { AlertTriangle, ChevronLeft, ChevronRight } from '../components/icons'
import type { Data, Project } from '@adar/mobile-protocol'
import { Banner, Button, Card, Dock, Hint, IconButton, Label, Scroll, TextBox, Title, fill, inset, row } from '../components/ui'
import { confirm } from '../components/dialogs'
import { useKeyboard } from '../components/keyboard'
import { usePanel } from '../components/panels'
import { cache, notify, permitted, readOptions, useOnline } from '../connection/session'
import { receiveFile, updateBuffer, useBuffers, type BufferState } from '../stores/buffers'
import { useTheme } from '../theme'
import { fileQuery, saveCopy } from './document'
import { asLF, endings, movePosition, withEndings } from './editorModel'
import { beginCombination, comparisonLines, incorporate, keepEndings, staleCombination, unresolved, updateCombination } from './fileModel'
import { join, short } from './git'

// Show the part which changed, with line numbers. Large files can be read
// in either direction without laying out a multi-megabyte native Text.
function Version({title,text,other,ink}:{title:string;text:string;other:string;ink:string}) {
  const t=useTheme()
  const {lines,first,start,end}=useMemo(()=>comparisonLines(text,other),[text,other])
  const [offset,move]=useState(0)
  const size=24
  const from=Math.min(lines.length-1,Math.max(0,first+offset))
  const to=Math.min(lines.length,from+size)
  return <Card style={{borderColor:ink+'4d'}}>
    <View style={[row,{backgroundColor:ink+'12',paddingHorizontal:12,minHeight:44}]}>
      <Label style={fill} mono color={ink} size={14}>{title}</Label>
      {(from>0 || to<lines.length) && <>
        <IconButton icon={ChevronLeft} label={'Earlier lines · '+title} disabled={!from} onPress={()=>move(Math.max(0,from-size)-first)}/>
        <IconButton icon={ChevronRight} label={'Later lines · '+title} disabled={to>=lines.length} onPress={()=>move(to-first)}/>
      </>}
    </View>
    <Scroll horizontal style={{paddingVertical:8,paddingHorizontal:12}}>
      <View>{lines.slice(from,to).map((line,i)=><View key={from+i} style={[row,{gap:12}]}>
        <Label mono size={12} style={{width:Math.max(25,String(to).length*9),textAlign:'right'}} color={t.dim}>{from+i+1}</Label>
        <Label mono selectable size={13} color={from+i>=start && from+i<end?ink:t.text}>{text?line||' ':'(Empty)'}</Label>
      </View>)}</View>
    </Scroll>
  </Card>
}

export function Versions({p,file,remote,close}:{
  p:Project;file:BufferState;remote:Data['text'];close:()=>void
}) {
  const t=useTheme()
  const keyboard=useKeyboard()
  const {width,scale,h}=usePanel()
  const online=useOnline()
  const proposed=useMemo(()=>incorporate(file.original,file.text,remote.text),[file.original,file.text,remote.text])
  const merge=file.merge
  const outdated=!!merge && staleCombination(merge,file.text,remote)
  const canEdit=permitted(p,'edit')
  const preview=merge?.text ?? proposed
  const markers=!!merge && unresolved(merge.text)
  const eol=useMemo(()=>endings(remote.text),[remote.text])
  function current() {
    const active=useBuffers.getState().all[file.key]
    const latest=cache.getQueryData<Data['text']>(readOptions(p.id,fileQuery(file.path,file.draft)).queryKey)
    if (active===file && latest?.version===remote.version) return true
    notify('A version changed. Compare again.')
    return false
  }
  function start() {
    if (!current()) return
    updateBuffer(file.key,{merge:beginCombination(file.original,file.text,remote)})
  }
  function compose(text:string) {
    // A Mac refresh during typing keeps both the old comparison and the
    // newest result. Never relabel an old edit as reviewed against new data.
    const active=useBuffers.getState().all[file.key]?.merge
    if (active && merge && active.version===merge.version && active.local===merge.local)
      updateBuffer(file.key,{merge:{...active,text:eol==='mixed'?keepEndings(active.text,text):withEndings(text,eol)}})
  }
  function adopt(text:string) {
    if (!current()) return
    receiveFile(p.id,file.path,file.draft,remote,true)
    updateBuffer(file.key,{...movePosition(file,file.text,text),text,mode:'source'})
    close()
  }
  async function discard() {
    if (await confirm('Discard mine',file.path+'\nYou keep the Mac’s version and lose your unsaved changes.','Discard',true)) adopt(remote.text)
  }
  async function abandon() {
    if (await confirm('Abandon merge','You keep your version on this device and the Mac’s. Only the editable result will be discarded.','Abandon',true) && current()) {
      updateBuffer(file.key,{merge:undefined})
      if (file.version===remote.version) close()
    }
  }
  const both=width/scale>=680
  return <>
    <Title title="The file changed on the Mac" subtitle={join(file.path,projectLabel(p))} back={close}/>
    <Scroll style={[inset,{paddingTop:14,gap:12}]}>
      <Hint>Read both versions before deciding. Nothing has been overwritten.</Hint>
      <View style={{flexDirection:both?'row':'column',gap:12}}>
        <View style={both?fill:undefined}><Version title="Your version" text={file.text} other={remote.text} ink={t.accent}/></View>
        <View style={both?fill:undefined}><Version key={remote.version} title={'On the Mac · '+short(remote.version)} text={remote.text} other={file.text} ink={t.info}/></View>
      </View>
      {proposed===undefined && !merge && <Banner title="The edits overlap. Combine both versions by hand or save a copy." icon={AlertTriangle}/>}
      {outdated && <Banner title="There have been more changes since you started combining.">
        <Button small disabled={!canEdit} onPress={()=>{if (current()) updateBuffer(file.key,{merge:updateCombination(merge!,file.text,remote,file.original)})}}>Update the merge</Button>
      </Banner>}
      {merge ? <>
        <View style={row}>
          <Label strong style={fill}>Editable result</Label>
          <Button small variant="quiet" onPress={abandon}>Abandon merge</Button>
        </View>
        {markers && <Hint color={t.warn}>Leave only the lines you want to keep and delete Adar’s marks.</Hint>}
        <TextBox multiline mono style={{minHeight:152,maxHeight:Math.max(172,h*.56)}} value={asLF(merge.text)}
          editable={canEdit && !outdated} onChangeText={compose} accessibilityLabel="Combine versions"/>
      </>:canEdit && <>
        {proposed!==undefined && <Version title="After bringing in the changes it will be" text={proposed} other={file.original} ink={t.mid}/>}
        <Button onPress={start}>Edit the merge</Button>
      </>}
      <Hint>The result goes back to the editor. The file on the Mac only changes when you save.</Hint>
    </Scroll>
    <Dock style={{flexDirection:'column',alignItems:'stretch'}}>
      {canEdit && preview!==undefined && <Button variant="main" disabled={outdated || markers} onPress={()=>adopt(preview)}>Bring in the Mac’s changes</Button>}
      {!keyboard && <View style={row}>
        {canEdit && <Button style={fill} disabled={!online} onPress={()=>saveCopy(p,file,merge && !markers && !outdated?merge.text:file.text)}>
          {merge && (markers || outdated)?'Copy my version':'Save a copy'}</Button>}
        <Button style={fill} variant="danger" onPress={discard}>Discard mine</Button>
      </View>}
    </Dock>
  </>
}
