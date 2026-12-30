import { useEffect } from 'react'
import { View } from 'react-native'
import { acceptsImagePath, type MobileTerminal, type Project } from '@adar/mobile-protocol'
import { Image, MessageSquare, X } from '../components/icons'
import { Button, Hint, IconButton, Label, fill, perform, row } from '../components/ui'
import { choose, inform } from '../components/dialogs'
import { LOCALE } from '../components/dates'
import { accessHelp } from '../connection/permissions'
import { notify, permitted, run, sessionName, sync, terminals, useLink } from '../connection/session'
import { show, useFilter, useNavigation } from '../stores/navigation'
import { agentKey, composerKey, composing, useBuffers } from '../stores/buffers'
import { forgetReference, promptText, trackAgentDraft } from '../stores/workMessages'
import { useTheme } from '../theme'
import { chooseImage, pictureLabel } from './attachment'
import { projectLabel } from './projectModel'

// What an agent is given besides what is typed: the lines asked about, the
// notes of a review, a picture. The Mac puts it in the agent's own prompt,
// where it is read and corrected like the rest. Only Send sends it.
export function usePrompt(s:MobileTerminal,p:Project,ready:boolean,hold:()=>Promise<number|undefined>,write:()=>unknown) {
  const key=agentKey(s)
  const reference=useBuffers(b=>b.messages[key+'/reference'] ?? '')
  const busy=useBuffers(b=>!!b.preparing[key])
  const [arrival,settle]=useFilter(composerKey(s))
  const unsure=useNavigation(n=>n.agentDrafts[composerKey(s)])
  const {value,problem}=promptText(reference)
  const enabled=permitted(p,'agents','output','terminal')
  // What is put there while it works, or while it shows a choice, could be
  // taken as the answer. The Mac refuses it too.
  const waits=s.state==='working' || s.state==='needs-you' || !!s.request
  const target=projectLabel(p)+'\n'+sessionName(s)+' · '+new Date(s.startedAt).toLocaleTimeString(LOCALE)
  const session={session:s.id,startedAt:s.startedAt,agentRun:s.agentRun ?? ''}
  async function put(image?:string) {
    if (!enabled) {
      await inform('Permissions to write to the agent',<Label style={{paddingHorizontal:16}}>{accessHelp(['agents','output','terminal'],p)}</Label>,'Back')
      return
    }
    const epoch=await hold()
    if (!epoch) return
    // A review is a whole message. A line or a picture still needs the question.
    const whole=!image && !!useNavigation.getState().handoffs[composerKey(s)]
    if (image) await run(p.id,{kind:'agentDraft',...session,epoch,attachment:image})
    else await run(p.id,{kind:'agentDraft',...session,epoch,text:value},undefined,id=>trackAgentDraft(s,id,reference))
    if (!whole && terminals.lease(s.id)===epoch) await write()
  }
  // Choosing the agent for it was the decision: do not ask for it twice.
  useEffect(()=>{
    if (arrival!=='add' || !ready) return
    settle('')
    if (value && !problem && !waits && !unsure && enabled) perform(()=>composing(key,()=>put()))
  },[arrival,ready])

  function sameTarget() {
    const data=useLink.getState().data
    const t=data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    return !!t?.agentRun && t.agentRun===s.agentRun && t.agent===s.agent &&
      permitted(data?.projects.find(q=>q.id===p.id),'files','edit','agents','output')
  }
  async function picture(current:()=>boolean) {
    const same=()=>current() && sameTarget()
    // One that got to the Mac but not to the prompt, as when the agent began
    // to work meanwhile, can still be used or removed.
    const unused=s.pendingImages ?? []
    if (unused.length) {
      const id=await choose('Screenshot for the agent',[{label:'Choose a photo',value:'new',icon:Image},
        ...unused.map(f=>({value:f.id,label:f.file,note:pictureLabel(f)+' · On the Mac, not added'}))],target)
      if (!id || !same()) return
      const item=unused.find(f=>f.id===id)
      if (item) {
        const action=await choose(item.file,[{label:'Add to the message',value:'add'},{label:'Remove from the Mac',value:'remove',danger:true}],target+'\n'+pictureLabel(item))
        if (!action || !same()) return
        if (action==='add') return put(id)
        await run(p.id,{kind:'removeAttachment',...session,id})
        await sync()
        return
      }
    }
    const selection=await chooseImage((s.agent==='codex'?'Codex':'Claude Code')+' · '+target,same)
    if (!selection || !same()) return
    const result=await run(p.id,{kind:'attach',...session,file:selection.file,data:selection.data})
    if (result.session && same()) await put(result.session)
  }
  const images=acceptsImagePath(s.agent) && !p.groupSession && enabled && permitted(p,'files','edit')
  return {
    attach:images ? ()=>waits ? notify('Wait until the agent is free to add a picture.') : composing(key,picture) : undefined,
    busy,
    strip:value && !busy && arrival!=='add' ? {value,problem,waits,unsure:unsure?.id,add:()=>composing(key,()=>put()),discard:()=>forgetReference(s)} : undefined
  }
}

// Only while something could not go in by itself: the agent was at work, or
// had just been started and was not reading yet.
export function PromptStrip({strip,ready}:{strip:NonNullable<ReturnType<typeof usePrompt>['strip']>;ready:boolean}) {
  const t=useTheme()
  const {value,problem,waits,unsure,add,discard}=strip
  return <View style={[row,{gap:8,paddingLeft:14,paddingRight:4,paddingVertical:4,backgroundColor:t.panel,borderTopWidth:1,borderTopColor:t.edge}]}>
    <MessageSquare size={17} color={t.mid}/>
    <View style={fill}>
      <Label size={13} medium lines={1}>{value}</Label>
      <Hint size={12} lines={2}>{problem || (unsure ? 'Not sure whether the Mac added it' : waits ? 'You can add it when the agent is free' : 'Not in the message yet')}</Hint>
    </View>
    {unsure ? <Button small onPress={()=>show({kind:'activityResult',receipt:unsure})}>Check</Button> :
      <Button small disabled={!ready || waits || !!problem} onPress={add}>Add</Button>}
    <IconButton icon={X} label="Discard it" onPress={discard}/>
  </View>
}
