import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const file = (name: string) => readFileSync(join(__dirname, '../..', name), 'utf8')
const paths = (text: string) => [...text.matchAll(/ d="(M[^"]+)"/g)].map((m) => m[1]).slice(0, 5)
const circles = (text: string) => [...text.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)].map((m) => m.slice(1).join(' ')).slice(0, 4).sort()

describe('the logo', () => {
  const source = file('src/renderer/src/components/layout/Logo.tsx')
  const [full, small] = [source, source.slice(source.indexOf('function SmallMark'))]

  it('is the one drawn on the design page', () => {
    const page = file('site/src/views/Design.astro')
    const drawn = page.slice(page.indexOf('construct__mark'))
    expect(paths(drawn)).toEqual(paths(source))
    expect(circles(drawn)).toEqual(circles(source))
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
    expect(paths(file(name))).toEqual(paths(full))
    expect(circles(file(name))).toEqual(circles(full))
  })

  it.each(['build/icon-small.svg', 'site/public/assets/favicon.svg', 'scripts/render-tray-icons.cjs'])('is, small, the one in %s', (name) => {
    expect(paths(small)).not.toEqual(paths(full))
    expect(paths(file(name))).toEqual(paths(small))
    expect(circles(file(name))).toEqual(circles(small))
  })
})
