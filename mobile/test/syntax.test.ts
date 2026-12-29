import assert from 'node:assert/strict'
import test from 'node:test'
import { lex } from '../views/lex'
import { changedRanges,pieces,syntax } from '../src/features/syntax'

test('both sides highlight each distinct edit while returning every original character',()=>{
  const a='\tawait receipts.save(order.id, result, false) // café 💸  '
  const b='\tawait receipts.save(key, result, true) // café 💸  '
  for (const [source,other,old,expected] of [[a,b,true,['order.id','false']],[b,a,false,['key','true']]] as const) {
    const row=pieces(source,lex('billing.ts',source),changedRanges(source,other,old))
    assert.equal(row.map(p=>p.value).join(''),source)
    assert.deepEqual(row.filter(p=>p.changed).map(p=>p.value),expected)
    assert.equal(row.find(p=>p.value==='save')?.color,'function')
    assert.equal(row.find(p=>p.value===expected[1])?.color,'literal')
  }
  assert.deepEqual(changedRanges('a','🍃'),[])
  assert.deepEqual(changedRanges(' '.repeat(4000),' '.repeat(4000)+'x'),[])
})

test('old and new syntax are independent and a parser failure falls back to original text',()=>{
  const rows=[
    {type:'del' as const,content:'/* Starts here'},
    {type:'add' as const,content:'// Single line'},
    {type:'context' as const,content:'const key = 123'},
    {type:'del' as const,content:'ends here */'}
  ]
  let parses=0
  const lines=syntax('file.js',rows,(p,s)=>{parses++;return lex(p,s)})
  assert.equal(parses,0)
  assert.deepEqual(lines(2,true),[[0,15,'comment']])
  assert.deepEqual(lines(2),[[0,5,'keyword'],[12,15,'literal']])
  assert.deepEqual(lines(0),[])
  assert.deepEqual(lines(1,true),[])
  assert.equal(parses,2)
  assert.deepEqual(syntax('file.js',rows,()=>{throw Error() })(2),[])
  assert.deepEqual(syntax('file.js',['a'.repeat(30000)],lex)(0),[])
  assert.deepEqual(syntax('file.txt',rows,lex)(2),[])
})

test('the first line in a large diff needs only one bounded window',()=>{
  const data=Array.from({length:100000},(_,i)=>'const item = '+i)
  let parsed=0
  const style=syntax('data.ts',data,(path,s)=>{parsed+=s.length;return lex(path,s)})
  assert.ok(style(0).length)
  assert.ok(style(data.length-1).length)
  assert.ok(parsed>0 && parsed<1024)
  assert.equal(pieces('🪴',[],[])[0].value,'🪴')
})
