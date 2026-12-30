import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view'
import { history, historyField, defaultKeymap, historyKeymap, indentMore, indentWithTab, undo, redo } from '@codemirror/commands'
import { syntaxHighlighting, HighlightStyle, bracketMatching, indentUnit } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { javascript } from '@codemirror/lang-javascript'
import { markdown } from '@codemirror/lang-markdown'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { java } from '@codemirror/lang-java'
import { go as golang } from '@codemirror/lang-go'
import { sql } from '@codemirror/lang-sql'
import { yaml } from '@codemirror/lang-yaml'
import { cpp } from '@codemirror/lang-cpp'
import { SearchQuery, findNext, findPrevious, replaceAll, replaceNext, selectNextOccurrence, search, setSearchQuery } from '@codemirror/search'
import { listen, root, tell as post } from './channel'
import { indentFor } from '../../packages/core/indent'
import { asLF, endings, type EditorPosition, type Endings } from '../src/features/editorModel'

interface Options extends EditorPosition {
  type: 'init' | 'prefs' | 'find' | 'replace' | 'count' | 'replaceAll' | 'next' | 'undo' | 'redo' | 'goto' | 'tab' | 'insert' | 'sync' | 'ask' | 'save' | 'blur' | 'reload' | 'ack' | 'unlock'
  instance?:number
  text?: string
  revision?:number
  serial?:number
  target?:string
  request?:number
  freeze?:boolean
  path?: string
  cursor?: number
  scroll?: number
  size?: number
  dark?: boolean
  editable?: boolean
  wrap?: boolean
  search?: string
  replace?: string
  caseSensitive?: boolean
  wholeWord?: boolean
  back?: boolean
  line?: number
  column?: number
}
function language(path: string): Extension {
  switch (path.toLowerCase().split('.').pop()) {
    case 'js': case 'jsx': case 'mjs': case 'cjs': return javascript({ jsx: true })
    case 'ts': case 'tsx': case 'mts': return javascript({ typescript: true, jsx: true })
    case 'json': case 'jsonc': return json()
    case 'md': case 'mdx': case 'markdown': return markdown()
    case 'html': case 'htm': return html()
    case 'css': case 'scss': return css()
    case 'py': return python()
    case 'rs': return rust()
    case 'java': return java()
    case 'go': return golang()
    case 'sql': return sql()
    case 'yaml': case 'yml': return yaml()
    case 'c': case 'cpp': case 'h': return cpp()
    default: return []
  }
}

const options = new Compartment()
function preferences(o: Options): Extension {
  const bg = o.dark ? '#0c0c0c' : '#fbfaf8'
  const fg = o.dark ? '#f5f5f5' : '#191916'
  const accent = o.dark ? '#c5f56a' : '#3f6a06'
  const muted = o.dark ? '#989898' : '#6a6a67'
  const selection = o.dark ? '#364928' : '#d3e8b3'
  const panel = o.dark ? '#1b1b1b' : '#f0efed'
  return [
    EditorState.readOnly.of(!o.editable), EditorView.editable.of(!!o.editable),
    o.wrap ? EditorView.lineWrapping : [],
    EditorView.theme({
      '&': { height: '100%', color: fg, backgroundColor: bg, fontSize: (o.size ?? 14) + 'px' },
      '.cm-scroller': { fontFamily: 'Geist,Symbols,monospace', lineHeight: '1.55', overflow: 'auto', paddingBottom: '48px' },
      '.cm-content': { caretColor: accent, padding: '10px 0' },
      '.cm-line': { padding: '0 10px' },
      '.cm-gutters': { backgroundColor: bg, color: muted, border: 'none' },
      '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 10px', minWidth: '34px' },
      '.cm-cursor': { borderLeftColor: accent },
      '.cm-activeLine,.cm-activeLineGutter': { backgroundColor: panel },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection, .cm-searchMatch': { backgroundColor: selection }
    }, { dark: o.dark }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: o.dark ? '#c2a8ff' : '#7441a6' },
      { tag: [tags.string, tags.attributeValue, tags.heading], color: accent },
      { tag: [tags.number, tags.bool, tags.null], color: o.dark ? '#ffae76' : '#ad4b05' },
      { tag: [tags.typeName, tags.function(tags.variableName), tags.tagName], color: o.dark ? '#65b6ff' : '#005fa8' },
      { tag: tags.comment, color: muted }
    ]))
  ]
}

let view: EditorView | undefined
let instance = 0
let separator:Endings='\n'
let original=''
function tell(type:string,value?:unknown) { post(type,value,instance) }
let revision = 0
let serial = 0
let acknowledged = 0
let frozen = false
let latest: Options = {type:'prefs'}
function configure() {
  if (!view) return
  view.dispatch({effects:options.reconfigure(preferences(frozen || separator==='mixed'?{...latest,editable:false}:latest))})
}
let last = 0
function serialize(state:EditorState) {
  return separator==='mixed' ? original : state.doc.sliceString(0,state.doc.length,separator)
}
const fields={history:historyField}
function historyJSON(state:EditorState) {
  const {done,undone}=state.toJSON(fields).history
  // Large paste operations can dwarf the whole file. Keep only a suffix
  // of consecutive entries that fits the in-memory restoration budget.
  const recent=(events:unknown[])=>{
    let remaining=128_000, from=events.length
    while (from && (remaining-=JSON.stringify(events[from-1]).length+1)>0) from--
    return events.slice(from)
  }
  return JSON.stringify({done:recent(done),undone:recent(undone)})
}
function sync() {
  clearTimeout(waiting)
  waiting=0
  if (!view) return
  const { state, scrollDOM } = view
  const cursor = state.selection.main.head
  const line = state.doc.lineAt(cursor)
  const block=view.lineBlockAtHeight(scrollDOM.scrollTop)
  tell('state', { revision, serial, cursor, ranges:state.selection.toJSON(),
    selection: state.sliceDoc(state.selection.main.from, Math.min(state.selection.main.to, state.selection.main.from+500)),
    scroll: scrollDOM.scrollTop, left:scrollDOM.scrollLeft, top:block.from, gap:scrollDOM.scrollTop-block.top,
    line: line.number, column: cursor - line.from + 1,
    ...(serial!==acknowledged ? { text:serialize(state), undo:historyJSON(state) } : {}) })
}
// Each change sends the whole text and its history to the app. With a long
// file do it when the typing pauses, or every two seconds. Saving, leaving
// and losing the focus still send it at once.
let waiting=0, since=0
function schedule() {
  if (view && serial!==acknowledged && view.state.doc.length>50_000) {
    const now=performance.now()
    if (!waiting) since=now
    clearTimeout(waiting)
    waiting=window.setTimeout(sync,Math.max(0,Math.min(350,since+2000-now)))
    return
  }
  if (last) return
  last = requestAnimationFrame(() => { last = 0; sync() })
}
function go(line: number, column = 1) {
  if (!view) return
  const row = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, line)))
  const anchor = Math.min(row.to, row.from + Math.max(0, column - 1))
  view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) })
}
function save() { sync(); tell('save'); return true }

let settling=0
function settle(m:Options) {
  if (!view) return
  const ticket=++settling
  const start=performance.now()
  let observed=serial
  const wait=!!m.freeze || view.composing
  if (wait) view.contentDOM.blur()
  // After blur the Android keyboard can deliver a final composition
  // transaction. Freeze only once that transaction has been consumed.
  function finish() {
    if (ticket!==settling || !view) return
    if (view.composing || serial!==observed) {
      if (performance.now()-start>1750) {
        tell('synced',{revision,serial,request:m.request,frozen:false,busy:true})
        return
      }
      observed=serial
      setTimeout(finish,40)
      return
    }
    if (m.freeze && !frozen) {frozen=true;configure()}
    sync()
    tell('synced',{revision,serial,request:m.request,frozen})
  }
  if (wait) setTimeout(finish,60)
  else finish()
}
document.addEventListener('visibilitychange',()=>{if (document.hidden) sync()})
window.addEventListener('pagehide',sync)

listen<Options>(m => {
  if (m.type === 'init') {
    settling++
    if (last) {cancelAnimationFrame(last);last=0}
    clearTimeout(waiting)
    waiting=0
    view?.destroy()
    instance=m.instance ?? 0
    revision=m.revision ?? 0
    serial = acknowledged = 0
    frozen = false
    latest = m
    const text = m.text ?? ''
    separator=endings(text)
    original=separator==='mixed'?text:''
    const doc=asLF(text)
    const indent=indentFor(m.path ?? '',doc)
    const extensions = [
        indentUnit.of(indent.tabs?'\t':' '.repeat(indent.size)), EditorState.tabSize.of(indent.tabs?indent.size:Math.max(2,indent.size)),
        lineNumbers(), history({minDepth:40}), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(),
        bracketMatching(), search(), EditorState.allowMultipleSelections.of(true),
        EditorState.changeFilter.of(tr=>{
          if (!tr.docChanged) return true
          if (frozen || separator==='mixed' || tr.startState.readOnly) return false
          if (tr.newDoc.length<=5_242_880) return true
          tell('limit')
          return false
        }),
        keymap.of([{ key: 'Mod-s', run: save }, { key: 'Mod-d', run: selectNextOccurrence }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
        EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', 'aria-label': 'Editor' }),
        options.of(preferences(separator==='mixed'?{...m,editable:false}:m)), language(m.path ?? ''),
        EditorView.updateListener.of(u => {
          if (u.docChanged) serial++
          if (u.selectionSet || u.docChanged) schedule()
        })
    ]
    let state:EditorState|undefined
    if (m.ranges) {
      try {
        state=EditorState.fromJSON({doc,selection:m.ranges,...(m.undo?{history:JSON.parse(m.undo)}:{})},{extensions},fields)
      } catch { /* A bad selection or checkpoint must never obscure a document. */ }
    }
    state??=EditorState.create({doc,selection:{anchor:Math.max(0,Math.min(doc.length,m.cursor ?? 0))},extensions})
    view = new EditorView({ state, parent: root })
    view.scrollDOM.addEventListener('scroll', schedule)
    view.contentDOM.addEventListener('blur',()=>waiting?sync():schedule())
    if (m.line) go(m.line, m.column)
    else {
      view.scrollDOM.scrollLeft = m.left ?? 0
      // CodeMirror compensates for the difference between estimated and
      // measured line heights. A preliminary pixel scroll would be applied
      // again as a correction after restoring the measured anchor below.
      if (m.top===undefined) view.scrollDOM.scrollTop=m.scroll ?? 0
      if (m.top!==undefined) {
        const top=Math.max(0,Math.min(doc.length,m.top))
        view.requestMeasure({
          read:v=>v.lineBlockAt(top).top+(m.gap??0),
          write:(y,v)=>{v.scrollDOM.scrollTop=y;v.scrollDOM.scrollLeft=m.left??0}
        })
      }
    }
    schedule()
    return
  }
  if (!view || instance!==(m.instance ?? 0)) return
  switch (m.type) {
    case 'prefs': latest=m; configure(); break
    case 'unlock': settling++; frozen=false;configure();break
    case 'ack':
      if (revision===m.revision && m.serial!==undefined && m.serial<=serial) acknowledged=Math.max(acknowledged,m.serial)
      break
    case 'reload':
      // Freeze the actual DOM buffer before admitting a newer Mac version.
      // React may have requested this just as a keystroke arrived.
      if (m.revision!==revision || frozen || view.composing) { tell('defer',revision);break }
      if (serialize(view.state)!==m.text) { sync();tell('defer',revision);break }
      frozen=true
      configure()
      sync()
      tell('reload',{revision,target:m.target,serial})
      break
    case 'undo': if (!view.state.readOnly) undo(view); break
    case 'redo': if (!view.state.readOnly) redo(view); break
    case 'sync': settle(m);break
    case 'insert':
      if (!view.state.readOnly && m.text) {
        view.dispatch(view.state.replaceSelection(m.text))
        view.focus()
      }
      break
    case 'goto': go(m.line ?? 1, m.column); break
    case 'find': case 'count': case 'replace': case 'replaceAll': {
      if (m.type==='replaceAll' && (m.revision!==revision || m.serial!==serial || view.composing)) {
        tell('stale')
        break
      }
      const query = new SearchQuery({ search: m.search ?? '', replace: m.replace ?? '', caseSensitive:m.caseSensitive,
        wholeWord:m.wholeWord,literal: true })
      view.dispatch({ effects: setSearchQuery.of(query) })
      if (!query.valid) break
      if (m.type === 'count') {
        const cursor=query.getCursor(view.state)
        let n=0,total=view.state.doc.length
        for(let item=cursor.next();!item.done;item=cursor.next()) {
          if ((item.value as {precise?:boolean}).precise===false) continue
          n++
          total+=query.replace.length-(item.value.to-item.value.from)
          if (n>25_000 || total>5_242_880) break
        }
        tell('counted',{request:m.request,n,revision,serial,large:n>25_000 || total>5_242_880})
      } else if (m.type === 'find') tell('found', m.back ? findPrevious(view) : findNext(view))
      else if (!view.state.readOnly) tell('found', m.type === 'replace' ? replaceNext(view) : replaceAll(view))
      break
    }
    case 'next': selectNextOccurrence(view); break
    case 'tab':
      if (!view.state.readOnly) {
        if (view.state.selection.ranges.some(r=>!r.empty)) indentMore(view)
        else view.dispatch(view.state.replaceSelection(view.state.facet(indentUnit)))
        view.focus()
      }
      break
    case 'ask': sync(); tell('ask'); break
    case 'save': save(); break
    case 'blur': view.contentDOM.blur(); if (waiting) sync(); break
  }
})
