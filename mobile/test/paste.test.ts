import assert from 'node:assert/strict'
import test from 'node:test'
import { pasteAsking,readClipboard,type AppStates } from '../src/features/pastePrompt'

function phone() {
  let state='active', released=0
  const listeners=new Set<(state:string)=>void>()
  const app:AppStates={current:()=>state,listen:f=>{listeners.add(f);return ()=>listeners.delete(f)}}
  return {app,release:()=>{released++},released:()=>released,listeners,
    // As app/_layout.tsx: any other way of leaving the front lets go.
    to(next:string) {state=next;if (next!=='active' && !pasteAsking(next)) released++;[...listeners].forEach(f=>f(next))}}
}
const later=(ms=0)=>new Promise(resolve=>setTimeout(resolve,ms))

test('the control survives the question of iOS, and the text waits for the app to be in front',async()=>{
  const p=phone()
  let answer=(_:string)=>{}
  let text:string|undefined
  const paste=readClipboard(()=>new Promise(resolve=>{answer=resolve}),p.app,p.release).then(value=>{text=value})
  p.to('inactive')
  answer('git status')
  await later()
  assert.equal(text,undefined)
  p.to('active')
  await paste
  assert.equal(text,'git status')
  assert.equal(p.released(),0)
  assert.equal(p.listeners.size,0)
  p.to('inactive')
  assert.equal(p.released(),1)
})
test('the background, or a question left unanswered, lets go of the control',async()=>{
  for (const leave of ['background','time']) {
    const p=phone()
    let answer=(_:string)=>{}
    const paste=readClipboard(()=>new Promise(resolve=>{answer=resolve}),p.app,p.release,20)
    p.to('inactive')
    assert.equal(p.released(),0)
    if (leave==='background') p.to(leave)
    else await later(40)
    assert.ok(p.released()>0)
    assert.equal(pasteAsking('inactive'),false)
    answer('late')
    await paste
    assert.equal(p.listeners.size,0)
  }
})
test('text already allowed, or a refusal, leaves nothing behind',async()=>{
  const p=phone()
  assert.equal(await readClipboard(async()=>'ls',p.app,p.release),'ls')
  await assert.rejects(readClipboard(async()=>{throw new Error('no')},p.app,p.release))
  assert.equal(pasteAsking('inactive'),false)
  assert.equal(p.released(),0)
  assert.equal(p.listeners.size,0)
})
