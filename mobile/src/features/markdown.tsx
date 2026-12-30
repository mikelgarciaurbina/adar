// The same parser as the desktop preview. Render text and native views only.
// Images and links always require a tap. Opening a README sends no requests to
// the sites it mentions, and an external review cannot address local paths.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Check, ChevronDown, ChevronRight } from '../components/icons'
import type { Project } from '@adar/mobile-protocol'
import { parseMarkdown, type Block, type Inline } from '@adar/core/markdown'
import { choose } from '../components/dialogs'
import { Banner, Card, Hint, Label, Line, Scroll, Tap, center, fill, inset, row } from '../components/ui'
import { notify } from '../connection/session'
import { show } from '../stores/navigation'
import { usePanel } from '../components/panels'
import { bookmark, indexMarkdown, recordPosition, readingY, type Bookmark } from './markdownPosition'
import { fonts, touch, useTheme } from '../theme'
import { localLink } from './fileModel'
import { documentPage } from './files'

function Expand({summary,children,open,toggle}:{summary:ReactNode;children:ReactNode;open:boolean;toggle:()=>void}) {
  const t=useTheme()
  const Glyph=open?ChevronDown:ChevronRight
  return <Card style={{paddingHorizontal:12,paddingVertical:8,gap:8}}>
    <Tap style={[row,{minHeight:touch}]} expanded={open} onPress={toggle}>
      <Glyph color={t.mid} size={16}/><Label style={fill} medium>{summary}</Label>
    </Tap>
    {open && children}
  </Card>
}
function parsed(text:string) {
  if (text.length>300_000) return
  try { return parseMarkdown(text) } catch { return }
}
type Props = {p:Project;text:string;path?:string;anchor?:string;outline?:number;embedded?:boolean;reading?:Bookmark}
export function Markdown({p,text,path,anchor,outline=0,embedded=false,reading}:Props) {
  const doc=useMemo(()=>parsed(text),[text])
  const index=useMemo(()=>doc?indexMarkdown(doc):undefined,[doc])
  const t=useTheme()
  const {width,scale}=usePanel()
  const list=useRef<ComponentRef<typeof ScrollView>>(null)
  const surface=useRef<ComponentRef<typeof View>>(null)
  const titles=useRef(new Map<string,ComponentRef<typeof View>>())
  const positions=useRef(new Map<string,number>())
  const [mark]=useState(()=>reading??bookmark())
  const [initial]=useState(()=>({x:0,y:mark.y}))
  const pending=useRef(anchor)
  const [request,refresh]=useState(0)
  const [expanded,toggle]=useState(0)
  const lastOutline=useRef(outline)
  const arranging=useRef(true)
  const scheduled=useRef(0)
  const generation=useRef(0)
  function jump(id:string) {
    if (!index?.parents.has(id)) {notify('No se encontró ese apartado.');return}
    pending.current=id
    refresh(n=>n+1)
  }
  useEffect(()=>{
    if (outline===lastOutline.current) return
    lastOutline.current=outline
    if (!doc?.headings.length) {notify('El documento no tiene títulos.');return}
    void choose('Índice',doc.headings.map(h=>({label:'  '.repeat(Math.min(4,h.level-1))+h.text,value:h.id})),path,
      doc.headings.length>10?'Buscar en el índice':undefined).then(id=>{if(id!==null) jump(id)})
  },[outline])

  function record(y:number) { if (index && !arranging.current) recordPosition(mark,index.order,positions.current,y) }
  function cancel() {
    generation.current++
    cancelAnimationFrame(scheduled.current)
    arranging.current=false
    pending.current=undefined
  }
  function arrange() {
    if (!index || !arranging.current || embedded) return
    const id=++generation.current
    cancelAnimationFrame(scheduled.current)
    scheduled.current=requestAnimationFrame(()=>{
      if (id!==generation.current || !list.current) return
      const target=pending.current
      const move=(y:number)=>{
        if (id!==generation.current || !list.current) return
        pending.current=undefined
        arranging.current=false
        list.current.scrollTo({y:Math.max(0,y),animated:false})
        record(y)
      }
      const restore=()=>move(readingY(mark,positions.current))
      if (target===undefined) return restore()
      const heading=titles.current.get(target)
      if (!heading || !surface.current) {notify('No se encontró ese apartado.');restore();return}
      // A heading in a quote, list or disclosure is not a direct child of
      // the scroll surface. Its own onLayout.y is relative to that parent.
      heading.measureLayout(surface.current,(_,y)=>move(y-8),restore)
    })
  }
  useLayoutEffect(()=>{
    if (!index || embedded) return
    const current=new Set(index.order)
    for (const key of positions.current.keys()) if (!current.has(key)) positions.current.delete(key)
    arranging.current=true
    for (const fold of index.parents.get(pending.current??'')??[]) mark.expanded.set(fold,true)
    arrange()
    return ()=>{
      generation.current++
      cancelAnimationFrame(scheduled.current)
    }
  },[index,width,scale,request,expanded])
  function open(href:string) {
    if (/^https?:\/\//i.test(href)) return show({kind:'web',url:href},p.id)
    if (href.startsWith('#') && !embedded) {
      try {jump(decodeURIComponent(href.slice(1)))} catch {notify('Enlace no válido.')}
      return
    }
    const local=path && localLink(path,href)
    if (!local) { notify('Enlace externo o fuera del proyecto.');return }
    if (local.path===path && local.anchor) return jump(local.anchor)
    documentPage(p,local.path,{anchor:local.anchor,replace:false})
  }
  function inlines(nodes:Inline[],level=0):ReactNode {
    if (level>16) return null
    return nodes.map((node,i)=>{
      switch(node.t) {
        case 'text': return node.text
        case 'break': return '\n'
        case 'image': case 'link': {
          const image=node.t==='image'
          return <Text key={i} style={{color:t.info,textDecorationLine:'underline'}} accessibilityRole="link"
            onPress={()=>open(image?node.src:node.href)}>{image?'▧ '+(node.alt||node.title||'Ver imagen'):inlines(node.children,level+1)}</Text>
        }
        case 'code': return <Text key={i} style={{fontFamily:fonts.mono,backgroundColor:t.hover,color:t.text}}>{node.text}</Text>
        default:return <Text key={i} style={{
          fontFamily:node.t==='strong'?fonts.strong:node.t==='kbd'?fonts.mono:undefined,
          fontStyle:node.t==='em'?'italic':undefined,
          backgroundColor:node.t==='mark'?t.accent+'44':node.t==='kbd'?t.hover:undefined,
          textDecorationLine:node.t==='del'?'line-through':node.t==='u'?'underline':undefined
        }}>{inlines(node.children,level+1)}</Text>
      }
    })
  }
  function blocks(nodes:Block[],level=0):ReactNode {
    if (level>14) return <Hint>Consulta el código para ver el resto.</Hint>
    return nodes.map((node,i)=>{
      const key=index!.keys.get(node)!
      const body=block(node,i,level,key)
      return <View key={key} onLayout={level || embedded ?undefined:e=>{
        positions.current.set(key,e.nativeEvent.layout.y)
        if (arranging.current) arrange()
      }}>{body}</View>
    })
  }
  function block(node:Block,i:number,level:number,key:string):ReactNode {
      switch (node.t) {
        case 'rule': return <Line key={i}/>
        case 'heading': return <View collapsable={false} ref={ref=>{
          if (ref) titles.current.set(node.id,ref)
          else titles.current.delete(node.id)
        }}><Label accessibilityRole="header" size={[22,22,18,16,15,14,14][node.level]} strong
          style={{textAlign:node.align ?? 'left',marginTop:i===0?0:4}}>{inlines(node.children)}</Label></View>
        case 'paragraph':return <Label key={i} selectable size={15} color={t.mid} style={{textAlign:node.align ?? 'left'}}>{inlines(node.children)}</Label>
        case 'details': {
          const revealed=pending.current!==undefined && index!.parents.get(pending.current)?.includes(key)
          const open=!!revealed || (mark.expanded.get(key)??node.open)
          return <Expand open={open} summary={inlines(node.summary)}
            toggle={()=>{mark.expanded.set(key,!open);toggle(n=>n+1)}}>{blocks(node.children,level+1)}</Expand>
        }
        case 'code':return <Card key={i} style={{backgroundColor:t.bg}}>
          {!!node.lang && <Hint style={{paddingTop:8,paddingHorizontal:12}} mono>{node.lang}</Hint>}
          <Scroll horizontal><Label selectable mono style={{padding:12}} size={13}>{node.text}</Label></Scroll>
        </Card>
        case 'list':return <View key={i} style={{gap:node.tight?6:11}}>
          {node.items.map((item,k)=><View key={k} style={[row,{alignItems:'flex-start'}]}>
            {item.checked===null?<Label size={15}>{node.ordered?(k+node.start)+'.':'•'}</Label>:
              <View accessibilityRole="checkbox" accessibilityState={{checked:item.checked,disabled:true}}
                style={[center,{width:19,height:19,borderWidth:1,borderRadius:6,borderColor:item.checked?t.accent:t.dim,backgroundColor:item.checked?t.accent:undefined}]}>
                {item.checked&&<Check size={14} color={t.bg}/>}</View>}
            <View style={[fill,{gap:6}]}>{blocks(item.children,level+1)}</View>
          </View>)}
        </View>
        case 'table':return <Scroll key={i} horizontal>
          <Card>{[node.head,...node.rows].map((r,k)=>
            <View key={k} style={[row,{gap:0,alignItems:'stretch',borderTopColor:t.line,borderTopWidth:k?1:0}]}>
              {r.map((v,j)=><Label key={j} size={14} selectable medium={!k} color={k?t.mid:t.text}
                style={{padding:10,width:168,textAlign:node.align[j]??'left'}}>{inlines(v)}</Label>)}
            </View>)}</Card>
        </Scroll>
        case 'quote':return <View key={i} style={{paddingLeft:14,borderLeftWidth:3,borderLeftColor:t.info,gap:9}}>
          {!!node.alert&&<Hint color={t.info} medium>{node.alert}</Hint>}{blocks(node.children,level+1)}
        </View>
      }
  }
  const body=doc?blocks(doc.blocks):embedded?<Label selectable>{text}</Label>:<Banner title="Documento demasiado complejo. Ábrelo en el editor para leer el texto."/>
  return embedded?<View style={{gap:12}}>{body}</View>:<ScrollView ref={list} style={fill} contentOffset={initial}
    onContentSizeChange={arrange} onScrollBeginDrag={cancel} scrollEventThrottle={48}
    onScroll={e=>record(e.nativeEvent.contentOffset.y)}>
    <View collapsable={false} ref={surface} style={[inset,{gap:14,paddingTop:16,paddingBottom:36}]}>{body}</View>
  </ScrollView>
}
