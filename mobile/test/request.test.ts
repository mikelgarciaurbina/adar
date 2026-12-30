import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentRequest } from '@adar/mobile-protocol'
import { asked,elsewhere,fits,insideFolder,questionFits,settled,textRows,unread,visible } from '../src/features/requestModel'

const cwd='/Users/ane/Code/api-pagos'
const phone={columns:39,rows:9}
const request=(tool:AgentRequest['tool'],input:unknown)=>asked({tool,cwd,args:JSON.stringify(input,null,2)})

test('one tap may allow a short command, with every other argument beside it',()=>{
  const a=request('Bash',{command:'npm test -- payments',description:'Ejecutar las pruebas',timeout:120000,
    run_in_background:false,dangerouslyDisableSandbox:true})
  assert.equal(a.title,'Claude Code asks for permission')
  assert.equal(a.main,'npm test -- payments')
  assert.deepEqual(a.details.map(d=>[d.label,d.value]),[['Explanation from Claude','Ejecutar las pruebas'],['Time limit','120 s'],
    ['In the background','no'],['Without Claude Code’s sandbox','yes']])
  assert.equal(a.details[3].risky,true)
  assert.ok(fits(a,phone))
  // The same request needs its sheet where there is no room for all of it.
  assert.ok(!fits(a,{columns:39,rows:4}))
  assert.equal(unread(a),'It also includes explanation from Claude, time limit, in the background, without Claude Code’s sandbox. Read it in full before allowing it.')
})
test('an argument Adar does not know is never missed',()=>{
  const a=request('Bash',{command:'ls',env:{TOKEN:'x'},retries:3})
  assert.deepEqual(a.details.map(d=>[d.label,d.value]),[['env','{\n  "TOKEN": "x"\n}'],['retries','3']])
  assert.ok(!fits(a,phone))
  assert.ok(fits(request('Bash',{command:'ls',retries:3}),phone))
  for (const args of ['not json','[1]','{"cmd":"ls"}','null','{"command":1}']) {
    const raw=asked({tool:'Bash',cwd,args})
    assert.equal(raw.main,args)
    assert.ok(!fits(raw,phone))
  }
})
test('a long, spread out or unusual command is read whole before it can be allowed',()=>{
  const allowed=(command:string)=>fits(request('Bash',{command}),phone)
  assert.ok(allowed('git push origin feature/pagos && echo "¿Listo?"'))
  assert.ok(allowed('cd web\nnpm test'))
  assert.ok(allowed('cat canción.md'.normalize('NFD')))
  for (const command of ['x'.repeat(400),'ls'+' '.repeat(40)+'; rm -rf ~','ls\n\n\nrm -rf ~','ls\t; rm x','ls ','cat раypal','ls\u00a0-a',
    'echo \u3164','echo אב','a\n'.repeat(20)+'b']) assert.ok(!allowed(command),JSON.stringify(command))
  assert.equal(visible('a\tb\u00a0c\u3164\u001b[2J\r\nd'),'a⇥\tb⟨U+00A0⟩c⟨U+3164⟩⟨U+001B⟩[2J⟨U+000D⟩\nd')
})
test('a file says its path, and an edit its two texts',()=>{
  const read=request('Read',{file_path:cwd+'/src/payments.ts',offset:10,limit:40})
  assert.equal(read.main,'src/payments.ts')
  assert.ok(fits(read,phone))
  const edit=request('Edit',{file_path:cwd+'/src/payments.ts',old_string:'const a = 1\nconst b = 2',new_string:'',replace_all:false})
  assert.deepEqual(edit.details.map(d=>d.label),['Text it removes','Text it puts in','In the whole file'])
  assert.ok(!fits(edit,phone))
  assert.ok(fits(request('Edit',{file_path:cwd+'/a.ts',old_string:'uno',new_string:'dos'}),phone))
  assert.ok(!fits(request('Write',{file_path:cwd+'/a.ts',content:'uno\ndos\n'}),phone))
  assert.equal(insideFolder('/etc/hosts',cwd),'/etc/hosts')
  assert.equal(insideFolder(cwd+'-otro/a.ts',cwd),cwd+'-otro/a.ts')
  assert.equal(insideFolder(cwd+'/../secreto',cwd),cwd+'/../secreto')
  assert.ok(!elsewhere(cwd,'api-pagos'))
  assert.ok(elsewhere('/Users/ane/Code/otro','api-pagos'))
})
test('a question shows its options in the terminal only when they all fit',()=>{
  const options=[{label:'Aquí',description:'En este proyecto'},{label:'En otra rama',description:''}]
  assert.ok(questionFits({text:'¿Dónde lo pongo?',options},{columns:39,rows:12}))
  assert.ok(!questionFits({text:'¿Dónde lo pongo?',options:options.concat(options,options)},{columns:39,rows:12}))
  assert.equal(textRows('a\n'+'b'.repeat(50),39),3)
})
test('a tap on a card that has just appeared is not an answer',()=>{
  assert.equal(settled(1000,1400),false)
  assert.equal(settled(1000,1600),true)
})
