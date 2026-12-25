// State of the review view, per repository and pull request (or the tab's own work, an agent's before its pull
// request): what the service says (threads, reviews, Viewed marks), where the local repository has the changes
// (ReviewRange), the files changed in all of them and since the review, the line comments written in Adar for the next
// review or for the agent (kept in this browser's storage until submitted or copied), Adar's own Viewed marks for
// services that keep none Adar can read and for an agent's work (the head each file was viewed at), and the version of
// each agent's work last reviewed.

import { create } from 'zustand'
import type { DraftComment, PullReviewData, ReviewEvent, ReviewRange, WorkReviewMark, WorkReviewRange } from '@shared/review'
import type { Commit, FileChange } from '@shared/types'

export interface ReviewEntry {
  data: PullReviewData | null
  range: ReviewRange | null
  /** The pull request's files (base..head) and those changed since the review (since..head), when known. */
  files: FileChange[] | null
  sinceFiles: FileChange[] | null
  /** The pull request's commits as the repository has them (base..head), newest first. */
  commits: Commit[] | null
  /** What "since" means here: the user's last review, comment or look, fixed when the view opened (`tip`: an agent's work). */
  since: { sha: string; how: 'review' | 'comment' | 'seen'; at: string; tip?: string } | null
  /** An agent's work: its branch, base and changes not committed (the same object as `range`). */
  work: WorkReviewRange | null
  loading: boolean
  error: string | null
  at: number
}

export const EMPTY_ENTRY: ReviewEntry = { data: null, range: null, files: null, sinceFiles: null, commits: null, since: null, work: null, loading: false, error: null, at: 0 }

interface ReviewState {
  entries: Record<string, ReviewEntry>
  /** Line comments for the next review, by pull request ("github.com/acme/widgets#42"). */
  drafts: Record<string, DraftComment[]>
  /** Adar's Viewed marks, by pull request: the commit each file was viewed at, and when the marks last changed. */
  viewed: Record<string, ViewedMarks>
  /** The version of each agent's work last reviewed, by its key (workKey). */
  reviewed: Record<string, WorkReviewMark>
  /** The comment box open in the diff (one at a time). */
  composer: { key: string; path: string; side: 'LEFT' | 'RIGHT'; line: number; startLine?: number; body: string; commit?: string } | null
  /** The verdict and what is being written in each review's boxes, by pull request, kept as the line comments are. */
  texts: Record<string, ReviewText>
  patch(key: string, p: Partial<ReviewEntry>): void
  setDrafts(pull: string, drafts: DraftComment[]): void
  setText(pull: string | null, p: Partial<ReviewText>): void
  /** Mark a file viewed at `head`, or not (null). */
  setViewedMark(pull: string, path: string, head: string | null): void
  setWorkReviewed(key: string, mark: WorkReviewMark | null): void
  setComposer(c: ReviewState['composer']): void
}

export interface ReviewText {
  event: ReviewEvent
  summary: string
  comment: string
}

export interface ViewedMarks {
  at: number
  files: Record<string, string>
}

/** A pull request's number, or 'work': the tab's own work (an agent's, before its pull request). */
export type ReviewId = number | 'work'

export const entryKey = (repo: string, id: ReviewId) => `${repo}\0${id}`

/** Where an agent's notes, Viewed marks and last review are kept: its worktree and branch. */
export const workKey = (path: string, branch: string | null) => `work:${path}#${branch ?? ''}`
export const isWorkKey = (key: string) => key.startsWith('work:')

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

const DRAFTS_KEY = 'adar.reviewDrafts.v1'

function loadDrafts(): Record<string, DraftComment[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, DraftComment[]> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!Array.isArray(v)) continue
      const list = v.filter(
        (d): d is DraftComment =>
          !!d && typeof d === 'object' && typeof d.path === 'string' && typeof d.line === 'number' && (d.side === 'LEFT' || d.side === 'RIGHT') && typeof d.body === 'string'
      )
      if (list.length) out[k] = list
    }
    return out
  } catch {
    return {}
  }
}

function saveDrafts(drafts: Record<string, DraftComment[]>): void {
  try {
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts))
  } catch {
    /* storage unavailable: kept for this run only */
  }
}

const TEXTS_KEY = 'adar.reviewTexts.v1'
const NO_TEXT: ReviewText = { event: 'comment', summary: '', comment: '' }

function loadTexts(): Record<string, ReviewText> {
  try {
    const out: Record<string, ReviewText> = {}
    for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(TEXTS_KEY) ?? '{}') as Record<string, Partial<ReviewText> | null>)) {
      if (typeof v?.summary !== 'string' || typeof v.comment !== 'string') continue
      out[k] = { event: v.event === 'approve' || v.event === 'request-changes' ? v.event : 'comment', summary: v.summary, comment: v.comment }
    }
    return out
  } catch {
    return {}
  }
}

const VIEWED_KEY = 'adar.reviewViewed.v1'
/** Pull requests whose marks are kept (the ones changed longest ago go first), and files per pull request. */
const MAX_VIEWED_PULLS = 200
const MAX_VIEWED_FILES = 2000

function loadViewed(): Record<string, ViewedMarks> {
  try {
    const raw = JSON.parse(localStorage.getItem(VIEWED_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, ViewedMarks> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const m = v as Partial<ViewedMarks> | null
      if (!m || typeof m.at !== 'number' || !m.files || typeof m.files !== 'object') continue
      const files: Record<string, string> = {}
      for (const [path, sha] of Object.entries(m.files)) if (typeof sha === 'string' && OBJECT_ID.test(sha)) files[path] = sha
      if (Object.keys(files).length) out[k] = { at: m.at, files }
    }
    return out
  } catch {
    return {}
  }
}

function saveViewed(viewed: Record<string, ViewedMarks>): void {
  try {
    localStorage.setItem(VIEWED_KEY, JSON.stringify(viewed))
  } catch {
    /* storage unavailable: kept for this run only */
  }
}

const REVIEWED_KEY = 'adar.workReviewed.v1'
/** Agents' work whose last review is kept (the oldest go first). */
const MAX_REVIEWED = 200

function loadReviewed(): Record<string, WorkReviewMark> {
  try {
    const raw = JSON.parse(localStorage.getItem(REVIEWED_KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, WorkReviewMark> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const m = v as Partial<WorkReviewMark> | null
      if (isWorkKey(k) && m && typeof m.head === 'string' && OBJECT_ID.test(m.head) && typeof m.tip === 'string' && OBJECT_ID.test(m.tip) && typeof m.at === 'string') out[k] = { head: m.head, tip: m.tip, at: m.at }
    }
    return out
  } catch {
    return {}
  }
}

export const useReview = create<ReviewState>()((set) => ({
  entries: {},
  drafts: loadDrafts(),
  viewed: loadViewed(),
  reviewed: loadReviewed(),
  composer: null,
  texts: loadTexts(),

  patch(key, p) {
    set((s) => ({ entries: { ...s.entries, [key]: { ...(s.entries[key] ?? EMPTY_ENTRY), ...p } } }))
  },

  setDrafts(pull, list) {
    set((s) => {
      const drafts = { ...s.drafts }
      if (list.length) drafts[pull] = list
      else delete drafts[pull]
      saveDrafts(drafts)
      return { drafts }
    })
  },

  setText(pull, p) {
    if (!pull) return
    set((s) => {
      const texts = { ...s.texts, [pull]: { ...(s.texts[pull] ?? NO_TEXT), ...p } }
      const { event, summary, comment } = texts[pull]
      if (event === NO_TEXT.event && !summary && !comment) delete texts[pull]
      try {
        localStorage.setItem(TEXTS_KEY, JSON.stringify(texts))
      } catch {
        /* storage unavailable: kept for this run only */
      }
      return { texts }
    })
  },

  setViewedMark(pull, path, head) {
    set((s) => {
      const files = { ...(s.viewed[pull]?.files ?? {}) }
      if (head) files[path] = head
      else delete files[path]
      const viewed = { ...s.viewed }
      const paths = Object.keys(files)
      if (paths.length > MAX_VIEWED_FILES) for (const p of paths.slice(0, paths.length - MAX_VIEWED_FILES)) delete files[p]
      if (paths.length) viewed[pull] = { at: Date.now(), files }
      else delete viewed[pull]
      const keys = Object.keys(viewed)
      if (keys.length > MAX_VIEWED_PULLS) for (const k of keys.sort((a, b) => viewed[a].at - viewed[b].at).slice(0, keys.length - MAX_VIEWED_PULLS)) delete viewed[k]
      saveViewed(viewed)
      return { viewed }
    })
  },

  setWorkReviewed(key, mark) {
    set((s) => {
      const reviewed = { ...s.reviewed }
      if (mark) reviewed[key] = mark
      else delete reviewed[key]
      const keys = Object.keys(reviewed)
      if (keys.length > MAX_REVIEWED) for (const k of keys.sort((a, b) => (reviewed[a].at < reviewed[b].at ? -1 : 1)).slice(0, keys.length - MAX_REVIEWED)) delete reviewed[k]
      try {
        localStorage.setItem(REVIEWED_KEY, JSON.stringify(reviewed))
      } catch {
        /* storage unavailable: kept for this run only */
      }
      return { reviewed }
    })
  },

  setComposer(composer) {
    set({ composer })
  }
}))

const NO_DRAFTS: DraftComment[] = []

/** The line comments kept for a pull request's next review. */
export const useDrafts = (pull: string | null) => useReview((s) => (pull ? (s.drafts[pull] ?? NO_DRAFTS) : NO_DRAFTS))

export const useReviewText = (pull: string | null): ReviewText => useReview((s) => (pull ? s.texts[pull] : undefined) ?? NO_TEXT)

/** A review view's entry (EMPTY_ENTRY until loaded). */
export const useReviewEntry = (repo: string, id: ReviewId) => useReview((s) => s.entries[entryKey(repo, id)] ?? EMPTY_ENTRY)
