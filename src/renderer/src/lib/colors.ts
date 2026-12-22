// Graph lanes take the Basoa palette in the website's order (fern, moss, sea, heather, ember, sun).
// The values live in theme.css (--lane-1…6), so each theme can tune them; avatars borrow the same six.

import { useLayoutEffect } from 'react'
import { TAB_GROUP_COLORS, type GroupColor } from '@shared/types'
import { groupFill, groupInk, groupLine } from './groupColors'

export const LANE_COUNT = 6

/** Position (0…5) of a lane in the palette. */
export function lanePaletteIndex(lane: number): number {
  return ((lane % LANE_COUNT) + LANE_COUNT) % LANE_COUNT
}

/** CSS colour of a lane: lines, nodes and washes. */
export function laneColor(lane: number): string {
  return `var(--lane-${lanePaletteIndex(lane) + 1})`
}

/** CSS colour for text on a lane's wash (deeper than the lane in the light theme). */
export function laneInk(lane: number): string {
  return `var(--lane-${lanePaletteIndex(lane) + 1}-ink)`
}

export function branchColor(lane: number): string {
  return `var(--branch-${lanePaletteIndex(lane) + 1})`
}

export function branchInk(lane: number): string {
  return `var(--branch-${lanePaletteIndex(lane) + 1}-ink)`
}

/** The accent, which the current branch takes too: the lane that had that colour takes the current branch's. */
export function accentTokens(color: GroupColor, headLane: number | undefined): Record<string, string> {
  const tokens: Record<string, string> = { '--accent': groupInk(color), '--accent-fill': groupFill(color) }
  if (headLane === undefined) return tokens
  const head = lanePaletteIndex(headLane)
  const taken = (TAB_GROUP_COLORS as readonly string[]).slice(0, LANE_COUNT).indexOf(color)
  if (taken === head) return tokens
  if (taken >= 0) Object.assign(tokens, { [`--branch-${taken + 1}`]: laneColor(head), [`--branch-${taken + 1}-ink`]: laneInk(head) })
  return { ...tokens, [`--branch-${head + 1}`]: groupLine(color), [`--branch-${head + 1}-ink`]: groupInk(color) }
}

/** On the page's root, so menus and dialogs have them too. */
export function useAccentTokens(color: GroupColor, headLane: number | undefined): void {
  useLayoutEffect(() => {
    const { style } = document.documentElement
    const tokens = Object.entries(accentTokens(color, headLane))
    for (const [name, value] of tokens) style.setProperty(name, value)
    return () => tokens.forEach(([name]) => style.removeProperty(name))
  }, [color, headLane])
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Stable lane for an author/email or a remote, so avatars belong to the same palette. */
export function laneForString(s: string): number {
  return hashString(s.toLowerCase()) % LANE_COUNT
}

/** Background and text colours of an avatar-like badge for `s`. */
export function badgeColorsFor(s: string): { background: string; color: string } {
  const lane = laneForString(s)
  return { background: `color-mix(in srgb, ${laneColor(lane)} 22%, var(--bg-1))`, color: laneInk(lane) }
}

export function initials(name: string): string {
  const parts = name
    .replace(/[<>@].*$/, '')
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
