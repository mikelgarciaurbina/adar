import type { Block, MarkdownDoc } from '@adar/core/markdown'

export interface Bookmark {
  y:number
  anchors:{key:string;offset:number}[]
  expanded:Map<string,boolean>
}
export const bookmark=():Bookmark=>({y:0,anchors:[],expanded:new Map()})

// Headings have the same slug as in Desktop. Give the other top-level
// blocks stable keys even if a paragraph or a heading is inserted above.
function identity(b:Block) {
  if (b.t==='heading') return 'h:'+b.id
  const source=JSON.stringify(b.t==='details'?b.summary:b)
  let id=0
  for (let i=0;i<source.length;i++) id=(Math.imul(id,31)+source.charCodeAt(i))|0
  return b.t+':'+source.length+':'+id
}
export function indexMarkdown(doc:MarkdownDoc) {
  const keys=new Map<Block,string>()
  const parents=new Map<string,string[]>()
  function index(nodes:Block[],prefix:string,folds:string[]) {
    const occurrences=new Map<string,number>()
    for(const node of nodes) {
      const id=identity(node)
      const n=(occurrences.get(id)??0)+1
      occurrences.set(id,n)
      const key=prefix+id+':'+n
      keys.set(node,key)
      if (node.t==='heading') parents.set(node.id,folds)
      else if (node.t==='details') index(node.children,key+'/',[...folds,key])
      else if (node.t==='quote') index(node.children,key+'/',folds)
      else if (node.t==='list') node.items.forEach((item,i)=>index(item.children,key+'/'+i+'/',folds))
    }
  }
  index(doc.blocks,'',[])
  return {keys,parents,order:doc.blocks.map(b=>keys.get(b)!)}
}

export function recordPosition(mark:Bookmark,order:string[],positions:Map<string,number>,y:number) {
  mark.y=Math.max(0,y)
  mark.anchors=[]
  if (mark.y<2) return
  let i=0
  for (let k=0;k<order.length;k++) {
    const at=positions.get(order[k])
    if (at===undefined) continue
    if (at>y+10) break
    i=k
  }
  // Neighboring blocks are fallbacks if the paragraph itself is rewritten.
  for(const k of [i,i+1,i-1,i+2,i-2]) {
    const key=order[k],at=positions.get(key)
    if (at!==undefined) mark.anchors.push({key,offset:y-at})
  }
}
export function readingY(mark:Bookmark,positions:Map<string,number>) {
  for (const {key,offset} of mark.anchors) {
    const at=positions.get(key)
    if (at!==undefined) return Math.max(0,at+offset)
  }
  return mark.y
}
