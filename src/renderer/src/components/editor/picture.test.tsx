import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'

const calls = vi.hoisted(() => ({ readImageFile: vi.fn(), readTextFile: vi.fn() }))
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  api: new Proxy(calls, { get: (known, prop: string) => (known as Record<string, unknown>)[prop] ?? (async () => undefined) })
}))
const { checkDisk, closeDoc, openDoc, setDrawn, useEditor } = await import('./editorStore')
const { EditorPane } = await import('./EditorPane')

const KEY = '/repo/previews/impact.jpg'
const image = (n: number) => ({ url: `data:image/jpeg;base64,${n}`, size: 2048, version: `v${n}.2048.1` })
const doc = () => useEditor.getState().docs[KEY]
const html = () => {
  // Zustand renders its initial state on a server.
  Object.assign(useEditor.getInitialState(), useEditor.getState())
  return renderToStaticMarkup(<EditorPane docKey={KEY} onClose={() => undefined} />)
}
const gone = () => new AdarError({ message: 'There is no file', code: 'NOT_FOUND' })

beforeEach(() => {
  closeDoc(KEY)
  vi.resetAllMocks()
})

describe('a picture in Files', () => {
  it('is shown, never read as text', async () => {
    calls.readImageFile.mockResolvedValue(image(1))
    await openDoc(KEY, '/repo')
    expect(calls.readImageFile).toHaveBeenCalledWith(KEY, { root: '/repo' })
    expect(calls.readTextFile).not.toHaveBeenCalled()
    expect(html()).toContain('src="data:image/jpeg;base64,1"')
    expect(html()).toContain('2.0 KB')
    expect(html()).not.toContain('cannot edit')
  })

  it('follows what is written over it, and comes back when it was only gone for a moment', async () => {
    calls.readImageFile.mockResolvedValueOnce(image(1))
    await openDoc(KEY, '/repo')
    calls.readImageFile.mockResolvedValueOnce(null)
    await checkDisk(KEY)
    expect(calls.readImageFile).toHaveBeenLastCalledWith(KEY, { root: '/repo', unless: 'v1.2048.1' })
    expect(doc().picture?.url).toBe(image(1).url)
    calls.readImageFile.mockRejectedValueOnce(gone())
    await checkDisk(KEY)
    expect(html()).toContain('This file is not there')
    calls.readImageFile.mockResolvedValueOnce(image(2))
    await checkDisk(KEY)
    expect(calls.readImageFile).toHaveBeenLastCalledWith(KEY, { root: '/repo' })
    expect(html()).toContain(image(2).url)
  })

  it('is not kept showing what it was when it can no longer be read, and is looked at again', async () => {
    calls.readImageFile.mockResolvedValueOnce(image(1))
    await openDoc(KEY, '/repo')
    calls.readImageFile.mockRejectedValueOnce(new AdarError({ message: 'too large to show here', code: 'INVALID_ARGUMENT' }))
    await checkDisk(KEY)
    expect(html()).not.toContain(image(1).url)
    expect(html()).toContain('Adar cannot show this picture')
    calls.readImageFile.mockResolvedValueOnce(image(2))
    await checkDisk(KEY)
    expect(html()).toContain(image(2).url)
  })

  it('is forgotten when it was closed while it was being read', async () => {
    let answer = (_: unknown): void => undefined
    calls.readImageFile.mockReturnValueOnce(new Promise((done) => (answer = done)))
    const opening = openDoc(KEY, '/repo')
    closeDoc(KEY)
    answer(image(1))
    await opening
    expect(doc()).toBeUndefined()
  })

  it('says so when it cannot be shown', async () => {
    calls.readImageFile.mockRejectedValue(new AdarError({ message: 'impact.jpg is too large to show here (30 MB)', code: 'INVALID_ARGUMENT' }))
    await openDoc(KEY, '/repo')
    expect(html()).toContain('Adar cannot show this picture')
    expect(html()).toContain('too large to show here')
  })
})

describe('an .svg', () => {
  const SVG = '/repo/logo.svg'
  const drawing = () => {
    Object.assign(useEditor.getInitialState(), useEditor.getState())
    return renderToStaticMarkup(<EditorPane docKey={SVG} onClose={() => undefined} />)
  }

  it('is text, drawn when asked, and text again to go to a line', async () => {
    calls.readTextFile.mockResolvedValue({ path: SVG, real: SVG, text: '<svg/>', size: 6, version: 'v.6.1', bom: false })
    await openDoc(SVG, '/repo')
    expect(calls.readImageFile).not.toHaveBeenCalled()
    expect(drawing()).not.toContain('<img')
    setDrawn(SVG, true)
    expect(drawing()).toContain('src="data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E"')
    await openDoc(SVG, '/repo', { line: 1 })
    expect(drawing()).not.toContain('<img')
    closeDoc(SVG)
  })
})
