import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '../renderer/src')
const sheets = Object.fromEntries(
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.css'))
    .map((f) => [f, readFileSync(join(root, f), 'utf8')])
)
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

const rules = Object.entries(sheets).flatMap(([file, css]) =>
  [...strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    where: `${file.split(/[\\/]/).pop()} ${selector.trim().replace(/\s+/g, ' ')}`,
    values: [...body.matchAll(/(?:^|;)\s*([\w-]+)\s*:\s*([^;]+)/g)].map(([, name, value]) => ({ name, value: value.trim() }))
  }))
)
const offending = (bad: (name: string, value: string) => boolean) =>
  rules.flatMap((r) => r.values.filter((v) => bad(v.name, v.value)).map((v) => `${r.where} { ${v.name}: ${v.value} }`))

it('reads every stylesheet', () => {
  expect(Object.keys(sheets).length).toBeGreaterThan(15)
  expect(rules.length).toBeGreaterThan(1500)
})
describe('scale', () => {
  it('takes every radius from the tokens (hairline marks of 1 or 2px and circles aside)', () => {
    const ok = /^(var\(--radius(-\w+)?\)|0|1px|2px|50%|inherit)$/
    expect(offending((n, v) => /^border(-\w+)*-radius$/.test(n) && v.split(/\s+/).some((x) => !ok.test(x)))).toEqual([])
  })

  it('takes interface text sizes from the tokens; only display sizes and text relative to a document are free', () => {
    const free = (px: number) => px >= 16
    expect(
      offending((n, v) => (n === 'font-size' || n === 'font') && [...v.matchAll(/([\d.]+)px/g)].slice(0, 1).some((m) => !free(Number(m[1]))))
    ).toEqual([])
  })
})
describe('borders', () => {
  it('leaves a folded review thread the edge of .rv-thread', () => {
    const folded = rules.find((r) => r.where.endsWith(' .rv-thread-folded'))!
    expect(folded.values.filter((v) => v.name === 'border')).toEqual([])
  })

  // Their gradient fills the whole box, which is also what the pointer's position is measured against.
  const pickers = ['.ui-colour-sv', '.ui-colour-hue']

  it('never draws the edge of a rounded box with an inset shadow', () => {
    const rounded = rules.filter((r) => r.values.some((v) => /radius$/.test(v.name) && v.value !== '0'))
    expect(
      rounded.filter((r) => !pickers.some((p) => r.where.endsWith(p)) && r.values.some((v) => v.name === 'box-shadow' && /\binset\b/.test(v.value))).map((r) => r.where)
    ).toEqual([])
  })
})
describe('focus', () => {
  it('is always a 2px ring in --focus', () => {
    const rings = rules.filter((r) => /:focus-visible$/.test(r.where)).flatMap((r) => r.values.filter((v) => v.name === 'outline' && !/^(none|0)$/.test(v.value)).map((v) => v.value))
    expect(rings.length).toBeGreaterThan(5)
    expect([...new Set(rings)]).toEqual(['2px solid var(--focus)'])
  })
})
