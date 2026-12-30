import type { AgentRequest } from '@adar/mobile-protocol'

// What a request of Claude Code contains, in words. One tap may answer it
// only where all of it can be read, so nothing here is ever left out: an
// argument Adar does not know appears under its own name.
export interface Detail { key:string; label:string; value:string; code:boolean; risky?:boolean }
export interface Asked {
  title:string
  /** The command, or the file's path. */
  main:string
  details:Detail[]
  /** Short, common characters only: it can be read at a glance. */
  plain:boolean
}

const titles={Bash:'Claude Code pide permiso',Read:'Claude Code pide leer un archivo',
  Edit:'Claude Code pide editar un archivo',Write:'Claude Code pide escribir un archivo',AskUserQuestion:'Claude Code pregunta'}
const labels:Record<string,string>={
  description:'Explicación de Claude',timeout:'Tiempo máximo',run_in_background:'En segundo plano',
  dangerouslyDisableSandbox:'Sin el aislamiento de Claude Code',offset:'Desde la línea',limit:'Líneas',pages:'Páginas',
  old_string:'Texto que quita',new_string:'Texto que pone',replace_all:'En todo el archivo',content:'Contenido'
}

// The Mac already refuses invisible and right-to-left controls. Give a shape
// to every other character that draws nothing or looks like a plain space.
export const visible=(text:string)=>text.replace(/[^\S\n ]|[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u034f\u115f\u1160\u2800\u3164\uffa0]/g,
  c=>c==='\t'?'⇥\t':'⟨U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0')+'⟩')

// An allowlist: Latin letters, digits and ordinary punctuation. Anything
// else, a long gap or a blank line that could push the end of a command away
// from its start, is read in full before it can be allowed.
const glance=(text:string)=>/^[\n\x20-\x7e\xa1-\xac\xae-\u024f\u2013\u2014\u2018-\u201d\u2026\u20ac]+$/.test(text.normalize('NFC')) &&
  !/ {3}|\n\s*\n|^\s|\s$/.test(text)

function detail(key:string,value:unknown):Detail {
  const text=typeof value==='string'
  return {key,label:labels[key] ?? visible(key),code:text && key!=='description',
    ...(key==='dangerouslyDisableSandbox' && value!==false?{risky:true}:{}),
    value:text?visible(value):value===true?'sí':value===false?'no':
      key==='timeout' && typeof value==='number'?(value/1000).toLocaleString('es',{maximumFractionDigits:3})+' s':
      visible(JSON.stringify(value,null,2))}
}

export function asked({tool,args,cwd}:Pick<AgentRequest,'tool'|'args'|'cwd'>):Asked {
  const title=titles[tool]
  const raw:Asked={title,main:visible(args),details:[],plain:false}
  let input:Record<string,unknown>
  try { input=JSON.parse(args) } catch { return raw }
  const name=tool==='Bash'?'command':'file_path'
  if (!input || typeof input!=='object' || Array.isArray(input) || typeof input[name]!=='string') return raw
  const {[name]:source,...rest}=input as Record<string,unknown> & {[k in typeof name]:string}
  const details=Object.entries(rest).map(([key,value])=>detail(key,value))
  const path=tool==='Bash'?source:insideFolder(source,cwd)
  return {title,main:visible(path),details,plain:glance(source) &&
    (tool==='Bash' || !source.includes('\n')) &&
    details.every(d=>glance(d.label) && glance(d.value) && !d.value.includes('\n'))}
}
// Only a path that plainly stays inside the folder is written from it.
export function insideFolder(path:string,cwd:string) {
  const root=cwd.replace(/\/+$/,'')+'/'
  const rest=path.startsWith(root)?path.slice(root.length):''
  return rest && !rest.split('/').some(part=>!part || part==='.' || part==='..')?rest:path
}
// The Mac names a project after its own folder.
export const elsewhere=(cwd:string,project:string)=>cwd.split('/').filter(Boolean).at(-1)!==project

// Rows a text takes at a number of characters each, with some room for the
// words that wrap early.
export function textRows(text:string,columns:number) {
  const width=Math.max(8,columns*.86)
  return text.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/width)),0)
}
interface Room { columns:number; rows:number }
export function fits({plain,main,details}:Asked,{columns,rows}:Room) {
  return plain && rows>=textRows(main,columns)+details.reduce((n,d)=>n+textRows(d.label+': '+d.value,columns),0)
}
// What the card says in place of what it cannot show whole.
export function unread({details}:Asked) {
  const names=details.map(d=>(d.label[0].toLowerCase()+d.label.slice(1)).slice(0,40))
  return (names.length?'Incluye también '+names.slice(0,4).join(', ')+(names.length>4?' y '+(names.length-4)+' más':'')+'. ':'')+
    'Léela completa antes de permitirla.'
}
export function questionFits({text,options}:NonNullable<AgentRequest['question']>,{columns,rows}:Room) {
  // Each option is a row to tap, taller than a line of text.
  return rows>=textRows(text,columns)+options.reduce((n,o)=>
    n+Math.max(2,textRows(o.label,columns)+(o.description?textRows(o.description,columns*1.15):0)+.5),0)
}

// The card can appear or change under a finger that was going to something
// else. Nobody has read a new request in this time.
export const settled=(shown:number,now:number)=>now-shown>=600
