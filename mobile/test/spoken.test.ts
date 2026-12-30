import assert from 'node:assert/strict'
import test from 'node:test'
import { spoken } from '../src/components/spoken'
import { age, due } from '../src/components/dates'

test('iOS never hears the English states of React Native. The app says them in its own words',()=>{
  const folder=spoken({expanded:true,press:true},true)
  assert.equal(folder.accessibilityRole,'button')
  assert.deepEqual(folder.accessibilityValue,{text:'Desplegado'})
  assert.equal(folder.accessibilityState.expanded,undefined)
  assert.deepEqual(spoken({expanded:false,press:true},true).accessibilityValue,{text:'Plegado'})
  const ticked=spoken({checked:false,box:true,press:true},true)
  assert.deepEqual(ticked.accessibilityValue,{text:'Sin marcar'})
  assert.equal(ticked.accessibilityState.checked,undefined)
  const option=spoken({selected:true,radio:true,press:true},true)
  assert.equal(option.accessibilityRole,'button')
  assert.deepEqual(option.accessibilityState,{disabled:undefined,selected:true})
})

test('A switch stays a switch, and Android gets the roles and states that TalkBack translates',()=>{
  for (const ios of [true,false]) {
    const toggle=spoken({checked:true,press:true},ios)
    assert.equal(toggle.accessibilityRole,'switch')
    assert.equal(toggle.accessibilityState.checked,true)
  }
  assert.equal(spoken({checked:true,box:true,press:true},false).accessibilityRole,'checkbox')
  assert.deepEqual(spoken({selected:false,radio:true,press:true},false),{accessibilityRole:'radio',
    accessibilityState:{disabled:undefined,selected:false,expanded:undefined,checked:false}})
  assert.equal(spoken({expanded:false,press:true},false).accessibilityState.expanded,false)
  assert.equal(spoken({},false).accessibilityRole,undefined)
})

test('An old date says its year once it is not this year',()=>{
  const now=new Date(2026,0,20,12).getTime()
  assert.equal(age(now-30_000,now),'ahora')
  assert.equal(age(now-3*86_400_000,now),'3 d')
  assert.equal(age(new Date(2026,0,4,12).getTime(),now),'4 ene')
  assert.match(age(new Date(2025,11,28,12).getTime(),now),/^28 dic 2025$/)
  // Git dates come in seconds.
  assert.match(age(new Date(2024,4,3,12).getTime()/1000,now),/^3 may 2024$/)
  assert.equal(age(Number.NaN,now),'Sin fecha')
})

test('A reminder says the day it comes due, not its cron expression',()=>{
  const now=new Date(2026,11,30,22,40).getTime()
  assert.equal(due(new Date(2026,11,30,23,5).getTime(),now),'Hoy a las 23:05')
  assert.equal(due(new Date(2026,11,31,9).getTime(),now),'Mañana a las 9:00')
  assert.equal(due(new Date(2027,0,4,9,30).getTime(),now),'El 4 ene 2027 a las 9:30')
})
