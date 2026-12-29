// Standalone parsers shared with the local editor. This bundle runs in Hermes,
// has no DOM, and returns only offsets into the input, never replacement text.
import { highlightTree, tagHighlighter, tags } from '@lezer/highlight'
import { parser as javascript } from '@lezer/javascript'
import { parser as json } from '@lezer/json'
import { parser as markdown } from '@lezer/markdown'
import { parser as html } from '@lezer/html'
import { parser as css } from '@lezer/css'
import { parser as python } from '@lezer/python'
import { parser as rust } from '@lezer/rust'
import { parser as java } from '@lezer/java'
import { parser as go } from '@lezer/go'
import { parser as yaml } from '@lezer/yaml'
import { parser as cpp } from '@lezer/cpp'

const jsx=javascript.configure({dialect:'jsx'})
const ts=javascript.configure({dialect:'ts'})
const tsx=javascript.configure({dialect:'ts jsx'})
function language(path:string) {
  switch (path.toLowerCase().split('.').pop()) {
    case 'js': case 'jsx': case 'mjs': case 'cjs': return jsx
    case 'ts': case 'mts': case 'cts': return ts
    case 'tsx': return tsx
    case 'json': case 'jsonc': case 'json5': return json
    case 'md': case 'mdx': case 'markdown': return markdown
    case 'html': case 'htm': case 'svg': case 'vue': return html
    case 'css': case 'scss': return css
    case 'py': case 'pyi': return python
    case 'rs': return rust
    case 'java': return java
    case 'go': return go
    case 'yaml': case 'yml': return yaml
    case 'c': case 'cc': case 'cpp': case 'cxx': case 'h': case 'hpp': return cpp
  }
}
const style=tagHighlighter([
  {tag:[tags.keyword,tags.modifier,tags.operatorKeyword],class:'keyword'},
  {tag:[tags.attributeValue,tags.string,tags.regexp],class:'string'},
  {tag:[tags.number,tags.bool,tags.null,tags.typeName,tags.className],class:'literal'},
  {tag:[tags.function(tags.variableName),tags.function(tags.propertyName),tags.tagName,tags.heading],class:'function'},
  {tag:[tags.definition(tags.propertyName),tags.attributeName],class:'field'},
  {tag:tags.comment,class:'comment'}
])

export type Color='keyword'|'string'|'literal'|'function'|'field'|'comment'
export type Span=[number,number,Color]

export function lex(path:string,text:string) {
  const languageParser=language(path)
  const spans:Span[]=[]
  if (languageParser && text.length<=12288)
    highlightTree(languageParser.parse(text),style,(from,to,cls)=>spans.push([from,to,cls.split(' ')[0] as Color]))
  return spans
}
