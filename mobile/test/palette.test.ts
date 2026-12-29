import test from 'node:test'
import assert from 'node:assert/strict'
import {matchActions,matchingFiles} from '../src/features/paletteModel'

test('Palette commands require a title match, projects and sessions can also be found by context',()=>{
  const shell={label:'Terminal',note:'Tienda / api'}
  const a={label:'api',note:'Tienda'}
  const b={label:'API móvil',note:'Reservas'}
  const c={label:'Buscar en API'}
  assert.deepEqual(matchActions([shell,c,b,a],'API'),[a,b,c,shell])
  assert.deepEqual(matchActions([shell,c,b,a],'api',false),[a,b,c])
  assert.deepEqual(matchActions([shell,c,b,a],'movil'),[b])
  assert.deepEqual(matchActions([shell,c,b,a],'tienda'),[shell,a])
})

test('Palette matches names and full paths with a limit and preserves their original spelling',()=>{
  const files=['docs/','Docs/Revisión.md','prueba.ts',...Array.from({length:100},(_,i)=>'src/'+i+'.txt')]
  assert.deepEqual(matchingFiles(files,'o'),[])
  assert.deepEqual(matchingFiles(files,'docs/'),[files[1]])
  assert.deepEqual(matchingFiles(files,'revision'),[files[1]])
  assert.equal(matchingFiles(files,'.txt').length,30)
})
