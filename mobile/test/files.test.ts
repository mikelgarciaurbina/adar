import assert from 'node:assert/strict'
import test from 'node:test'
import type { Data, Project } from '@adar/mobile-protocol'
import { beginCombination, buildTree, conflictDraft, incorporate, keepEndings, localLink, sensitive, staleCombination, unresolved, updateCombination, visibleTree } from '../src/features/fileModel'
import { pageAddress, privatePage } from '../src/features/webModel'
import { indexMarkdown, bookmark, recordPosition, readingY } from '../src/features/markdownPosition'
import { parseMarkdown } from '@adar/core/markdown'
import { bufferKey, pendingDestination, putAway, receiveFile, restrictBuffers, updateBuffer, useBuffers } from '../src/stores/buffers'

const listing:Data['files']={
  files:['README.md','src/api.ts','src/v2/util.ts','src/v1/util.ts','nested/.git/config'],
  folders:['dist'],ignored:['.env'],empty:['empty/'],unread:['docs/more'],repositories:['sdk'],truncated:false
}

test('Explorer sorts directories first, filters names and never opens hidden Git state',()=>{
  const tree=buildTree(listing,{staged:[{status:'modified',path:'src/api.ts'}],unstaged:[{path:'gone.ts',status:'deleted'}],conflicted:[],ahead:0,behind:0,branch:'main',upstream:null})
  const opened=visibleTree(tree,'',new Set(['src','src/v2']),'')
  assert.equal(opened[0].name,'dist')
  assert.equal(tree.byPath.get('src')?.status,'modified')
  assert.equal(tree.byPath.get('gone.ts')?.status,'deleted')
  assert.equal(tree.byPath.get('.env')?.ignored,true)
  assert.equal(tree.byPath.get('sdk')?.kind,'repository')
  assert.equal(tree.byPath.get('docs/more')?.lazy,true)
  assert.deepEqual(opened.filter(n=>n.name==='util.ts').map(n=>n.path),['src/v2/util.ts'])
  assert.equal(visibleTree(tree,'',new Set(),'util.ts').length,2)
  assert.equal(visibleTree(tree,'',new Set(),'config').length,0)
  assert.equal(visibleTree(tree,'src/v1',new Set(),'')[0].level,0)
})
test('Filename warnings and relative Markdown navigation stay scoped',()=>{
  for (const path of ['test/.env','a/.env.local','a/.ssh/config','app.key','credentials.ini','.npmrc']) assert.ok(sensitive(path),path)
  assert.equal(sensitive('src/payment.ts'),false)
  assert.deepEqual(localLink('docs/README.md','../images/a%20b.png#fig'),{path:'images/a b.png',anchor:'fig'})
  assert.equal(localLink('docs/README.md','/CONTRIBUTING.md')?.path,'CONTRIBUTING.md')
  for(const name of ['../../private','../.git/config','..%2f..%2fprivate','//outside','https://outside','file:///usr','javascript:alert(1)','\\foo','#hello']) assert.equal(localLink('docs/a.md',name),undefined,name)
  const doc=parseMarkdown('# Prueba\n\n<script>no</script>\n\n- [x] Hecho\n\n| A | B |\n|---|---|\n| 1 | 2 |')
  assert.equal(doc.headings[0].text,'Prueba')
  assert.equal(doc.blocks.some(x=>x.t==='table'),true)
  assert.equal(JSON.stringify(doc).includes('"no"'),false)
})
test('Web view never treats localhost, app schemes or the Adar API as an external site',()=>{
  const paired='https://100.64.0.10:43871'
  for(const host of ['localhost','dev.localhost','LOCALHOST.','127.0.0.1','[::1]','0.0.0.0','127.1']) assert.equal(pageAddress('http://'+host+':3000').kind,'local',host)
  for(const address of ['about:blank','file:///foo','javascript:foo','https://name:pw@example.org','https://foo.org\n/','adar://link']) assert.equal(pageAddress(address).kind,'unsafe')
  assert.equal(pageAddress(paired+'/v1/events',paired).kind,'adar')
  assert.equal(pageAddress('https://100.64.0.11:43871/v1/events',paired).kind,'adar')
  assert.equal(pageAddress('https://mac.example.org:43871/v1/events',paired).kind,'adar')
  assert.equal(pageAddress('https://example.org/'+'x'.repeat(4096)).kind,'unsafe')
  // The canonical address may exceed the cap after encoding Unicode.
  assert.equal(pageAddress('https://example.org/'+'á'.repeat(724)).kind,'unsafe')
  assert.equal(pageAddress('https://example.org/#'+'x'.repeat(4040)).kind,'external')
  assert.equal(pageAddress('http://[::ffff:127.0.0.1]/').kind,'local')
  assert.equal(pageAddress('http://0x7f000001/').kind,'local')
  assert.equal(pageAddress('https://example.org/hello?key={a|b}').kind,'external')
  assert.equal(pageAddress('https://foo.org./?x=3').kind,'external')
  assert.equal(pageAddress('https://100.64.0.10/dev',paired).kind,'external')
  for(const address of ['https://@example.org','https:///example.org','https://x/\u2067foo','https:// x','https://x\\evil']) {
    assert.equal(pageAddress(address).kind,'unsafe')
  }
  assert.equal(pageAddress('https://tiénda.example.org').kind,'external')
  assert.equal(pageAddress('https://example.org/page?src=adar').kind,'external')
})
test('A private alternative must be an explicit, independent HTTPS link to the same page on the paired IP',()=>{
  const local='http://localhost:5173/pagos'
  const paired='https://100.64.0.10:43871'
  const other='https://100.64.0.10:5173/pagos'
  assert.equal(privatePage(local,[local,other],paired),other)
  assert.equal(privatePage(local,[],paired),undefined)
  assert.equal(privatePage(local,[other]),undefined)
  for (const offered of [paired,other+'/extra',other+'?signature=x',other+'#token',other.replace(':5173',':5174'),
    other.replace('.10:', '.11:'),other.replace('https','http'),other.replace('/pagos','/otro')]) {
    assert.equal(privatePage(local,[offered],paired),undefined,offered)
  }
  assert.equal(privatePage('http://127.1:43871/',[paired],paired),undefined)
  assert.equal(privatePage(local+'?key=x',[other],paired),undefined)
})
test('Nonoverlapping changes survive both ways, overlap always asks for manual review',()=>{
  const source='a\nb\nc\n'
  const first='A\nb\nc\n'
  const last='a\nb\nC\n'
  assert.equal(incorporate(source,first,last),'A\nb\nC\n')
  assert.equal(incorporate(source,last,first),'A\nb\nC\n')
  assert.equal(incorporate(source,first,'aa\nb\nc\n'),undefined)
  assert.equal(incorporate(source,first,first),first)
  assert.equal(incorporate(source,'b\nc\n','a\nb\nc\nd\n'),'b\nc\nd\n')
  assert.equal(incorporate(source,'x\n'+source,'y\n'+source),undefined)
  assert.equal(incorporate('a\r\nb\r\n','A\r\nb\r\n','a\r\nB\r\n'),'A\r\nB\r\n')
})
test('Dirty files keep their own base and cursor. Only authorized buffers survive a permission change',()=>{
  const key=bufferKey('p','src/pay.ts')
  const file=(text:string,version:string)=>({text,version,size:text.length,bom:false})
  const current=()=>useBuffers.getState().all[key]
  receiveFile('p','src/pay.ts',undefined,file('base','1'))
  updateBuffer(key,{cursor:2,scroll:80})
  receiveFile('p','src/pay.ts',undefined,file('mac','2'))
  assert.equal(current().cursor,2)
  assert.equal(current().scroll,80)
  assert.equal(current().text,'mac')
  updateBuffer(key,{text:'mine'})
  receiveFile('p','src/pay.ts',undefined,file('other','3'))
  assert.equal(current().text,'mine')
  assert.equal(current().original,'mac')
  assert.equal(current().version,'2')
  receiveFile('p','src/pay.ts',undefined,file('other','3'),true)
  assert.equal(current().text,'other')
  receiveFile('other','secret','d',file('private','1'))
  restrictBuffers([{id:'p',available:true,grants:['files']}] as Project[])
  assert.deepEqual(Object.keys(useBuffers.getState().all),[key])
  restrictBuffers([])
  assert.deepEqual(useBuffers.getState().all,{})
})
test('A closed file keeps its place and not its text, unless there is something to save',()=>{
  const key=bufferKey('p','notes.md')
  const file=(text:string,version:string)=>({text,version,size:text.length,bom:false})
  const state=()=>useBuffers.getState()
  const open=()=>receiveFile('p','notes.md',undefined,file('SECRET','1'))
  open()
  updateBuffer(key,{text:'mine'})
  putAway(key)
  assert.equal(state().all[key].text,'mine')
  updateBuffer(key,{text:'SECRET',cursor:3,scroll:90,mode:'source',undo:'SECRET'})
  putAway(key)
  assert.equal(state().all[key],undefined)
  assert.ok(!JSON.stringify(state()).includes('SECRET'))
  open()
  assert.deepEqual([state().all[key].cursor,state().all[key].scroll,state().all[key].mode],[3,90,'source'])
  putAway(key)
  receiveFile('p','notes.md',undefined,file('other','2'))
  assert.deepEqual([state().all[key].cursor,state().all[key].mode],[0,'source'])
  putAway(key)
  restrictBuffers([])
  assert.deepEqual(state().places,{})
})
test('Late Mac acknowledgement preserves newer typing and an unavailable folder preserves authorized work',()=>{
  const text=(text:string,version:string)=>({text,version,size:text.length,bom:false})
  const key=bufferKey('p','draft','5')
  receiveFile('p','draft','5',text('before','1'))
  updateBuffer(key,{text:'my next change',submitted:{text:'saved once',version:'1'}})
  receiveFile('p','draft','5',text('saved once','2'))
  const file=useBuffers.getState().all[key]
  assert.equal(file.original,'saved once')
  assert.equal(file.text,'my next change')
  assert.equal(file.version,'2')
  updateBuffer(key,{merge:{version:'3',text:'manual work',local:file.text,remote:'remote'}})
  receiveFile('p','draft','5',text('saved elsewhere','4'))
  assert.equal(useBuffers.getState().all[key].merge?.text,'manual work')
  restrictBuffers([{id:'p',available:false,grants:['files']}] as Project[])
  assert.equal(useBuffers.getState().all[key].text,'my next change')
  restrictBuffers([{id:'p',available:true,grants:['status']}] as Project[])
  assert.deepEqual(useBuffers.getState().all,{})
})

test('Overlaps retain both proposals, ordinary Markdown underlines never count as conflict markers',()=>{
  const left='header\r\none\r\nfooter\r\n',right='header\r\ntwo\r\nfooter\r\n'
  const manual=conflictDraft(left,right)
  assert.ok(unresolved(manual))
  assert.ok(manual.includes('one\r\n') && manual.includes('two\r\n'))
  assert.equal(manual.match(/header/g)?.length,1)
  assert.ok(!unresolved('Title\n=======\nbody'))
  assert.equal(incorporate('a\nb\n','a\n','a\nB\n'),undefined)
  assert.equal(incorporate('a\nb\n','A\nb\n','a\nB\n'),'A\nB\n')
  assert.equal(incorporate('a\nb\n','A\nb\n','a\nextra\nb\n'),undefined)
})
test('A line both sides removed from, or added to, a run of equal ones is not removed or added twice',()=>{
  const j=(lines:string)=>lines.split(' ').map(line=>line+'\n').join('')
  assert.equal(incorporate(j('a c y y b b b d b x d d d c y'),j('c y y b b d b x d d d c y'),j('a c y y b b d b x d d d c y')),undefined)
  assert.equal(incorporate(j('a b b d'),j('A b b b d'),j('a b b b d')),undefined)
  assert.equal(incorporate(j('} a a a - a } a a b a b } }'),j('} a a - a a } a a b a b } }'),j('} a a a - a a } a a b a } }')),undefined)
  // Two replaced lines, or changes in other places, are still combined.
  assert.equal(incorporate(j('b b b'),j('c b b'),j('b b d')),j('c b d'))
  assert.equal(incorporate(j('x b b d'),j('y b b d'),j('x b d')),j('y b d'))
  assert.equal(incorporate(j('a b c d e'),j('b c d e'),j('a b c d')),j('b c d'))
})
test('Typing after leaving the comparison and later Mac changes cannot be overwritten by a stale combination',()=>{
  const data=(text:string,version:string)=>({text,version,size:text.length,bom:false})
  const local='top\nleft\nfooter\n'
  const remote='top\nright\nfooter\n'
  const merge={local,remote,text:'top\nreviewed\nfooter\n',version:'2'}
  const edited='Top\nleft\nfooter\n'
  const latest=data('top\nright\nFooter\n','3')
  assert.ok(staleCombination(merge,edited,data(remote,'2')))
  assert.ok(staleCombination(merge,local,latest))
  const rebased=updateCombination(merge,edited,latest)
  // Related edits may need a second decision but none may disappear.
  for(const part of ['Top','reviewed','Footer']) assert.ok(rebased.text.includes(part))
  assert.ok(!staleCombination(rebased,edited,latest))
  const conflict=updateCombination(merge,local,data('top\nchanged\nfooter\n','1'))
  assert.ok(unresolved(conflict.text) && conflict.text.includes('changed') && conflict.text.includes('reviewed'))
})
test('Markdown links decode exactly one anchor and never decode a scheme into an authorized file',()=>{
  assert.deepEqual(localLink('docs/intro.md','../API.md#instalaci%C3%B3n'),{path:'API.md',anchor:'instalación'})
  for (const href of ['%2f%2fhost/a','%68ttps%3A/foo','a#%zz']) assert.equal(localLink('docs/a.md',href),undefined)
})
test('Only genuinely shared edits need manual decisions and untouched proposals can be recalculated',()=>{
  const text=(text:string,version:string)=>({text,version,size:text.length,bom:false})
  const base='const total = 90\nconst currency = "EUR"\n\nuse(total)\n'
  const mine=base.replaceAll('total','suma')
  const theirs=base.replace('90','120')
  const initial=beginCombination(base,mine,text(theirs,'2'))
  assert.ok(unresolved(initial.text))
  assert.equal(initial.text.match(/currency/g)?.length,1)
  assert.ok(initial.text.includes('suma = 90') && initial.text.includes('total = 120'))
  assert.ok(initial.text.endsWith('use(suma)\n') && !initial.text.includes('use(total)'))
  const next=updateCombination(initial,mine,text(base,'3'),base)
  assert.equal(next.text,mine)
  assert.equal(incorporate(base,mine,base.replace('EUR','USD')),mine.replace('EUR','USD'))
  assert.equal(incorporate(base,mine,mine.replace('EUR','USD')),undefined)
})
test('Save a copy protects other pending mobile edits, even under a different spelling of the same Mac path',()=>{
  const text='a'
  const f={text,size:1,bom:false,version:'1'}
  receiveFile('p','src/Pagos.ts',undefined,f)
  const key=bufferKey('p','src/Pagos.ts')
  const lookup=(path:string)=>pendingDestination('p',path)
  assert.ok(!lookup('src/pagos.ts'))
  updateBuffer(key,{text:'b'})
  assert.ok(lookup('src/pagos.ts'))
  assert.ok(!lookup('docs/pagos.ts'))
  assert.ok(!pendingDestination('other','src/pagos.ts'))
  updateBuffer(key,{text:'a',submitted:{text:'b',version:'1'}})
  assert.ok(lookup('src/Pagos.ts'))
  restrictBuffers([])
})

test('Reading position follows the same paragraph or its neighbors when the Mac prepends and rewrites blocks',()=>{
  const text='# Title\n\nIntro\n\n## Content\n\nActive paragraph\n\nSee also\n'
  const first=indexMarkdown(parseMarkdown(text))
  const original=new Map(first.order.map((key,i)=>[key,i*80]))
  const reading=bookmark()
  recordPosition(reading,first.order,original,251)
  const updated=indexMarkdown(parseMarkdown('New notice\n\n'+text))
  const taller=new Map(updated.order.map((key,i)=>[key,i*100]))
  assert.equal(readingY(reading,taller),411)
  const rewritten=indexMarkdown(parseMarkdown('New notice\n\n'+text.replace('Active','Rewritten')))
  assert.equal(readingY(reading,new Map(rewritten.order.map((key,i)=>[key,i*80]))),331)
  recordPosition(reading,first.order,original,0)
  assert.equal(readingY(reading,taller),0)
})
test('Index jumps can open the matching collapsed details after a preceding edit',()=>{
  const text='<details>\n<summary>Pasos adicionales</summary>\n\n### Verificación\n\nTexto del apartado\n\n</details>\n\n> ### Seguridad\n>\n> Una nota'
  const ids=indexMarkdown(parseMarkdown(text)).parents
  assert.ok(ids.get('verificación')?.length)
  assert.deepEqual(ids.get('seguridad'),[])
  assert.deepEqual(indexMarkdown(parseMarkdown('## Antes\n\n'+text)).parents.get('verificación'),ids.get('verificación'))
})

test('An identical separator at the same row does not establish that the item above stayed there',()=>{
  const base='a\non\nb\non\nc\non\n'
  const mobile='b\non\nc\non\nd\non\n'
  const remote='a\non\nb\noff\nc\non\n'
  assert.equal(incorporate(base,mobile,remote),undefined)
  assert.equal(incorporate(base,remote,mobile),undefined)
})
test('A multiline combination preserves existing mixed line endings even around a new paragraph',()=>{
  const mixed='red\r\ngreen\nblue\rend'
  assert.equal(keepEndings(mixed,'red\nGreen\nblue\nend'),'red\r\nGreen\nblue\rend')
  assert.equal(keepEndings(mixed,'red\ngreen\nmore\nblue\nend'),'red\r\ngreen\nmore\nblue\rend')
  assert.equal(keepEndings(mixed,'red\nblue\nend'),'red\r\nblue\rend')
})
