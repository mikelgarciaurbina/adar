import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const sources = ['app', 'src'].flatMap(folder => readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
  .filter(name => /\.tsx?$/.test(name)).map(name => join(folder, name)))

// Its index brings all of the library, near two thousand icons, into the app.
test('each icon comes from its own file', () => {
  const list = join('src', 'components', 'icons.ts')
  assert.ok(sources.includes(list))
  assert.deepEqual(sources.filter(name => /^(?!export type ).*from 'lucide-react-native'/m.test(readFileSync(join(root, name), 'utf8'))), [])
  const names = [...readFileSync(join(root, list), 'utf8').matchAll(/default as (\w+) }/g)].map(m => m[1])
  const code = sources.filter(name => name !== list).map(name => readFileSync(join(root, name), 'utf8')).join('\n')
  assert.deepEqual(names.filter(name => !new RegExp('\\b' + name + '\\b').test(code)), [])
})
