import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { AdarLogo } from './Logo'

it('draws the logo heavier at 32 px and below', () => {
  expect(renderToStaticMarkup(<AdarLogo size={48} />)).toContain('stroke-width="7.4"')
  expect(renderToStaticMarkup(<AdarLogo size={32} />)).toContain('stroke-width="8.4"')
})
