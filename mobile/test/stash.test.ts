import test from 'node:test'
import assert from 'node:assert/strict'
import { actionStamp,needs,type Workspace } from '@adar/mobile-protocol'
import { stashChoices,stashTitle } from '../src/features/stashModel'

test('A stash offers a partially staged path only once, a rename as one path and new files explicitly',()=>{
  const status={staged:[{status:'modified',path:'partial'},{status:'renamed',oldPath:'old',path:'new'}],
    unstaged:[{status:'modified',path:'partial'},{status:'untracked',path:'test/a'}]} as Workspace['status']
  const result=stashChoices(status)
  assert.deepEqual(result.map(c=>c.value),['new','partial','test/a'])
  assert.match(result[0].note,/old/)
  assert.match(result[1].note,/Parcialmente/)
  assert.equal(result[2].note,'Nuevo')
})
test('Stack positions never define the stash version or grant permission to remove it',()=>{
  const stash={message:'On feature/a: Resumen',branch:'feature/a'} as Workspace['refs']['stashes'][number]
  assert.equal(stashTitle(stash),'Resumen')
  assert.equal(stashTitle({...stash,branch:undefined}),stash.message)
  const act={kind:'applyStash',sha:'1'.repeat(40),index:0,pop:true,restoreIndex:true} as const
  assert.deepEqual(needs(act),['git','edit'])
  assert.deepEqual(needs({...act,pop:false}),['git'])
  const w={stamp:'all',stashStamp:'files'} as Workspace
  assert.equal(actionStamp(w,act),w.stashStamp)
  assert.equal(actionStamp(w,{...act,index:2}),w.stashStamp)
})
test('A stash never offers what only the Mac can touch',()=>{
  const status={staged:[{status:'modified',path:'link',macOnly:'link'}],
    unstaged:[{status:'untracked',path:'inside/',macOnly:'repository'},{status:'modified',path:'a'}]} as Workspace['status']
  assert.deepEqual(stashChoices(status).map(c=>c.value),['a'])
})
