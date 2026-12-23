import { describe, expect, it } from 'vitest'
import type { TabGroup } from '@shared/types'
import { placed, stripPlace, type StripItem } from './stripPlace'

const group = (id: string, ...repos: string[]): TabGroup => ({ id, name: id, color: 'sea', repos, collapsed: false })
const item = (id: string, left: number, width = 100): StripItem => ({ id, left, width })
// x | g[ a b ] | h[ c ] | y
const strip: StripItem[] = [item('x', 0), { ...item('g', 100, 260), tabs: [item('a', 160), item('b', 260)] }, { ...item('h', 366, 160), tabs: [item('c', 426)] }, item('y', 526)]
const order = ['x', 'a', 'b', 'c', 'y']
const groups = [group('g', 'a', 'b', 'closed'), group('h', 'c')]

describe('stripPlace', () => {
  it('puts a tab in the group under the pointer, between the tabs its middle is between', () => {
    expect(stripPlace(strip, 'x', 200, 155, 100)).toEqual({ group: 'g', before: 'a' })
    expect(stripPlace(strip, 'x', 300, 230, 100)).toEqual({ group: 'g', before: 'b' })
    expect(stripPlace(strip, 'x', 340, 280, 100)).toEqual({ group: 'g', before: null })
  })
  it('joins a group only well inside it, and leaves its own at the edge', () => {
    expect(stripPlace(strip, 'x', 108, 50, 100)).toEqual({ group: null, before: 'g' })
    expect(stripPlace(strip, 'a', 108, 100, 100)).toEqual({ group: 'g', before: 'b' })
    expect(stripPlace(strip, 'b', 363, 300, 100)).toEqual({ group: null, before: 'h' })
  })
  it('goes past a tab when its leading edge is past the middle of it, and stays there', () => {
    const tabs = [item('narrow', 0, 60), item('wide', 60, 240), item('last', 300, 60)]
    expect(stripPlace(tabs, 'wide', 100, 0, 240)).toEqual({ group: null, before: 'narrow' })
    expect(stripPlace([item('wide', 0, 240), item('narrow', 240, 60), item('last', 300, 60)], 'wide', 100, 0, 240)).toEqual({ group: null, before: 'narrow' })
    expect(stripPlace(tabs, 'wide', 200, 95, 240)).toEqual({ group: null, before: null })
    expect(stripPlace(tabs, 'wide', 160, 62, 240)).toEqual({ group: null, before: 'last' })
  })
  it('goes to the end past everything', () => {
    expect(stripPlace(strip, 'a', 900, 830, 100)).toEqual({ group: null, before: null })
  })
  it('puts a wide group before a narrow one, never in it', () => {
    expect(stripPlace(strip, 'g', 140, 0, 260)).toEqual({ group: null, before: 'x' })
    expect(stripPlace(strip, 'g', 440, 200, 260)).toEqual({ group: null, before: 'y' })
    expect(stripPlace(strip, 'g', 300, 120, 260)).toEqual({ group: null, before: 'h' })
  })
})

describe('placed', () => {
  it('moves a tab and says which group it is in', () => {
    const into = placed(order, groups, 'y', { group: 'g', before: 'b' })
    expect(into.order).toEqual(['x', 'a', 'y', 'b', 'c'])
    expect(into.groups[0].repos).toContain('y')
    expect(placed(order, groups, 'x', { group: 'g', before: null }).order).toEqual(['a', 'b', 'x', 'c', 'y'])
    const out = placed(order, groups, 'a', { group: null, before: 'h' })
    expect(out.order).toEqual(['x', 'b', 'a', 'c', 'y'])
    expect(out.groups[0].repos).toEqual(['b', 'closed'])
  })
  it('moves a group with all its tabs, past another whole group', () => {
    const next = placed(order, groups, 'g', { group: null, before: 'y' })
    expect(next.order).toEqual(['x', 'c', 'a', 'b', 'y'])
    expect(next.groups).toEqual(groups)
    expect(placed(order, groups, 'h', { group: null, before: 'g' }).order).toEqual(['x', 'c', 'a', 'b', 'y'])
    expect(placed(order, groups, 'g', { group: null, before: null }).order).toEqual(['x', 'c', 'y', 'a', 'b'])
  })
})

describe('dragging, step by step', () => {
  const groups: TabGroup[] = [{ id: 'g', name: 'g', color: 'ember', repos: ['t'], collapsed: false }]
  const lay = (order: readonly string[], own: readonly TabGroup[]): StripItem[] => {
    let left = 0
    return order.map((p) => {
      const g = own.find((x) => x.repos.includes(p))
      const at = left
      left += g ? 160 : 100
      return g ? { ...item(g.id, at, 160), tabs: [item(p, at + 60, 100)] } : item(p, at, 100)
    })
  }
  const drag = (from: number, to: number) => {
    const order = ['x', 't', 'y', 'z']
    let seen = { order, groups }
    for (let by = 0; by !== to - from; by += Math.sign(to - from)) {
      seen = placed(order, groups, 't', stripPlace(lay(seen.order, seen.groups), 't', from + by, 160 + by, 100))
    }
    return [seen.order.join(''), seen.groups.map((g) => g.id).join()]
  }
  it('leaves a tab alone in its group where it is until the pointer is out of the group', () => {
    expect(drag(210, 230)).toEqual(['xtyz', 'g'])
    expect(drag(210, 190)).toEqual(['xtyz', 'g'])
  })
  it('takes it out beside the group, not at the end of the bar', () => {
    expect(drag(210, 95)[0]).toMatch(/^(xt|tx)yz$/)
    expect(placed(['x', 't', 'y', 'z'], groups, 't', { group: null, before: 'g' }).order).toEqual(['x', 't', 'y', 'z'])
    expect(placed(['x', 't', 'y', 'z'], groups, 't', { group: null, before: null }).order).toEqual(['x', 'y', 'z', 't'])
  })
})
