import { wordDiff, type Range } from '@adar/core/wordDiff'
import type { Color, Span, lex } from '../../views/lex'

type Source=string|{content:string;type?:'add'|'del'|'context'}
export type LineStyle=(index:number,old?:boolean)=>Span[]
export type Piece={value:string;color?:Color;changed:boolean}

const empty:Span[]=[]
const group=24
const maxLine=1024
// Parse just the requested window of each version. Removed text must not
// change the syntax of the new side, e.g. by opening a multiline comment.
// The cache belongs to one mounted file, not to the app or the account.
export function syntax(path:string,lines:Source[],parse:typeof lex):LineStyle {
  const cache=new Map<number,Span[][]>()
  function block(start:number,old:boolean) {
    const texts:string[]=[]
    for (let i=start;i<Math.min(lines.length,start+group);i++) {
      const row=lines[i]
      const text=typeof row==='string'?row:row.type===(old?'add':'del')?'':row.content
      texts.push(text.length>maxLine?'':text)
    }
    const document=texts.join('\n')
    if (!document || document.length>12288) return []
    let spans:Span[]
    try { spans=parse(path,document) } catch { return [] }
    let base=0, cursor=0
    return texts.map(text=>{
      const end=base+text.length, row:Span[]=[]
      while (cursor<spans.length && spans[cursor][0]<end) {
        const [from,to,color]=spans[cursor]
        if (to>base && text) row.push([Math.max(0,from-base),Math.min(text.length,to-base),color])
        if (to>end) break
        cursor++
      }
      base=end+1
      return row.length && row.length<=96 ? row : empty
    })
  }
  return (index,old=false)=>{
    if (index<0 || index>=lines.length) return empty
    const start=index-index%group
    const key=old?-start-1:start
    if (!cache.has(key)) {
      if (cache.size>=32) cache.delete(cache.keys().next().value!)
      cache.set(key,block(start,old))
    }
    return cache.get(key)?.[index-start] ?? empty
  }
}

export function changedRanges(text:string,peer?:string,old=false):Range[] {
  if (peer==null) return []
  // Compute in Desktop's canonical order even when rendering the right side.
  const ranges=(old?wordDiff(text,peer)?.a:wordDiff(peer,text)?.b)??[]
  return ranges.length<=96?ranges:[]
}

// Compose two lists of sorted, non-overlapping intervals. Always slice the
// source itself, including all indentation, tabs, spaces and original Unicode.
export function pieces(text:string,tokens:Span[],changes:Range[]) {
  const result:Piece[]=[]
  let pos=0,t=0,c=0
  while (pos<text.length) {
    while (tokens[t]?.[1]<=pos) t++
    while (changes[c]?.[1]<=pos) c++
    const token=tokens[t], change=changes[c]
    const styled=token?.[0]<=pos, changed=change?.[0]<=pos
    const end=Math.min(text.length,token?.[styled?1:0]??Infinity,change?.[changed?1:0]??Infinity)
    if (end<=pos) return [{value:text,changed:false,color:undefined}]
    result.push({value:text.slice(pos,end),color:styled?token[2]:undefined,changed})
    pos=end
  }
  return result
}
