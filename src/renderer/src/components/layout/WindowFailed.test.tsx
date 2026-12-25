import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@renderer/components/common/ErrorBoundary'
import { useEditor, type EditorDoc } from '@renderer/components/editor/editorStore'
import { WindowFailed } from './WindowFailed'

const error = new Error('Maximum update depth exceeded')

it('says what failed in the window, and which files reloading would lose', () => {
  const html = () => renderToStaticMarkup(<WindowFailed error={error} onRetry={() => undefined} />)
  expect(html()).toContain('Maximum update depth exceeded')
  expect(html()).toContain('Try again')
  expect(html()).toContain('Reload window')
  expect(html()).not.toContain('not saved')
  const doc = (name: string, patch: Partial<EditorDoc>) => ({ name, dirty: true, ...patch }) as EditorDoc
  useEditor.setState({ docs: { a: doc('a.ts', {}), b: doc('b.ts', { dirty: false }), c: doc('note', { draft: true }) } })
  expect(html()).toContain('not saved in a.ts.')
})

it('puts the fallback in the place of what failed, tells it, and shows it again on a new key', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const onError = vi.fn()
  const props = { area: 'the dialog', resetKey: 1, onError, fallback: (e: Error) => `gone: ${e.message}`, children: 'fine' }
  const boundary = new ErrorBoundary(props)
  expect(boundary.render()).toBe('fine')
  boundary.componentDidCatch(error, { componentStack: '' })
  expect(onError).toHaveBeenCalledWith(error)
  boundary.state = { ...boundary.state, ...ErrorBoundary.getDerivedStateFromError(error) }
  expect(boundary.render()).toBe('gone: Maximum update depth exceeded')
  expect(ErrorBoundary.getDerivedStateFromProps(props, boundary.state)).toBeNull()
  expect(ErrorBoundary.getDerivedStateFromProps({ ...props, resetKey: 2 }, boundary.state)).toEqual({ error: null, resetKey: 2 })
})
