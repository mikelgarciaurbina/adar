import assert from 'node:assert/strict'
import test from 'node:test'
import { guardBack, holdsText, isSheet, pageUnder, pop, useNavigation, type Page } from '../src/stores/navigation'

const page=(detail?:Page['detail'],project?:string)=>({home:'projects',project,detail}) as Page
const all=()=>true

test('A sheet is drawn over the nearest page that is not one, when that page can be drawn',()=>{
  const files=page(undefined,'api'),push=page({kind:'sync',mode:'push'},'api'),palette=page({kind:'palette'},'api')
  assert.equal(pageUnder([files,push],all),files)
  assert.equal(pageUnder([files,push,palette],all),files)
  assert.equal(pageUnder([files],all),undefined)
  // Opened from a link, or over a project that is no longer shared.
  assert.equal(pageUnder([palette],all),undefined)
  assert.equal(pageUnder([page(),files,push],p=>!p.project),undefined)
  assert.equal(isSheet(page({kind:'commitForm'},'api')),false)
})

test('Back closes a sheet without asking the editor below it, which stays open',()=>{
  const editor=page({kind:'editor',path:'a.ts'} as Page['detail'],'api'),palette=page({kind:'palette'},'api')
  let asked=0
  const release=guardBack(()=>{ asked++;return true })
  useNavigation.setState({pages:[page(),editor,palette]})
  assert.equal(pop(),true)
  assert.equal(asked,0)
  assert.equal(useNavigation.getState().pages.at(-1),editor)
  pop()
  assert.equal(asked,1)
  assert.equal(useNavigation.getState().pages.at(-1),editor)
  release()
})

test('A tap beside a sheet keeps a message for a new agent and a destination that was typed',()=>{
  assert.equal(holdsText(page({kind:'launcher'},'api')),false)
  assert.equal(holdsText(page({kind:'launcher',prompt:'Revisa a.ts:4'},'api')),true)
  const draft={target:'main',branch:'main',remote:'origin',upstream:'origin/main'}
  const sync=(target:string)=>page({kind:'sync',mode:'push',draft:{...draft,target}} as Page['detail'],'api')
  assert.equal(holdsText(sync('main')),false)
  assert.equal(holdsText(sync('feature/pagos')),true)
  assert.equal(holdsText(page({kind:'sync',mode:'push'},'api')),false)
})
