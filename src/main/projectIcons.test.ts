import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isIconFile, MAX_ICON_BYTES } from '@shared/projectIcon'
import { createGitContext } from './git/context'
import { cleanupTmp, expectCode, fakePlatform, tmpDir, write } from './git/write/__tests__/helpers'
import { createProjectIconOps } from './projectIcons'

afterAll(cleanupTmp)

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

function setup(picked: string | null = null, isElectron = true) {
  const userDataDir = tmpDir()
  const ops = createProjectIconOps(createGitContext({ ...fakePlatform, userDataDir, isElectron, pickFile: async () => picked }, () => undefined))
  return { ops, icons: path.join(userDataDir, 'icons') }
}

describe('a project’s logo', () => {
  it('is found where projects keep one, an SVG before a PNG', async () => {
    const dir = tmpDir()
    const { ops } = setup()
    expect(await ops.findProjectLogo(dir)).toBeNull()
    fs.writeFileSync(path.join(dir, 'logo.png'), PNG)
    expect(await ops.findProjectLogo(dir)).toMatch(/^data:image\/png;base64,/)
    write(dir, 'design/favicon.svg', SVG)
    expect(await ops.findProjectLogo(dir)).toBe(`data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`)
  })

  it('is the next one when the first is no picture', async () => {
    const dir = tmpDir()
    write(dir, 'logo.svg', '<html><svg viewBox="0 0 1 1"><path d="M0 0')
    write(dir, 'public/favicon.svg', '<svg viewBox="0 0 1 1"/>')
    fs.writeFileSync(path.join(dir, 'logo.png'), PNG)
    const { ops } = setup()
    expect(await ops.findProjectLogo(dir)).toMatch(/^data:image\/png/)
    write(dir, 'logo.svg', `<?xml version="1.0"?>\n<!-- <b>made by hand</b> -->\n${SVG}`)
    expect(await ops.findProjectLogo(dir)).toMatch(/^data:image\/svg/)
  })

  it('stays after the project loses it', async () => {
    const dir = tmpDir()
    write(dir, 'logo.svg', SVG)
    const { ops, icons } = setup()
    const name = await ops.keepProjectLogo(dir)
    expect(isIconFile(name)).toBe(true)
    expect(await ops.keepProjectLogo(dir)).toBe(name)
    fs.rmSync(path.join(dir, 'logo.svg'))
    expect(await ops.readProjectIcon(name!)).toMatch(/^data:image\/svg/)
    expect(fs.readdirSync(icons)).toEqual([name])
  })

  it.skipIf(process.platform === 'win32')('is never read through a link', async () => {
    const outside = tmpDir()
    write(outside, 'secret.svg', SVG)
    const dir = tmpDir()
    fs.symlinkSync(path.join(outside, 'secret.svg'), path.join(dir, 'logo.svg'))
    fs.symlinkSync(outside, path.join(dir, 'public'))
    write(outside, 'favicon.svg', SVG)
    expect(await setup().ops.findProjectLogo(dir)).toBeNull()
  })
})

describe('an icon from a file', () => {
  it('is an SVG or a PNG by what it holds, and not too large', async () => {
    const dir = tmpDir()
    write(dir, 'a.svg', SVG)
    write(dir, 'text.svg', 'hello')
    write(dir, 'fake.png', 'hello')
    write(dir, 'big.svg', SVG + ' '.repeat(MAX_ICON_BYTES))
    expect(await setup(path.join(dir, 'a.svg')).ops.pickProjectIcon()).toMatch(/\.svg$/)
    expect(await setup(null).ops.pickProjectIcon()).toBeNull()
    for (const name of ['text.svg', 'fake.png', 'big.svg']) await expectCode(setup(path.join(dir, name)).ops.pickProjectIcon(), 'INVALID_ARGUMENT')
  })

  it('is read back by the name Adar gave it only', async () => {
    const { ops } = setup()
    await expectCode(ops.readProjectIcon('../settings.json'), 'INVALID_ARGUMENT')
    expect(await ops.readProjectIcon(`${'0'.repeat(32)}.svg`)).toBeNull()
  })

  it('is the desktop app’s', async () => {
    const { ops } = setup(null, false)
    for (const refused of [ops.findProjectLogo('/p'), ops.keepProjectLogo('/p'), ops.pickProjectIcon(), ops.readProjectIcon('x')]) await expectCode(refused, 'INVALID_ARGUMENT')
  })
})
