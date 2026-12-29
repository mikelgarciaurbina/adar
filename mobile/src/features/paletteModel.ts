type Entry={label:string;note?:string}
function fold(s:string) {return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')}

// Exact names come before prefixes. A project name present in a note
// should not make a command the default choice for that project.
export function matchActions<T extends Entry>(items:T[],text:string,notes=true) {
  const term=fold(text.trim())
  if (!term) return items
  const exact:T[]=[],prefix:T[]=[],part:T[]=[],other:T[]=[]
  for (const item of items) {
    const title=fold(item.label)
    if (title===term) exact.push(item)
    else if (title.startsWith(term)) prefix.push(item)
    else if (title.includes(term)) part.push(item)
    else if (notes && item.note && fold(item.note).includes(term)) other.push(item)
  }
  return [...exact,...prefix,...part,...other]
}

export function matchingFiles(files:string[],text:string) {
  if (text.trim().length<2) return []
  const term=fold(text.trim())
  const paths:string[]=[]
  for (const path of files) {
    if (path.endsWith('/') || !fold(path).includes(term)) continue
    paths.push(path)
    if (paths.length===30) break
  }
  return paths
}
