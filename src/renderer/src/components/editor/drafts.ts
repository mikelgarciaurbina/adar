// The drafts of each open repository: files with no place yet (a note, a few lines to keep for a while), which Adar
// keeps in a folder of its own, outside every repository, until they are saved somewhere or discarded. They are
// listed when a repository's files are first shown and kept in step with what is made, named and deleted here.
//
// A draft is opened and written as any file is (editorStore); this only knows which ones there are.

import { useEffect } from 'react'
import { create } from 'zustand'
import { api } from '@renderer/api/client'
import type { DraftInfo } from '@shared/files'

const NONE: readonly DraftInfo[] = []

export const useDrafts = create<{ repos: Record<string, readonly DraftInfo[]> }>(() => ({ repos: {} }))

/** The drafts of a repository, as far as they were listed. */
export const draftsOf = (repo: string): readonly DraftInfo[] => useDrafts.getState().repos[repo] ?? NONE

function set(repo: string, list: readonly DraftInfo[]): void {
  useDrafts.setState((s) => ({ repos: { ...s.repos, [repo]: list } }))
}

const inFlight = new Map<string, Promise<readonly DraftInfo[]>>()
const tidied = new Set<string>()

/**
 * List a repository's drafts (again). The first time, the ones that say nothing are deleted (a draft started and
 * left empty when Adar was closed), unless `keep` says one is open.
 */
export function loadDrafts(repo: string, keep?: (path: string) => boolean): Promise<readonly DraftInfo[]> {
  const running = inFlight.get(repo)
  if (running) return running
  const run = (async () => {
    try {
      let list = await api.listDrafts(repo)
      if (!tidied.has(repo)) {
        tidied.add(repo)
        const empty = list.filter((d) => d.size === 0 && !keep?.(d.path))
        await Promise.all(empty.map((d) => api.deleteDraft(repo, d.path).catch(() => undefined)))
        list = list.filter((d) => !empty.includes(d))
      }
      // A draft that is open is named by its text as it is typed, which its file is a moment behind.
      const known = draftsOf(repo)
      list = list.map((d) => {
        const here = keep?.(d.path) ? known.find((k) => k.path === d.path) : undefined
        return here && here.title !== d.title ? { ...d, title: here.title } : d
      })
      set(repo, list)
      return list
    } catch {
      // No drafts to show (the browser has none): the tree goes without that part.
      return draftsOf(repo)
    } finally {
      inFlight.delete(repo)
    }
  })()
  inFlight.set(repo, run)
  return run
}

/** Start a draft for a repository; it is the last of its list. */
export async function startDraft(repo: string): Promise<DraftInfo> {
  const draft = await api.createDraft(repo)
  tidied.add(repo)
  set(repo, [...draftsOf(repo).filter((d) => d.path !== draft.path), draft])
  return draft
}

/** Delete a draft for good. */
export async function dropDraft(repo: string, path: string): Promise<void> {
  await api.deleteDraft(repo, path)
  set(
    repo,
    draftsOf(repo).filter((d) => d.path !== path)
  )
}

/** What a draft is called now (its first line), as its text is typed. */
export function nameDraft(repo: string, path: string, title: string): void {
  const list = draftsOf(repo)
  const at = list.findIndex((d) => d.path === path)
  if (at < 0 || list[at].title === title) return
  set(
    repo,
    list.map((d, i) => (i === at ? { ...d, title } : d))
  )
}

/** Whether a path is one of a repository's drafts. */
export const isDraft = (repo: string, path: string): boolean => draftsOf(repo).some((d) => d.path === path)

/** Forget a repository's drafts here (its tab was closed): they stay where Adar keeps them. */
export function forgetDrafts(repo: string): void {
  tidied.delete(repo)
  useDrafts.setState((s) => {
    if (!s.repos[repo]) return s
    const { [repo]: _closed, ...repos } = s.repos
    return { repos }
  })
}

/** A repository's drafts, listed when first used and again when the window comes back. */
export function useRepoDrafts(repo: string, keep?: (path: string) => boolean): readonly DraftInfo[] {
  const list = useDrafts((s) => s.repos[repo]) ?? NONE
  useEffect(() => {
    void loadDrafts(repo, keep)
    const again = (): void => void loadDrafts(repo, keep)
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [repo])
  return list
}
