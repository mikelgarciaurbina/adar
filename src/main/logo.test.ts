import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const file = (name: string) => readFileSync(join(__dirname, '../..', name), 'utf8').replace(/\r\n/g, '\n')
const all = (text: string) => [...text.matchAll(/ d="(M[^"]+)"/g)].map((m) => m[1])
const word = (text: string) => all(text).find((d) => d.length > 400)
const mark = (text: string) => ({ paths: all(text).filter((d) => d.length <= 400), stroke: /stroke-?width="([\d.]+)"/i.exec(text)?.[1] })

describe('the logo', () => {
  const source = file('src/renderer/src/components/layout/Logo.tsx')
  const [full, small] = ['function FullMark', 'function SmallMark'].map((name) => mark(source.slice(source.indexOf(name)).split('\n}\n')[0]))

  it('has a heavier drawing for small sizes', () => {
    expect(full.paths).toHaveLength(4)
    expect(small.paths).toHaveLength(4)
    expect(Number(small.stroke)).toBeGreaterThan(Number(full.stroke))
  })

  it('is the one drawn on the design page', () => {
    const page = file('site/src/views/Design.astro')
    expect(mark(page.slice(page.indexOf('construct__mark')).split('</g>')[0])).toEqual(full)
  })

  it.each([
    'build/icon.svg',
    'site/public/assets/adar-mark.svg',
    'site/public/assets/adar-mark-mono.svg',
    'site/public/assets/adar-lockup.svg',
    'site/public/assets/adar-lockup-light.svg',
    'site/public/assets/adar-tile.svg',
    'site/src/scripts/design.js'
  ])('is the one in %s', (name) => {
    expect(mark(file(name))).toEqual(full)
  })

  it.each(['adar-lockup.svg', 'adar-lockup-light.svg'])('has the name beside it in %s drawn as in the app', (name) => {
    expect(word(source)).toBeTruthy()
    expect(word(file(`site/public/assets/${name}`))).toBe(word(source))
  })

  it.each(['build/icon-small.svg', 'site/public/assets/favicon.svg', 'scripts/render-tray-icons.cjs'])('is, small, the one in %s', (name) => {
    expect(mark(file(name))).toEqual(small)
  })
})
