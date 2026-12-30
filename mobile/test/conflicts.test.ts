import assert from 'node:assert/strict'
import test from 'node:test'
import type { Data,Workspace } from '@adar/mobile-protocol'
import {hasConflictMarkers,parseConflicts} from '@adar/core/conflicts'
import {foldRows,forInput,initial,observedFiles,parseFile,preview,resolutionState,resultRows,selectVersion,sideRows,sideTitle,type ReadRow,type Resolution} from '../src/features/conflictModel'

const section=(label:string,size=7)=>'<'.repeat(size)+' topic\n'+label+' local\n'+'='.repeat(size)+'\n'+label+' remote\n'+'>'.repeat(size)+' main\n'
const file:Data['conflicts']={path:'script.ts',version:'a'.repeat(64),kind:'both-modified',binary:false,
  ours:'a local\nb local\n',theirs:'a remote\nb remote\n',base:'common\n',oursLabel:'topic',theirsLabel:'main',
  merged:'start\n'+section('a')+'middle\n'+section('b')+'end'}
const work={step:{version:'v',instance:'one'},status:{conflicted:[{path:'script.ts'},{path:'other'}]}} as Workspace

test('only removes a Git abbreviation when that same commit is identified separately',()=>{
  assert.equal(sideTitle('abbba53 Change', 'abbba536adc4'), 'Change')
  assert.equal(sideTitle('abbba53 Change', 'c4e22f1bd383'), 'abbba53 Change')
  assert.equal(sideTitle('abbba53 Change'), 'abbba53 Change')
  assert.equal(sideTitle('abbba53', 'abbba536adc4'), 'abbba53')
})

test('resolving and editing one region keeps the other choices and the surrounding text',()=>{
  let model=preview(file,initial)
  assert.equal(model.pending.length,2)
  assert.equal(model.valid,false)
  const first=selectVersion(initial,'both-theirs-first')
  model=preview(file,first)
  assert.equal(model.first,2)
  assert.equal(model.region,'a remote\na local\n')
  assert.equal(model.pending.length,1)
  const edited={...first,regions:{0:'a remote\nmine\n'},index:1}
  assert.equal(preview(file,edited).first,5)
  const both=selectVersion(edited,'theirs')
  model=preview(file,both)
  assert.equal(model.text,'start\na remote\nmine\nmiddle\nb remote\nend')
  assert.equal(model.valid,true)
  const replaced=selectVersion({...both,index:0},'ours')
  assert.equal(preview(file,replaced).text,'start\na local\nmiddle\nb remote\nend')
  assert.equal(preview(file,{...both,manual:'manual'}).text,'manual')
  assert.equal(preview(file,{...both,manual:'<<<<<<< local'}).valid,false)
  assert.equal(preview(file,{...both,regions:{...both.regions,1:'>>>>>>> remote'}}).valid,false)
})
test('mixed line endings survive manual editing and a combined block never joins adjacent lines',()=>{
  const text='same\r\nsame\nchange\r\nend'
  const state={...initial,manual:forInput(text).replace('change','edit')}
  assert.equal(preview({...file,merged:text},state).text,'same\r\nsame\nedit\r\nend')
  const mixed={...file,merged:section('a').replaceAll('\n','\r\n')+'end'}
  const chosen=selectVersion(initial,'ours')
  assert.equal(preview(mixed,{...chosen,regions:{0:'changed'}}).text,'changed\r\nend')
  assert.equal(preview(mixed,{...chosen,regions:{0:'change\n'}}).text,'change\r\nend')
})
test('an absent working file requires an explicit side or removal, and an empty file differs from an absent one',()=>{
  const absent={...file,merged:null}
  assert.equal(preview(absent,initial).valid,false)
  assert.equal(preview(absent,{...initial,manual:''}).valid,false)
  const side={...initial,whole:'ours' as const}
  assert.equal(preview(absent,side).valid,true)
  assert.equal(preview({...absent,ours:section('a')},side).valid,true)
  assert.equal(preview({...absent,symlink:true},side).valid,false)
  assert.equal(preview({...file,merged:''},initial).valid,true)
  assert.equal(preview({...file,binary:true},initial).valid,false)
  assert.equal(preview({...file,binary:true},{...initial,whole:'delete'}).valid,true)
})
test('the per-path marker length distinguishes source samples from real conflict regions',()=>{
  const annotated={...file,merged:'<<<<<<< sample\n'+section('a',10),markerSize:10}
  assert.equal(preview(annotated,initial).chunks.length,1)
  assert.equal(preview(annotated,initial).valid,false)
  assert.equal(preview(annotated,selectVersion(initial,'ours')).valid,true)
  assert.equal(hasConflictMarkers('<<<<<<<<<< not finished',10),true)
  assert.equal(hasConflictMarkers('>>>>>>> literal example',10),false)
  assert.equal(parseConflicts('short',2147483647).length,1)
})
test('a stale draft retains its exact base through remounts, new versions and new operations',()=>{
  const saved:Resolution={...initial,manual:'local',base:file,operation:'one',cursor:{start:3,end:3}}
  assert.equal(resolutionState(work,file,saved).stale,false)
  const changed=resolutionState(work,{...file,merged:'Mac',version:'b'.repeat(64)},saved)
  assert.equal(changed.stale,true)
  assert.equal(changed.base,file)
  const other={...work,step:{...work.step!,instance:'two'}}
  assert.equal(resolutionState(other,file,saved).stale,true)
  assert.equal(resolutionState(other,file,undefined).stale,false)
})
test('only observed conflicts in this step are identified as resolutions',()=>{
  const started=observedFiles(work)
  assert.deepEqual(started?.seen,['script.ts','other'])
  const mine=observedFiles(work,started,'script.ts')
  const none={...work,status:{...work.status,conflicted:[]}}
  const done=observedFiles(none,mine)
  assert.deepEqual(done?.local,['script.ts'])
  assert.deepEqual(done?.seen,started?.seen)
  assert.deepEqual(observedFiles(work,done)?.local,[])
  assert.deepEqual(observedFiles({...none,step:{...work.step!,instance:'next'}},done)?.seen,[])
  assert.equal(observedFiles({...none,step:undefined},done),undefined)
})

const drawn=(rows:ReadRow[])=>rows.map(r=>(r.line??'')+(r.open?' SIN RESOLVER':r.empty?' NADA':' '+r.text))
test('a version and the result read as numbered lines, and never show the marks of Git',()=>{
  const parsed=parseFile(file)
  assert.deepEqual(drawn(sideRows(file,parsed,'theirs',1)),['4 b remote'])
  assert.deepEqual(drawn(resultRows(file,initial,parsed)),['1 start','2 SIN RESOLVER',' middle',' SIN RESOLVER',' end'])
  assert.deepEqual(drawn(resultRows(file,initial,parsed,0)),['1 start','2 SIN RESOLVER',' middle'])
  const first=selectVersion(initial,'both-ours-first')
  assert.deepEqual(drawn(resultRows(file,first,parsed,1)),['4 middle','5 SIN RESOLVER',' end'])
  const none=selectVersion({...first,index:1},'none')
  assert.deepEqual(drawn(resultRows(file,none,parsed,1)),['4 middle',' NADA','5 end'])
  const edited={...none,regions:{1:'by hand\n'}}
  // What is read is exactly what would be written.
  for (const state of [none,edited,{...edited,manual:'x\ny'},{...edited,whole:'theirs' as const},selectVersion(edited,'ours')])
    assert.equal(resultRows(file,state,parsed).filter(r=>!r.empty).map(r=>r.text).join('\n'),preview(file,state).text!.replace(/\n$/,''))
  assert.deepEqual(resultRows(file,{...edited,whole:'delete'},parsed),[])
  for (const state of [initial,first,none]) assert.ok(!resultRows(file,state,parsed).some(r=>hasConflictMarkers(r.text)))
})
test('a whole version is the one of its branch, also when the working copy has other edits',()=>{
  const ours='start\na local\nmiddle\nb local\nend'
  assert.deepEqual(sideRows({...file,ours},parseFile(file),'ours').map(r=>r.chunk),[undefined,0,undefined,1,undefined])
  const other='another start\na local\n'
  assert.deepEqual(drawn(sideRows({...file,ours:other},parseFile(file),'ours')),['1 another start','2 a local'])
})
test('a long file folds what is far from a conflict, says how much, and unfolds it',()=>{
  const rows=(n:number,chunk?:number):ReadRow[]=>Array.from({length:n},(_,i)=>({text:'l'+i,line:i+1,chunk}))
  const all=[...rows(100),...rows(2,0),...rows(100),...rows(1,1),...rows(5)]
  const count=(shown?:Record<number,number>)=>foldRows(all,shown).reduce((n,r)=>n+('fold' in r?r.hidden:1),0)
  assert.equal(foldRows(all).length,1+3+2+3+1+3+1+5)
  assert.deepEqual(foldRows(all).filter(r=>'fold' in r),[{fold:0,hidden:97},{fold:102,hidden:94}])
  assert.equal(count(),all.length)
  assert.equal(count({102:60}),all.length)
  assert.deepEqual(foldRows(all,{0:200,102:200}),all)
  assert.deepEqual(foldRows(rows(400)).at(-1),{fold:0,hidden:250})
  assert.deepEqual(foldRows(rows(400,2)).at(-1),{fold:0,hidden:250})
})
