import assert from 'node:assert/strict'
import test from 'node:test'
import { indentFor } from '@adar/core/indent'

test('a file is indented as it already is, or else as files of its kind are',()=>{
  const unit=(path:string,text='')=>{const i=indentFor(path,text);return i.tabs?'tab':i.size}
  assert.equal(unit('src/Makefile'),'tab')
  assert.equal(unit('src/Makefile','FILES = a \\\n      b \\\n      c\nall:\n\techo\n'),'tab')
  assert.equal(unit('build/rules.mk'),'tab')
  assert.equal(unit('cmd/main.go','package main\n'),'tab')
  assert.equal(unit('app.py','import os\n'),4)
  assert.equal(unit('app.py','if x:\n  y()\n'),2)
  assert.equal(unit('app.py','if x:\n\ty()\n'),'tab')
  assert.equal(unit('src/a.ts'),2)
  assert.equal(unit('src/a.ts','function a() {\n    b()\n}\n'),4)
  assert.equal(unit('makefiles/notes.txt'),2)
})
