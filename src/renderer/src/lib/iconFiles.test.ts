import { afterEach, describe, expect, it, vi } from 'vitest'

const readProjectIcon = vi.hoisted(() => vi.fn())
vi.mock('@renderer/api/client', () => ({ api: { readProjectIcon }, isElectron: true }))

import { iconFile, inkOf, loadIcon } from './iconFiles'

afterEach(() => vi.unstubAllGlobals())

const CLEAR = [0, 0, 0, 0]
const pixels = (...rows: number[][]) => rows.flat()

describe('the ink of a picture', () => {
  it('is one colour when all that shows is, softened edges aside', () => {
    expect(inkOf(pixels(CLEAR, [250, 250, 250, 255], [120, 120, 120, 90]))).toBe('grey')
    expect(inkOf(pixels(CLEAR, [20, 160, 60, 255], [24, 164, 62, 255]))).toBe('one')
  })

  it('is many colours when it has them, when it fills its square and when nothing shows', () => {
    expect(inkOf(pixels(CLEAR, [250, 250, 250, 255], [20, 160, 60, 255]))).toBe('many')
    expect(inkOf(pixels([10, 10, 10, 255], [10, 10, 10, 255]))).toBe('many')
    expect(inkOf(pixels(CLEAR, CLEAR))).toBe('many')
  })
})

describe('a kept picture', () => {
  it('is read again when it is chosen again, and refused while it cannot be drawn', async () => {
    let broken = false
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 1; naturalHeight = 1; decode = async () => { if (broken) throw new Error('no') } })
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })
    readProjectIcon.mockResolvedValueOnce(null)
    await expect(loadIcon('a.svg')).rejects.toThrow('cannot be shown')
    expect(iconFile('a.svg')).toBeNull()
    readProjectIcon.mockResolvedValue('data:x')
    await loadIcon('a.svg')
    expect(iconFile('a.svg')).toEqual({ url: 'data:x', ink: 'many' })
    broken = true
    await expect(loadIcon('b.svg')).rejects.toThrow('cannot be shown')
  })
})
