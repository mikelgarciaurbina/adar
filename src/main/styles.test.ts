import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TAB_GROUP_COLORS } from '@shared/types'

const root = join(__dirname, '../renderer/src')
const read = (kind: RegExp) =>
  Object.fromEntries(
    readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => kind.test(f))
      .map((f) => [f, readFileSync(join(root, f), 'utf8')])
  )
const sheets = read(/\.css$/)
const code = read(/(?<!\.test)\.tsx?$/)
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
it('defines every token a stylesheet or a component names', () => {
  const all = [...Object.values(sheets).map(strip), ...Object.values(code)].join('\n')
  const defined = new Set([...all.matchAll(/(--[\w-]+)['"\]]*(?: as string)?\]?\s*:/g)].map((m) => m[1]))
  const named = new Set([...all.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))
  expect([...named].filter((n) => !defined.has(n))).toEqual([])
})

it('fills no row of the graph at rest but the commits new since the last visit', () => {
  const filled = rules.filter((r) => /^graph\.css \.gr-row[\w-]*(?:,|$)/.test(r.where) && r.values.some((v) => v.name.startsWith('background')))
  expect(filled.map((r) => r.where)).toEqual(['graph.css .gr-row-new'])
})

it('keeps the text of a conflict from showing through its choices', () => {
  const use = rules.find((r) => r.where === 'conflicts.css .cf-choices')
  expect(use?.values).toContainEqual({ name: 'background', value: 'var(--bg-2)' })
})

it('gives the terminals translucent colours in the only form xterm reads', () => {
  const theme = strip(Object.entries(sheets).find(([f]) => f.endsWith('theme.css'))![1])
  const values = [...theme.matchAll(/--term-(?:selection-inactive|scrollbar|scrollbar-hover): ([^;]+);/g)].map((m) => m[1])
  expect(values).toHaveLength(6)
  for (const v of values) expect(v).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/)
})

it('leaves no room after a terminal tab on its own in the toolbar', () => {
  const tabs = rules.find((r) => r.where === 'terminal.css .tm-bar > .tm-tabs')
  expect(tabs?.values).toContainEqual({ name: 'min-width', value: 'min-content' })
})

it('centres what changed since you asked in the bar of terminals below', () => {
  const pill = rules.find((r) => r.where === 'agents.css .ag-pill')
  expect(pill?.values).toContainEqual({ name: 'align-self', value: 'center' })
})

/** Elements with a `title` of the system's, by the tag each `title=` is really in. */
function nativeTitles(tsx: string): string[] {
  const endOfTag = (from: number): number => {
    let depth = 0
    let quote = ''
    for (let i = from; i < tsx.length; i++) {
      const c = tsx[i]
      if (quote) quote = c === quote ? '' : quote
      else if (depth === 0 && (c === '"' || c === "'")) quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) return i
      if (depth < 0) return i
    }
    return tsx.length
  }
  return [...tsx.matchAll(/(?<![\w-])title=(?=["'{])/g)].flatMap(({ index }) => {
    const tag = [...tsx.slice(0, index).matchAll(/<([A-Za-z][\w.]*)(?=\s)/g)].filter((m) => endOfTag(m.index + m[0].length) > index).pop()?.[1]
    return tag && /^([a-z]|Button$|IconButton$)/.test(tag) ? [tag] : []
  })
}

it('says what a thing is with its own tooltip, never the system one', () => {
  for (const bad of ["<button className={n > 1 ? 'a' : 'b'} title=\"x\">", '<Button icon={<X size={1} />} title="x">', '<span aria-label={`${a} <${b}>`} title={x}>']) expect(nativeTitles(bad)).toHaveLength(1)
  expect(nativeTitles('<Modal title="x"><button data-tip="x">')).toEqual([])
  const native = Object.entries(code).flatMap(([file, text]) => nativeTitles(text).map((tag) => `${file} <${tag}>`))
  expect(native).toEqual([])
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
describe('selection', () => {
  const chosen = [
    'graph.css .gr-row.gr-selected',
    'graph.css .gr-row.gr-multi',
    'details.css .det-row-selected',
    'details.css .det-row-active',
    'sidebar.css .sb-row.sb-selected',
    'editor.css .ed-row-current',
    'reflog.css .rl-row.rl-row-sel',
    'rebase.css .rb-selected .rb-row',
    'review.css .rv-f-sel',
    'review.css .rv-vo-on',
    'diff.css .diff-hl-item.diff-hl-active',
    'pulls.css .pr-option-on',
    'modals.css .md-settings-nav-item.md-active',
    'palette.css .pal-item.pal-active',
    'common.css .ui-menu-item.ui-active',
    'layout.css .tb-popover-item.tb-active',
    'menubar.css .mb-option-selected'
  ]

  it.each(chosen)('fills %s with --bg-4 and nothing else', (where) => {
    const [file, ...rest] = where.split(' ')
    const selector = rest.join(' ')
    const own = rules.filter((r) => r.where.startsWith(`${file} `) && r.where.slice(file.length + 1).split(', ').includes(selector))
    const values = own.flatMap((r) => r.values)
    const fill = values.filter((v) => v.name === 'background').map((v) => v.value)
    expect(fill.map((v) => (v === 'var(--det-row-bg)' ? values.find((x) => x.name === '--det-row-bg')!.value : v))).toEqual(['var(--bg-4)'])
    expect(values.filter((v) => v.name === 'box-shadow')).toEqual([])
  })
})
describe('shared pieces', () => {
  const values = (r: (typeof rules)[number]) => Object.fromEntries(r.values.map((v) => [v.name, v.value]))

  it('writes nothing in capitals and nothing heavier than 600', () => {
    // A document's own headings, and the hex field.
    const free = /\.doc-body|\.ui-colour-hex/
    expect(offending((n, v) => n === 'text-transform' && v === 'uppercase').filter((x) => !free.test(x))).toEqual([])
    expect(offending((n, v) => n === 'font-weight' && /^\d+$/.test(v) && Number(v) > 600).filter((x) => !free.test(x))).toEqual([])
  })

  it('takes the share of a colour behind or around something from the named ones', () => {
    // Search marks, table stripes, faint neutral hovers, translucent panels, drop targets and bars drawn as a background.
    const free = ['mb-body', 'sb-match', 'doc-table', 'tb-tab:hover', 'tb-group-drop', 'gr-row:hover', 'gr-hl', 'pr-merge-more']
    const own = offending((n, v) => /^(background|background-color|border(-\w+)*)$/.test(n) && /\d%, transparent\)/.test(v))
    expect(own.filter((x) => !free.some((f) => x.includes(f)))).toEqual([])
  })

  it('has one segmented control and one tag', () => {
    const selectors = rules.map((r) => r.where)
    expect(selectors.filter((w) => /\.(?!ui-)[a-z]+-seg-(btn|on|active)\b/.test(w))).toEqual([])
    const tag = values(rules.find((r) => r.where === 'common.css .ui-tag')!)
    expect(tag).toMatchObject({ height: 'var(--control-h-row)', 'border-radius': 'var(--radius-sm)' })
    for (const name of ['.ib-pill', '.md-cleanup-tag', '.sb-worktree-merged'])
      expect(Object.keys(values(rules.find((r) => r.where.endsWith(` ${name}`))!)), name).not.toContain('height')
  })

  it('gives search and filter fields one height and edge', () => {
    for (const where of ['sidebar.css .sb-filter-box', 'graph.css .gr-search', 'layout.css .wl-filter', 'review.css .rv-filter', 'menubar.css .mb-search'])
      expect(values(rules.find((r) => r.where === where)!), where).toMatchObject({ height: 'var(--field-h)', border: '1px solid var(--border-strong)', background: 'var(--bg-input)' })
  })
})
describe('tabs', () => {
  it('keep their close button at the width the shortest name gets', () => {
    const least = Number(/clamp\((\d+)px/.exec(readFileSync(join(root, 'components/layout/chrome.ts'), 'utf8'))![1])
    const css = strip(Object.entries(sheets).find(([f]) => f.endsWith('layout.css'))![1])
    const hides = Number(/@container \(max-width: (\d+)px\) \{\s*\.tb-tab-close/.exec(css)![1])
    const worktree = Number(/@container \(max-width: (\d+)px\) \{\s*\.tb-tab-worktree/.exec(css)![1])
    const room = Number(/mainWorktree \? (\d+)/.exec(readFileSync(join(root, 'components/layout/chrome.ts'), 'utf8'))![1])
    expect(room + 25 - 17).toBeGreaterThanOrEqual(worktree)
    // 11px and 4px of padding, 1px of border on each side.
    expect(least - 17).toBeGreaterThan(hides)
  })
})
describe('the active tab', () => {
  it('has its name in the accent and no line between it and the toolbar', () => {
    expect(rules.some((r) => r.where === 'layout.css .tb-tab-coloured:not(.tb-tab-active)')).toBe(true)
    expect(rules.filter((r) => /(?<!:not\()\.tb-tab-active/.test(r.where)).flatMap((r) => r.values.map((v) => v.name))).not.toContain('box-shadow')
    expect(rules.find((r) => r.where === 'layout.css .tb-tab-active .tb-tab-name')?.values).toMatchObject([{ name: 'color', value: 'var(--accent)' }])
  })
})

describe('focus', () => {
  it('is always a 2px ring in --focus', () => {
    const rings = rules.filter((r) => /:focus-visible$/.test(r.where)).flatMap((r) => r.values.filter((v) => v.name === 'outline' && !/^(none|0)$/.test(v.value)).map((v) => v.value))
    expect(rings.length).toBeGreaterThan(5)
    expect([...new Set(rings)]).toEqual(['2px solid var(--focus)'])
  })
})
describe('contrast', () => {
  const theme = strip(Object.entries(sheets).find(([f]) => f.endsWith('theme.css'))![1])
  const block = (name: string) => new RegExp(`\\[data-theme='${name}'\\] \\{([^}]*)\\}`).exec(theme)![1]
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }

  it.each(['dark', 'light'])('keeps small text readable on every surface of the %s theme', (name) => {
    const token = (t: string) => new RegExp(`--${t}: (#[0-9a-f]{6})`).exec(block(name))![1]
    for (const surface of ['bg-0', 'bg-2', 'bg-3', 'bg-4']) expect(ratio(token('text-2'), token(surface)), `text-2 on ${surface}`).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['dark', 'light'])("keeps every group's name and every tag readable, on any row, in the %s theme", (name) => {
    const token = (t: string): string => {
      const value = (new RegExp(`--${t}: ([^;]+);`).exec(block(name)) ?? new RegExp(`--${t}: ([^;]+);`).exec(theme))![1]
      return value.startsWith('var(') ? token(value.slice(6, -1)) : value
    }
    const mix = (a: string, b: string, share: number) =>
      `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`
    const share = (where: string, prop: string) => {
      const value = rules.find((r) => r.where === `layout.css ${where}`)!.values.find((v) => v.name === prop)!.value
      const named = / var\((--[\w-]+)\), transparent/.exec(value)
      return Number(/(\d+)%/.exec(named ? new RegExp(`${named[1]}: [^;]+`).exec(theme)![0] : value)![1]) / 100
    }
    const ink = share('.tb-group-chip', 'color')
    for (const color of TAB_GROUP_COLORS) expect(ratio(mix(token(`group-${color}-ink`), token('text-0'), ink), token('bg-0')), `${color} on its count`).toBeGreaterThanOrEqual(4.5)
    expect(rules.find((r) => r.where === 'common.css .ui-badge')!.values).toContainEqual({ name: 'background', value: 'var(--bg-0)' })
    for (const color of TAB_GROUP_COLORS)
      for (const where of ['.tb-group-chip', '.tb-group-chip:hover'])
        expect(
          ratio(mix(token(`group-${color}-ink`), token('text-0'), ink), mix(token(`group-${color}`), token('bg-0'), share(where, 'background'))),
          `${color} on ${where}`
        ).toBeGreaterThanOrEqual(4.5)

    for (const color of TAB_GROUP_COLORS) {
      expect(ratio(token(`group-${color}-ink`), token('bg-3')), `the accent in ${color}`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(token('accent-text'), token(`fill-${color}`)), `a button in ${color}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(ratio(token('danger'), token('bg-3')), 'danger').toBeGreaterThanOrEqual(4.5)
    for (const color of TAB_GROUP_COLORS) expect(token('danger'), color).not.toBe(token(`group-${color}`))
    for (const color of TAB_GROUP_COLORS) expect(ratio(token('on-lane'), token(name === 'light' ? `group-${color}-ink` : `group-${color}`)), `the current branch in ${color}`).toBeGreaterThanOrEqual(4.5)

    for (const [where, surface] of [['sidebar.css .sb-row.sb-head .sb-ab', 'bg-4'], ['menubar.css .mb-ahead', 'bg-3']]) {
      const kept = Number(/--ref-head\) (\d+)%, var\(--text-0\)\)$/.exec(rules.find((r) => r.where === where)!.values.find((v) => v.name === 'color')!.value)![1]) / 100
      for (const color of TAB_GROUP_COLORS) expect(ratio(mix(token(`group-${color}-ink`), token('text-0'), kept), token(surface)), `${color} on ${where}`).toBeGreaterThanOrEqual(4.5)
    }

    const tag = Object.fromEntries(rules.find((r) => r.where === 'common.css .ui-tag')!.values.map((v) => [v.name, v.value]))
    const [, washed] = / var\((--[\w-]+)\), var\(--bg-0\)\)$/.exec(tag.background)!
    const wash = Number(new RegExp(`${washed}: (\\d+)%`).exec(theme)![1]) / 100
    const kept = Number(/ (\d+)%, var\(--text-0\)\)$/.exec(tag.color)![1]) / 100
    const tags = [1, 2, 3, 4, 5, 6].map((n) => [`lane-${n}`, `lane-${n}-ink`]).concat([['accent', 'accent'], ['danger', 'danger'], ['text-2', 'text-2']])
    for (const [fill, words] of tags)
      expect(ratio(mix(token(words), token('text-0'), kept), mix(token(fill), token('bg-0'), wash)), `a ${fill} tag`).toBeGreaterThanOrEqual(4.5)
  })
})

it('draws no accent line on the terminal that has the keyboard', () => {
  expect(rules.filter((r) => /\.tm-pane-(focused|keyboard|alone)/.test(r.where) && r.values.some((v) => v.value.includes('--accent'))).map((r) => r.where)).toEqual([])
})

it('keeps the mono out of tabs, bars and lists', () => {
  const bars = /^(layout|sidebar|palette|terminal|agents|menubar)\.css /
  expect(rules.filter((r) => bars.test(r.where) && r.values.some((v) => v.value.includes('--font-name'))).map((r) => r.where)).toEqual(['layout.css .wl-title'])
})

it('draws every Cancel without a border', () => {
  const cancels = Object.entries(code).flatMap(([file, text]) =>
    text
      .split('<Button')
      .slice(1)
      .map((b) => b.slice(0, b.indexOf('</Button>')))
      .filter((b) => /(?:>|\?\? '|: '|\n)\s*Cancel(?:'\})?\s*$/.test(b))
      .map((b) => ({ file, ghost: b.includes('variant="ghost"') }))
  )
  expect(cancels.length).toBeGreaterThan(15)
  expect(cancels.filter((c) => !c.ghost)).toEqual([])
})
