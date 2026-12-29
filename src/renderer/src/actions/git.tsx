// User-level git actions with UX: confirmations, toasts, busy indicators,
// conflict handling, refresh and undo/redo. Every UI entry point (toolbar,
// context menus, drag & drop, command palette, shortcuts) should call these
// instead of `api` directly so behaviour is consistent.

import type { ReactNode } from 'react'
import { Pin } from 'lucide-react'
import { api, isMac, newOpId, isElectron } from '@renderer/api/client'
import { choose, confirm, form, prompt, validateRefName } from '@renderer/components/common/dialogs'
import { showContextMenu, type MenuItem } from '@renderer/components/common/ContextMenu'
import { toast } from '@renderer/components/common/toast'
import { keepMatches, mergedPullOf } from '@renderer/lib/cleanup'
import type { DraggedRef } from '@renderer/lib/dnd'
import { pluralize, summarizeList } from '@renderer/lib/format'
import { pullNoun, pullRef } from '@renderer/lib/pulls'
import { cleanMessage } from '@renderer/components/details/message'
import { openFolderOfRepos, suggestGroup } from './groups'
import { reachGraph } from './view'
import { refDropActions } from '@renderer/lib/refDrop'
import { currentBranch, defaultRemote, localForRemote, mainBranch, mainItTracks, remoteBranchName } from '@renderer/lib/refs'
import { pullNounFor, pullRequestForDrop, shouldOfferPullRequest, usePulls } from '@renderer/components/pulls/pullStore'
import { StaleHistoryError, useApp, type CenterView, type HistoryEntry, type RefreshScope, type RepoTab } from '@renderer/store/appStore'
import { describeError, AdarError } from '@shared/errors'
import type { DiffTarget, FileChange, HeadSnapshot, OperationResult, PullMode, Ref, ResetMode, ReviewedPath, RewordInfo, Stash } from '@shared/types'

// ── Helpers ────────────────────────────────────────────────────────────────

const store = () => useApp.getState()
const tabOf = (repo: string): RepoTab | undefined => store().tabs.find((t) => t.path === repo)
const UNDO_MS = 8000
const ALL: RefreshScope[] = ['info', 'refs', 'log', 'status']

export function refresh(repo: string, scopes: RefreshScope[] = ALL): Promise<void> {
  return store().refresh(repo, scopes)
}

/** The toast that says an action was done, so that record() can put Undo in it. */
export interface Note {
  id?: number
}

const offers = new Map<string, number>()

function withdrawUndo(repo: string): void {
  const id = offers.get(repo)
  if (id !== undefined) toast.update(id, { actions: undefined })
  offers.delete(repo)
}

/** Keep how to undo what was just done, and offer it in the toast that says so. Only the newest toast has Undo. */
export function record(repo: string, entry: HistoryEntry, note: Note = {}, detail?: string): void {
  store().pushHistory(repo, entry)
  withdrawUndo(repo)
  if (note.id === undefined || !tabOf(repo)) return
  offers.set(repo, note.id)
  toast.update(note.id, { duration: UNDO_MS, ...(detail && { detail }), actions: [{ label: 'Undo', hint: isMac ? '⌘Z' : 'Ctrl+Z', onClick: () => void undo(repo, entry) }] })
}

/**
 * After an operation that moved the branch: undo takes it back, keeping uncommitted changes (as unstaged ones). Without
 * `moved` someone else moved it too, and there is no undo to offer.
 */
function recordMove(repo: string, label: string, res: OperationResult | undefined, note: Note): void {
  const m = res?.moved
  if (!m) return
  const go = async (to: string, at?: HeadSnapshot) => {
    await api.reset(repo, to, 'keep', at)
    await refresh(repo)
  }
  record(repo, { label, head: { sha: m.to, branch: m.branch }, undo: (at) => go(m.from, at), redo: (at) => go(m.to, at) }, note)
}

interface RunOpts<T> {
  /** Busy key suffix, e.g. 'push' → busy['push:/repo']. */
  busy?: string
  busyLabel?: string
  /** Toast on success. */
  success?: string | ((value: T) => string | null)
  /** Filled in with the success toast, for record(). */
  note?: Note
  /** Show a loading toast while running. */
  loadingToast?: string
  refresh?: RefreshScope[] | false
}

/** Run an async git operation with busy state, toasts and refresh. Returns undefined on failure (already toasted). */
async function run<T>(repo: string, opts: RunOpts<T>, fn: () => Promise<T>): Promise<T | undefined> {
  const busyKey = opts.busy ? `${opts.busy}:${repo}` : null
  if (busyKey) store().setBusy(busyKey, opts.busyLabel ?? opts.busy!)
  const loadingId = opts.loadingToast ? toast.loading(opts.loadingToast) : null
  let value: T | undefined
  try {
    value = await fn()
    const msg = typeof opts.success === 'function' ? opts.success(value) : opts.success
    if (loadingId !== null) {
      if (msg) toast.update(loadingId, { kind: 'success', message: msg })
      else toast.dismiss(loadingId)
    } else if (msg) {
      const id = toast.success(msg)
      if (opts.note) opts.note.id = id
    }
  } catch (err) {
    if (loadingId !== null) toast.dismiss(loadingId)
    if (!(err instanceof AdarError && err.code === 'CANCELLED')) toast.error(err)
    value = undefined
  } finally {
    if (busyKey) store().setBusy(busyKey, null)
  }
  // Awaited so callers observe fresh state once the action resolves.
  if (opts.refresh !== false) await refresh(repo, opts.refresh ?? ALL).catch(() => undefined)
  return value
}

const SLOW_COMMIT_MS = 5000

/** A commit takes as long as its hooks do, and holds up the rest of the repository meanwhile: a slow one can be stopped. */
async function stoppable<T>(repo: string, commits: () => Promise<T>): Promise<T> {
  let id: number | null = null
  const slow = setTimeout(() => {
    id = toast.loading(`Still committing in ${tabOf(repo)?.name ?? repo}`, {
      detail: 'A hook or the signature has not finished.',
      actions: [{ label: 'Cancel commit', onClick: () => {
        id = toast.loading('Stopping the commit…')
        api.cancelCommit(repo).catch(toast.error)
      } }]
    })
  }, SLOW_COMMIT_MS)
  try {
    return await commits()
  } catch (err) {
    if (err instanceof AdarError && err.code === 'CANCELLED') toast.info('Commit cancelled. Your changes are still here.')
    throw err
  } finally {
    clearTimeout(slow)
    if (id !== null) toast.dismiss(id)
  }
}

function headSha(repo: string): string | null {
  return tabOf(repo)?.refs?.head.sha ?? tabOf(repo)?.info?.head.sha ?? null
}

/** HEAD as the user sees it: what is done from it is refused when it has moved since. */
export function headSeen(repo: string): HeadSnapshot | undefined {
  const head = tabOf(repo)?.refs?.head ?? tabOf(repo)?.info?.head
  return head?.sha || (head?.unborn && head.branch) ? { sha: head.sha, branch: head.branch ?? null } : undefined
}

function headLabel(repo: string): string | null {
  const head = tabOf(repo)?.refs?.head ?? tabOf(repo)?.info?.head
  if (!head) return null
  return head.branch ?? head.sha
}

function isDirty(repo: string): boolean {
  const st = tabOf(repo)?.status
  return !!st && (st.staged.length > 0 || st.unstaged.some((f) => f.status !== 'untracked') || st.conflicted.length > 0)
}

const OPERATION_LABEL: Record<string, string> = {
  merge: 'Merge',
  rebase: 'Rebase',
  'rebase-interactive': 'Rebase',
  'cherry-pick': 'Cherry-pick',
  revert: 'Revert',
  am: 'Patch application',
  bisect: 'Bisect'
}

/** Toast + navigation for operations that may stop on conflicts. */
export function handleOperationResult(repo: string, res: OperationResult | undefined, successMsg: string, note: Note = {}): boolean {
  if (!res) return false
  if (res.ok) {
    // Some successes come with a caveat worth showing (e.g. a stash applied without restoring its index).
    const caveat = /staging was kept|applied as unstaged/i.test(res.message) ? summarizeOutput(res.message) : ''
    if (caveat) note.id = toast.info(`${successMsg ? successMsg + '. ' : ''}${caveat}`)
    else if (successMsg) note.id = toast.success(successMsg)
    return true
  }
  if (res.conflicts.length) {
    const label = OPERATION_LABEL[res.state] ?? 'Operation'
    toast.warning(`${label} stopped with ${res.conflicts.length} conflicted file${res.conflicts.length === 1 ? '' : 's'}`, {
      actions: [{ label: 'Resolve conflicts', onClick: () => openConflict(repo, res.conflicts[0]) }]
    })
    store().select(repo, { kind: 'wip' })
    return false
  }
  if (res.state === 'rebase-interactive' || res.state === 'rebase') {
    toast.info(res.message || 'Rebase paused. Make your changes, then Continue.')
    store().select(repo, { kind: 'wip' })
    return false
  }
  const summary = summarizeOutput(res.message)
  toast.error(summary || 'Operation failed', { detail: res.message.trim() !== summary ? res.message.trim() : undefined })
  return false
}

/** First meaningful line of git output (no hints, status chatter or error:/fatal: prefixes). */
function summarizeOutput(text: string): string {
  const lines = (text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(hint:|on branch |your branch |\(use "git|nothing to commit|changes not staged|untracked files:)/i.test(l))
  const important = lines.find((l) => /^(fatal|error):/i.test(l)) ?? lines[0] ?? ''
  return important.replace(/^(fatal|error|warning):\s*/i, '').replace(/:$/, '')
}

function isOverwriteError(err: unknown): boolean {
  const text = `${(err as AdarError)?.stderr ?? ''} ${(err as Error)?.message ?? ''}`
  return /would be overwritten|commit your changes or stash them|Please move or remove them/i.test(text)
}

// ── Repository lifecycle ──────────────────────────────────────────────────

export async function openRepoDialog(): Promise<void> {
  const dir = await api.pickDirectory({ title: 'Open a folder' })
  if (!dir) return
  await openRepoAt(dir)
}

/**
 * Windows: open a repository inside WSL. The picker starts in the default distribution's home folder
 * (others are under Linux in the same picker); git then runs inside the distribution.
 */
export async function openWslRepoDialog(): Promise<void> {
  const home = await api.wslHomeFolder().catch(() => null)
  if (!home) {
    toast.error('WSL is not installed, or it has no Linux distribution. Install one with: wsl --install')
    return
  }
  const dir = await api.pickDirectory({ title: 'Open a Git repository in WSL', defaultPath: home })
  if (!dir) return
  await openRepoAt(dir)
}

export async function openRepoAt(dir: string, at?: number): Promise<boolean> {
  return !!(await openProjectAt(dir, at))
}

/**
 * The path of the tab it opened; true when it opened a group, or something else that is no single tab. `grouped`: it
 * goes in a group next, so grouping it with others is not offered.
 */
export async function openProjectAt(dir: string, at?: number, grouped = false): Promise<string | boolean> {
  try {
    const path = await store().openRepo(dir, { at })
    if (!grouped) void suggestGroup(path)
    return path
  } catch (err) {
    if (err instanceof AdarError && err.code === 'UNTRUSTED_REPO') return (await trustAndOpen(dir, err)) ?? false
    if (err instanceof AdarError && err.code === 'NOT_A_REPO') {
      // A project folder holding repositories (api, app, landing…): open them as a group.
      const inside = await api.findRepositories(dir).catch(() => [])
      if (inside.length) return openFolderOfRepos(dir, inside)
      if (isElectron) return openPlainAt(dir, at)
      const ok = await confirm({
        title: 'Not a Git repository',
        message: `${dir} is not a Git repository. Initialize one here?`,
        confirmLabel: 'Initialize',
        startOnCancel: true
      })
      if (ok) return initRepoAt(dir)
    } else if (err instanceof AdarError && err.code === 'NOT_FOUND') {
      const recent = store().recent.some((r) => r.path === dir)
      toast.error(`Folder not found: ${dir}`, {
        actions: recent
          ? [
              {
                label: 'Remove from recent',
                onClick: () => void api.removeRecentRepo(dir).then(() => store().refreshRecent())
              }
            ]
          : undefined
      })
    } else toast.error(err)
    return false
  }
}

export async function openPlainFolder(dir: string, at?: number): Promise<boolean> {
  return !!(await openPlainAt(dir, at))
}

async function openPlainAt(dir: string, at?: number): Promise<string | false> {
  try {
    return await store().openRepo(dir, { folder: true, at })
  } catch (err) {
    toast.error(err)
    return false
  }
}

/**
 * A repository whose local config makes git run commands: show what it runs and let the user decide.
 * Resolves to the opened tab's path, or null.
 */
export async function trustAndOpen(dir: string, err: AdarError): Promise<string | null> {
  const entries = err.details ?? []
  const ok = await confirm({
    title: 'Trust this repository?',
    message: (
      <>
        <p style={{ margin: '0 0 8px' }}>
          Its configuration tells git to run these commands automatically. Only continue if you trust where this repository came from.
        </p>
        <pre className="selectable" style={{ margin: 0, maxHeight: 180, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
          {entries.join('\n') || err.message}
        </pre>
      </>
    ),
    confirmLabel: 'Trust and open',
    danger: true
  })
  if (!ok) return null
  try {
    await api.trustRepo(dir)
    return await store().openRepo(dir)
  } catch (e) {
    toast.error(e)
    return null
  }
}

export async function initRepoAt(dir: string): Promise<boolean> {
  try {
    const info = await api.initRepo(dir)
    await store().openRepo(info.path)
    toast.success(`Initialized repository in ${info.name}`)
    return true
  } catch (err) {
    toast.error(err)
    return false
  }
}

/** Clone and open. Pass `opId` to follow progress events (store.progress[opId]). */
export async function cloneRepo(url: string, parentDir: string, dirName?: string, opId: string = newOpId('clone')): Promise<boolean> {
  const id = toast.loading(`Cloning ${url}…`)
  store().setBusy(`clone:${opId}`, 'Cloning…')
  try {
    const info = await api.cloneRepo(url, parentDir, { dirName: dirName || undefined, opId })
    toast.update(id, { kind: 'success', message: `Cloned ${info.name}` })
    await store().openRepo(info.path)
    return true
  } catch (err) {
    toast.dismiss(id)
    toast.error(err)
    return false
  } finally {
    store().setBusy(`clone:${opId}`, null)
    store().setProgress(opId, null)
  }
}

// ── Navigation helpers ────────────────────────────────────────────────────

export function openDiff(repo: string, target: DiffTarget, siblings?: DiffTarget[], back?: CenterView): void {
  store().setCenter(repo, { kind: 'diff', target, siblings, ...(back && { back }) })
}

let jumps = 0

export function openChanges(repo: string, files: FileChange[], targets: DiffTarget[], path?: string, below?: boolean): void {
  store().setCenter(repo, { kind: 'changes', files, targets, path, n: ++jumps, ...(below !== undefined && { below }) })
}

export function openConflict(repo: string, path: string): void {
  store().setCenter(repo, { kind: 'conflict', path })
}

export function openFileHistory(repo: string, path: string): void {
  store().setCenter(repo, { kind: 'history', path })
}

export function openBlame(repo: string, path: string, rev?: string): void {
  store().setCenter(repo, { kind: 'blame', path, rev })
}

export function focusCommit(repo: string): void {
  reachGraph(repo)
  store().showRight()
  store().select(repo, { kind: 'wip' })
  setTimeout(() => document.querySelector<HTMLElement>('[data-commit-summary]')?.focus(), 50)
}

export function showGraph(repo: string): void {
  store().setCenter(repo, { kind: 'graph' })
}

export async function copyText(text: string, what = 'Copied to clipboard'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(what)
    return
  } catch {
    // navigator.clipboard rejects when the document is not focused (e.g. right after a menu click).
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  if (ok) toast.success(what)
  else toast.error('Could not access the clipboard')
}

// ── Checkout & branches ───────────────────────────────────────────────────

/** Checkout a local branch, tag or sha (handles a dirty working tree). */
export async function checkout(repo: string, ref: string, opts: { silent?: boolean } = {}): Promise<boolean> {
  // Git keeps a branch in one worktree at a time: offer to open the one that has it instead.
  const elsewhere = tabOf(repo)?.refs?.branches.find((b) => b.name === ref)?.worktree
  if (elsewhere) {
    void import('./worktrees').then((m) => m.offerBusyBranch(repo, ref, elsewhere))
    return false
  }
  const previous = headLabel(repo)
  const doCheckout = async (force?: boolean) => {
    await api.checkout(repo, ref, { force })
  }
  store().setBusy(`checkout:${repo}`, `Checking out ${ref}…`)
  try {
    try {
      await doCheckout()
    } catch (err) {
      if (!isOverwriteError(err)) throw err
      const choice = await choose<'stash' | 'force'>({
        title: `Checkout ${ref}`,
        message: 'Your local changes would be overwritten by this checkout.',
        options: [
          { value: 'stash', label: 'Stash changes and checkout', description: 'Your changes are saved in a stash you can pop later.' },
          { value: 'force', label: 'Discard changes and checkout', description: 'Local modifications are lost.', danger: true }
        ]
      })
      if (!choice) return false
      if (choice === 'stash') {
        const sha = await api.stashSave(repo, { includeUntracked: true, message: `Auto-stash before checkout of ${ref}` })
        const pop = { actions: [{ label: 'Pop stash', onClick: () => void popStash(repo, { index: 0, sha }) }] }
        try {
          await doCheckout()
        } catch (err) {
          toast.info('Your changes are in a stash', pop)
          throw err
        }
        toast.info('Changes were stashed', pop)
      } else await doCheckout(true)
    }
    const note: Note = opts.silent ? {} : { id: toast.success(`Checked out ${ref}`) }
    if (previous && previous !== ref) {
      record(repo, {
        label: `Checkout ${ref}`,
        undo: async () => {
          await api.checkout(repo, previous)
          await refresh(repo)
        },
        redo: async () => {
          await api.checkout(repo, ref)
          await refresh(repo)
        }
      }, note)
    }
    return true
  } catch (err) {
    const busy = /already (?:checked out|used by worktree) at '([^']+)'/.exec(`${(err as AdarError).stderr ?? ''} ${(err as Error).message}`)
    if (busy) void import('./worktrees').then((m) => m.offerBusyBranch(repo, ref, busy[1]))
    else toast.error(err)
    return false
  } finally {
    store().setBusy(`checkout:${repo}`, null)
    void refresh(repo)
  }
}

/** Checkout a remote branch: uses the existing tracking branch or creates one. */
export async function checkoutRemote(repo: string, remoteRef: Ref): Promise<boolean> {
  const local = localForRemote(tabOf(repo)?.refs ?? null, remoteRef)
  if (local) {
    const ok = await checkout(repo, local.name)
    if (ok && local.behind && local.behind > 0 && !local.ahead) {
      toast.info(`${local.name} is ${local.behind} commit(s) behind ${remoteRef.name}`, {
        actions: [{ label: 'Fast-forward', onClick: () => void fastForward(repo, local.name, remoteRef.name) }]
      })
    }
    return ok
  }
  // The backend creates a local tracking branch named like the remote branch.
  const localName = remoteBranchName(remoteRef)
  const same = tabOf(repo)?.refs?.branches.find((b) => b.name === localName)
  if (same?.sha === remoteRef.sha) return checkout(repo, localName)
  if (same) {
    const which = await choose<'mine' | 'new'>({
      title: `You already have a branch called ${localName}`,
      message: `${same.upstream ? `It tracks ${same.upstream}` : 'It tracks nothing'}, and is not at the same commit as ${remoteRef.name}.`,
      options: [
        { value: 'mine', label: `Check out your ${localName}`, description: 'The branch you have here, as it is.' },
        { value: 'new', label: `Create a branch at ${remoteRef.name}…`, description: 'With another name.' }
      ]
    })
    if (which === 'mine') return checkout(repo, localName)
    if (which === 'new') await createBranch(repo, remoteRef.name, { name: remoteRef.name.replace(/\//g, '-') })
    return false
  }
  const ok = await checkout(repo, remoteRef.name, { silent: true })
  if (ok) toast.success(`Created ${localName} tracking ${remoteRef.name}`)
  return ok
}

/** Double-click / checkout on any ref. */
export async function checkoutRef(repo: string, ref: Pick<Ref, 'name' | 'type'> & Partial<Ref>): Promise<boolean> {
  if (ref.type === 'remote') return checkoutRemote(repo, ref as Ref)
  return checkout(repo, ref.name)
}

export async function createBranch(repo: string, startPoint?: string, opts: { checkout?: boolean; name?: string } = {}): Promise<void> {
  const where = startPoint ? (startPoint.length === 40 ? startPoint.slice(0, 7) : startPoint) : headLabel(repo) ?? 'HEAD'
  const name = await prompt({
    title: 'Create branch',
    message: `New branch at ${where}`,
    label: 'Branch name',
    placeholder: 'feature/my-change',
    defaultValue: opts.name,
    confirmLabel: opts.checkout === false ? 'Create' : 'Create and checkout',
    monospace: true,
    validate: (v) => validateRefName(v) ?? (tabOf(repo)?.refs?.branches.some((b) => b.name === v.trim()) ? 'A branch with this name already exists' : null)
  })
  if (!name) return
  const branch = name.trim()
  const checkoutNew = opts.checkout !== false
  const previous = headLabel(repo)
  const note: Note = {}
  const ok = await run(repo, { note, success: `Created branch ${branch}` }, () =>
    api.createBranch(repo, branch, startPoint, { checkout: checkoutNew }).then(() => true)
  )
  const createdTip = ok ? (await api.getRefs(repo).catch(() => null))?.branches.find((b) => b.name === branch)?.sha : undefined
  if (ok) {
    record(repo, {
      label: `Create branch ${branch}`,
      undo: async () => {
        // Force-delete only while the branch still points where it was created; otherwise let git refuse
        // to delete unmerged work.
        const refs = await api.getRefs(repo)
        const tip = refs.branches.find((b) => b.name === branch)?.sha
        if (checkoutNew && previous) await api.checkout(repo, previous)
        await api.deleteBranch(repo, branch, tip && tip === createdTip ? { force: true, expect: tip } : {})
        await refresh(repo)
      },
      redo: async () => {
        await api.createBranch(repo, branch, startPoint, { checkout: checkoutNew })
        await refresh(repo)
      }
    }, note)
  }
}

/** A delete confirmation's note for a branch the repository keeps out of Clean up branches (Never clean up). */
function keptNote(repo: string, name: string): ReactNode {
  const kept = tabOf(repo)?.info?.keptBranches ?? []
  const rule = kept.find((p) => p === name) ?? kept.find((p) => keepMatches(p, name))
  if (!rule) return null
  return (
    <span className="md-kept-why">
      <Pin size={13} />
      <span>
        You keep {rule} in this repository: Clean up branches never offers {rule === name ? 'it' : name}. Deleting it here does not change that.
      </span>
    </span>
  )
}

export async function deleteBranch(repo: string, branch: Ref): Promise<boolean> {
  const note = keptNote(repo, branch.name)
  const remoteNote = branch.upstream && !branch.upstreamGone ? `The remote branch ${branch.upstream} is not deleted.` : undefined
  if (branch.isHead) {
    // Git cannot delete the checked-out branch: ask which one to check out instead, then delete.
    const refs = tabOf(repo)?.refs ?? null
    const others = refs?.branches.filter((b) => b.name !== branch.name) ?? []
    if (!others.length) {
      toast.warning(`${branch.name} is the only local branch. Create another branch to delete it.`)
      return false
    }
    const checkedOut = `${branch.name} is checked out, so Adar checks out another branch before deleting it.${remoteNote ? ` ${remoteNote}` : ''}`
    const res = await form({
      title: `Delete branch ${branch.name}?`,
      message: note ? (
        <>
          {checkedOut}
          {note}
        </>
      ) : (
        checkedOut
      ),
      fields: [
        {
          type: 'select',
          name: 'target',
          label: 'Check out',
          options: others.map((b) => ({ value: b.name, label: b.name })),
          defaultValue: mainBranch(refs, branch.name)?.name
        }
      ],
      confirmLabel: 'Check out and delete',
      danger: true
    })
    if (!res || !(await checkout(repo, String(res.target), { silent: true }))) return false
  } else {
    const ok = await confirm({
      title: `Delete branch ${branch.name}?`,
      message: note ? (
        <>
          {remoteNote}
          {note}
        </>
      ) : (
        remoteNote
      ),
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return false
  }
  const sha = branch.sha
  const upstream = branch.upstream
  const doDelete = async (force: boolean) => {
    await api.deleteBranch(repo, branch.name, { force, expect: sha })
  }
  try {
    let why: string | undefined
    try {
      await doDelete(false)
    } catch (err) {
      if (!/not fully merged/i.test(`${(err as AdarError).stderr ?? ''} ${(err as Error).message}`)) throw err
      // Git only says the branch is not in its upstream or, with none left, in HEAD: a branch merged into a main
      // that was not pulled, or looked at from another branch, loses nothing. Ask only about commits that would go.
      const own = await api.getBranchOwnCommits(repo, branch.name).catch(() => null)
      const pr = own === 0 ? undefined : mergedPullOf(usePulls.getState().repos[repo]?.data ?? null, branch)
      if (pr) why = `Its ${pullNoun(pr.provider)} ${pullRef(pr)} was merged`
      else if (own !== 0) {
        const force = await confirm({
          title: `${branch.name} is not fully merged`,
          message:
            own === null
              ? 'Deleting it may lose commits that are not on any other branch. Delete anyway?'
              : `It has ${pluralize(own, 'commit')} that ${own === 1 ? 'is' : 'are'} in no other branch, here or on a remote. After deleting, only Undo brings ${own === 1 ? 'it' : 'them'} back. Delete anyway?`,
          confirmLabel: 'Force delete',
          danger: true
        })
        if (!force) return false
      }
      await doDelete(true)
    }
    const note: Note = { id: toast.success(`Deleted branch ${branch.name}`) }
    record(repo, {
      label: `Delete branch ${branch.name}`,
      undo: async () => {
        await api.createBranch(repo, branch.name, sha, { checkout: false })
        if (upstream) await api.setUpstream(repo, branch.name, upstream).catch(() => undefined)
        await refresh(repo)
      },
      redo: async () => {
        await api.deleteBranch(repo, branch.name, { force: true, expect: sha })
        await refresh(repo)
      }
    }, note, why || `It was at ${sha.slice(0, 7)}`)
    return true
  } catch (err) {
    toast.error(err)
    return false
  } finally {
    void refresh(repo)
  }
}

export async function deleteRemoteBranch(repo: string, remoteRef: Ref): Promise<void> {
  const remote = remoteRef.remote ?? remoteRef.name.split('/')[0]
  const branch = remoteBranchName(remoteRef)
  const ok = await confirm({
    title: `Delete ${remoteRef.name} from ${remote}?`,
    message: (
      <>
        This deletes the branch on the remote server for everyone.
        {keptNote(repo, branch)}
      </>
    ),
    confirmLabel: 'Delete remote branch',
    danger: true
  })
  if (!ok) return
  await run(repo, { busy: 'push', busyLabel: 'Deleting remote branch…', success: `Deleted ${remoteRef.name}` }, () =>
    api.deleteRemoteBranch(repo, remote, branch)
  )
}

export async function renameBranch(repo: string, branch: Ref): Promise<void> {
  const name = await prompt({
    title: `Rename ${branch.name}`,
    label: 'New name',
    defaultValue: branch.name,
    monospace: true,
    confirmLabel: 'Rename',
    validate: (v) => validateRefName(v) ?? (v.trim() !== branch.name && tabOf(repo)?.refs?.branches.some((b) => b.name === v.trim()) ? 'Name already in use' : null)
  })
  if (!name || name.trim() === branch.name) return
  const next = name.trim()
  const note: Note = {}
  const ok = await run(repo, { note, success: `Renamed to ${next}` }, () =>
    api.renameBranch(repo, branch.name, next).then(() => {
      moveGraphFilters(repo, (r) => (r === branch.fullName ? `refs/heads/${next}` : r))
      return true
    })
  )
  if (ok)
    record(repo, {
      label: `Rename ${branch.name}`,
      undo: async () => {
        await api.renameBranch(repo, next, branch.name)
        await refresh(repo)
      },
      redo: async () => {
        await api.renameBranch(repo, branch.name, next)
        await refresh(repo)
      }
    }, note)
}

function moveGraphFilters(repo: string, to: (ref: string) => string): void {
  useApp.setState((s) => ({
    tabs: s.tabs.map((t) => (t.path === repo ? { ...t, hiddenRefs: t.hiddenRefs.map(to), soloRef: t.soloRef && to(t.soloRef) } : t))
  }))
}

export async function setUpstreamDialog(repo: string, branch: Ref): Promise<void> {
  const remotes = tabOf(repo)?.refs?.remotes.filter((r) => !r.isSymbolic) ?? []
  const options = [{ value: '', label: '— none (unset upstream) —' }, ...remotes.map((r) => ({ value: r.name, label: r.name }))]
  const res = await form({
    title: `Set upstream for ${branch.name}`,
    fields: [{ type: 'select', name: 'upstream', label: 'Upstream branch', options, defaultValue: branch.upstream ?? '' }],
    confirmLabel: 'Save'
  })
  if (!res) return
  const up = String(res.upstream) || null
  await run(repo, { success: up ? `${branch.name} now tracks ${up}` : `Upstream unset`, refresh: ['refs'] }, () =>
    api.setUpstream(repo, branch.name, up)
  )
}

export async function fastForward(repo: string, branch: string, to: string): Promise<void> {
  const cur = currentBranch(tabOf(repo)?.refs ?? null)
  if (cur?.name === branch) {
    const note: Note = {}
    const res = await run(repo, { busy: 'merge', busyLabel: 'Fast-forwarding…' }, () => api.merge(repo, to, { ffOnly: true }))
    if (handleOperationResult(repo, res, `Fast-forwarded ${branch} to ${to}`, note)) recordMove(repo, `Fast-forward ${branch}`, res, note)
  } else {
    await run(repo, { success: `Fast-forwarded ${branch} to ${to}` }, () => api.fastForwardBranch(repo, branch, to))
  }
}

/** Merge `source` into `into` (default: current branch). Checks out `into` first when needed. */
export async function merge(repo: string, source: string, into?: string): Promise<void> {
  const cur = currentBranch(tabOf(repo)?.refs ?? null)
  if (into && cur?.name !== into) {
    const ok = await confirm({
      title: `Merge ${source} into ${into}`,
      message: `${into} will be checked out first.`,
      confirmLabel: 'Checkout and merge'
    })
    if (!ok || !(await checkout(repo, into, { silent: true }))) return
  }
  const target = into ?? cur?.name ?? 'HEAD'
  const note: Note = {}
  const res = await run(repo, { busy: 'merge', busyLabel: `Merging ${source}…` }, () => api.merge(repo, source))
  if (handleOperationResult(repo, res, `Merged ${source} into ${target}`, note)) recordMove(repo, `Merge ${source}`, res, note)
}

/** Rebase `branch` (default: current) onto `onto`. */
export async function rebase(repo: string, onto: string, branch?: string): Promise<void> {
  const cur = currentBranch(tabOf(repo)?.refs ?? null)
  if (branch && cur?.name !== branch) {
    const ok = await confirm({
      title: `Rebase ${branch} onto ${onto}`,
      message: `${branch} will be checked out first.`,
      confirmLabel: 'Checkout and rebase'
    })
    if (!ok || !(await checkout(repo, branch, { silent: true }))) return
  }
  const name = branch ?? cur?.name ?? 'HEAD'
  const note: Note = {}
  const res = await run(repo, { busy: 'rebase', busyLabel: `Rebasing onto ${onto}…` }, () => api.rebase(repo, onto))
  if (handleOperationResult(repo, res, `Rebased ${name} onto ${onto}`, note)) recordMove(repo, `Rebase ${name}`, res, note)
}

export function startInteractiveRebase(repo: string, base: string): void {
  if (isDirty(repo)) {
    toast.warning('Commit or stash your changes before an interactive rebase.')
    return
  }
  store().setCenter(repo, { kind: 'rebase', base })
}

export async function cherryPick(repo: string, shas: string[]): Promise<void> {
  if (!shas.length) return
  const note: Note = {}
  const res = await run(repo, { busy: 'cherry-pick', busyLabel: 'Cherry-picking…' }, () => api.cherryPick(repo, shas))
  if (handleOperationResult(repo, res, shas.length === 1 ? `Cherry-picked ${shas[0].slice(0, 7)}` : `Cherry-picked ${shas.length} commits`, note)) recordMove(repo, 'Cherry-pick', res, note)
}

export async function revert(repo: string, sha: string, isMerge = false): Promise<void> {
  let mainline: number | undefined
  if (isMerge) {
    const pick = await choose<number>({
      title: 'Revert merge commit',
      message: 'Which parent should be considered the mainline?',
      options: [
        { value: 1, label: 'Parent 1 (the branch merged into)', description: 'Usual choice' },
        { value: 2, label: 'Parent 2 (the merged branch)' }
      ]
    })
    if (!pick) return
    mainline = pick
  }
  const note: Note = {}
  const res = await run(repo, { busy: 'revert', busyLabel: 'Reverting…' }, () => api.revert(repo, sha, { mainline }))
  if (handleOperationResult(repo, res, `Reverted ${sha.slice(0, 7)}`, note)) recordMove(repo, `Revert ${sha.slice(0, 7)}`, res, note)
}

export async function reset(repo: string, target: string, mode?: ResetMode): Promise<void> {
  const seen = headSeen(repo)
  const label = headLabel(repo) ?? 'HEAD'
  let chosen = mode
  if (!chosen) {
    chosen =
      (await choose<ResetMode>({
        title: `Reset ${label} to ${target.slice(0, 7)}`,
        options: [
          { value: 'soft', label: 'Soft', description: 'Keep all changes staged.' },
          { value: 'mixed', label: 'Mixed', description: 'Keep changes in the working directory, unstaged.' },
          { value: 'hard', label: 'Hard', description: 'Discard all changes. Uncommitted work is lost.', danger: true }
        ]
      })) ?? undefined
    if (!chosen) return
  }
  if (chosen === 'hard' && isDirty(repo)) {
    const ok = await confirm({
      title: 'Hard reset with uncommitted changes',
      message: 'All uncommitted changes will be permanently discarded.',
      confirmLabel: 'Reset hard',
      danger: true
    })
    if (!ok) return
  }
  const before = seen?.sha
  const m = chosen
  const note: Note = {}
  const ok = await run(repo, { note, success: `Reset ${label} to ${target.slice(0, 7)} (${m})` }, () => api.reset(repo, target, m, seen).then(() => true))
  if (ok && before)
    record(repo, {
      label: `Reset (${m})`,
      ...(/^[0-9a-f]{40,64}$/.test(target) && { head: { sha: target, branch: seen.branch } }),
      // Undo with the same mode: mixed restores the index too (soft would leave a staged revert behind).
      undo: async (at) => {
        if (m === 'hard') await guardHardReset(repo, 'Undoing this hard reset')
        await api.reset(repo, before, m, at)
        await refresh(repo)
      },
      redo: async (at) => {
        if (m === 'hard') await guardHardReset(repo, 'Redoing this hard reset')
        await api.reset(repo, target, m, at)
        await refresh(repo)
      }
    }, note)
}

// ── Drag & drop of refs ───────────────────────────────────────────────────

/** Show the GitKraken-style action menu when a ref is dropped on another ref. */
export function handleRefDrop(repo: string, source: DraggedRef, target: DraggedRef, at: { clientX: number; clientY: number }): void {
  if (source.fullName === target.fullName) return
  const refs = tabOf(repo)?.refs ?? null
  const cur = currentBranch(refs)?.name ?? null
  // Use the full ref name when a branch, remote branch and/or tag share the short name.
  const all = refs ? [...refs.branches, ...refs.remotes, ...refs.tags] : []
  const rev = (r: { name: string; fullName?: string }) =>
    r.fullName && all.filter((x) => x.name === r.name).length > 1 ? r.fullName : r.name
  const remote = target.type === 'remote' ? refs?.remotes.find((r) => r.fullName === target.fullName)?.remote : undefined
  const actions = refDropActions(source, { ...target, remote }, cur, rev)
  if (!actions.length) return
  const items: MenuItem[] = [{ type: 'header', label: `${source.name} → ${target.name}` }]
  for (const a of actions) {
    switch (a.kind) {
      case 'separator':
        items.push({ type: 'separator' })
        break
      case 'fast-forward':
        items.push({ label: a.label, onClick: () => fastForward(repo, a.branch, a.to) })
        break
      case 'merge':
        items.push({ label: a.label, onClick: () => merge(repo, a.source, a.into) })
        break
      case 'rebase':
        items.push({ label: a.label, onClick: () => rebase(repo, a.onto, a.branch) })
        break
      case 'reset':
        items.push({ label: a.label, onClick: () => reset(repo, a.sha) })
        break
      case 'push':
        items.push({ label: a.label, onClick: () => push(repo, { branch: a.branch, remote: a.remote, remoteBranch: a.remoteBranch }) })
        break
    }
  }
  const pr = pullRequestForDrop(repo, source, target)
  if (pr) {
    items.push(
      { type: 'separator' },
      { label: `Create ${pullNounFor(repo)} into ${pr.base}…`, onClick: () => void import('./pulls').then((m) => m.startPullRequest(repo, pr)) }
    )
  }
  showContextMenu(at, items)
}

// ── Tags ──────────────────────────────────────────────────────────────────

export async function createTag(repo: string, sha: string): Promise<void> {
  const res = await form({
    title: `Create tag at ${sha.slice(0, 7)}`,
    fields: [
      {
        type: 'text',
        name: 'name',
        label: 'Tag name',
        placeholder: 'v1.0.0',
        required: true,
        autoFocus: true,
        monospace: true,
        validate: (v) => validateRefName(v) ?? (tabOf(repo)?.refs?.tags.some((t) => t.name === v.trim()) ? 'Tag already exists' : null)
      },
      { type: 'textarea', name: 'message', label: 'Message (optional — creates an annotated tag)', rows: 3 },
      { type: 'checkbox', name: 'push', label: 'Push tag to remote', defaultValue: false }
    ],
    confirmLabel: 'Create tag'
  })
  if (!res) return
  const name = String(res.name).trim()
  const message = String(res.message || '').trim() || undefined
  const note: Note = {}
  const ok = await run(repo, { note, success: `Created tag ${name}` }, () => api.createTag(repo, name, sha, { message }).then(() => true))
  if (!ok) return
  record(repo, {
    label: `Create tag ${name}`,
    undo: async () => {
      await api.deleteTag(repo, name)
      await refresh(repo)
    },
    redo: async () => {
      await api.createTag(repo, name, sha, { message })
      await refresh(repo)
    }
  }, note)
  if (res.push) await pushTag(repo, name)
}

export async function deleteTag(repo: string, tag: Ref): Promise<void> {
  const remotes = tabOf(repo)?.info?.remotes ?? []
  const res = await form({
    title: `Delete tag ${tag.name}?`,
    fields: remotes.length ? [{ type: 'checkbox', name: 'remote', label: `Also delete from ${remotes[0].name}`, defaultValue: false }] : [],
    confirmLabel: 'Delete',
    danger: true
  })
  if (!res) return
  const note: Note = {}
  const fromRemote = !!res.remote && !!remotes[0]
  if (!(await run(repo, { note, success: `Deleted tag ${tag.name}` }, () => api.deleteTag(repo, tag.name).then(() => true)))) return
  record(
    repo,
    {
      label: `Delete tag ${tag.name}`,
      undo: async () => {
        await api.createTag(repo, tag.name, tag.object ?? tag.sha)
        await refresh(repo)
      },
      redo: async () => {
        await api.deleteTag(repo, tag.name)
        await refresh(repo)
      }
    },
    note,
    `It was at ${tag.sha.slice(0, 7)}`
  )
  if (fromRemote) await run(repo, { busy: 'push', busyLabel: `Deleting tag ${tag.name}…`, success: `Deleted tag ${tag.name} from ${remotes[0].name}` }, () => api.deleteRemoteTag(repo, remotes[0].name, tag.name))
}

export async function pushTag(repo: string, name: string): Promise<void> {
  const remote = defaultRemote(tabOf(repo)?.refs ?? null, (tabOf(repo)?.info?.remotes ?? []).map((r) => r.name))
  if (!remote) {
    toast.error('This repository has no remotes')
    return
  }
  await run(repo, { busy: 'push', busyLabel: `Pushing tag ${name}…`, success: `Pushed tag ${name} to ${remote}` }, () =>
    api.pushTag(repo, remote, name)
  )
}

// ── Stash ─────────────────────────────────────────────────────────────────

export async function stash(repo: string, opts: { message?: string; askMessage?: boolean; paths?: string[]; staged?: boolean } = {}): Promise<boolean> {
  let message = opts.message
  if (opts.askMessage) {
    const m = await prompt({ title: 'Stash changes', label: 'Message (optional)', placeholder: 'WIP', confirmLabel: 'Stash' })
    if (m === null) return false
    message = m || undefined
  }
  const what = opts.staged ? { message, staged: true } : { message, includeUntracked: true, paths: opts.paths }
  const note: Note = {}
  let stashSha = await run(repo, { busy: 'stash', busyLabel: 'Stashing…', note, success: opts.staged ? 'Staged changes stashed' : 'Changes stashed' }, () =>
    api.stashSave(repo, what)
  )
  if (!stashSha) return false
  record(repo, {
    label: 'Stash',
    undo: async () => {
      const entry = (await api.getRefs(repo)).stashes.find((s) => s.sha === stashSha)
      if (!entry) throw new StaleHistoryError('Stash')
      await api.stashApply(repo, entry.index, { pop: true, restoreIndex: true, sha: entry.sha })
      await refresh(repo)
    },
    redo: async () => {
      stashSha = await api.stashSave(repo, what)
      await refresh(repo)
    }
  }, note)
  return true
}

type ChosenStash = Pick<Stash, 'index' | 'sha'>

export async function popStash(repo: string, stash: ChosenStash | undefined = tabOf(repo)?.refs?.stashes[0]): Promise<void> {
  if (!stash) {
    toast.info('No stashes to pop')
    return
  }
  const { index, sha } = stash
  const res = await run(repo, { busy: 'stash', busyLabel: 'Popping stash…' }, () => api.stashApply(repo, index, { pop: true, restoreIndex: true, sha }))
  handleOperationResult(repo, res, `Popped stash@{${index}}`)
}

export async function applyStash(repo: string, { index, sha }: ChosenStash): Promise<void> {
  const res = await run(repo, { busy: 'stash', busyLabel: 'Applying stash…' }, () => api.stashApply(repo, index, { restoreIndex: true, sha }))
  handleOperationResult(repo, res, `Applied stash@{${index}}`)
}

export async function dropStash(repo: string, { index, sha }: ChosenStash): Promise<void> {
  const ok = await confirm({
    title: `Delete stash@{${index}}?`,
    message: 'The stashed changes will be lost.',
    confirmLabel: 'Delete stash',
    danger: true
  })
  if (!ok) return
  await run(repo, { success: `Deleted stash@{${index}}` }, () => api.stashDrop(repo, index, sha))
}

// ── Remotes ───────────────────────────────────────────────────────────────

export async function fetchAll(repo: string, opts: { quiet?: boolean; prune?: boolean } = {}): Promise<void> {
  if (store().busy[`fetch:${repo}`]) return
  const opId = newOpId('fetch')
  const res = await run(
    repo,
    { busy: 'fetch', busyLabel: 'Fetching…', success: opts.quiet ? undefined : 'Fetched all remotes', refresh: ['refs', 'log', 'status'] },
    () => api.fetch(repo, { all: true, prune: opts.prune ?? true, opId }).then(() => true)
  )
  store().setProgress(opId, null)
  if (res) {
    store().markFetched(repo)
    knownRefused.delete(repo)
  }
  // Whatever came of it, the user knows now.
  else {
    knownRefused.add(repo)
    store().setFetchRefused(repo, null)
  }
}

/** Repositories whose fetch the user saw fail: nothing more is said of it until one works. */
const knownRefused = new Set<string>()

/** Background fetch that never toasts errors (used by the auto-fetch timer). It cannot ask for a password: the toolbar says when it was not let in. */
export async function silentFetch(repo: string): Promise<void> {
  if (store().busy[`fetch:${repo}`] || !(tabOf(repo)?.info?.remotes.length)) return
  store().setBusy(`fetch:${repo}`, 'Fetching…')
  try {
    await api.fetch(repo, { all: true, prune: true, background: true })
    store().markFetched(repo)
    knownRefused.delete(repo)
  } catch (err) {
    if (err instanceof AdarError && err.code === 'AUTH_FAILED' && !knownRefused.has(repo)) store().setFetchRefused(repo, err.message)
  } finally {
    store().setBusy(`fetch:${repo}`, null)
    void refresh(repo, ['refs', 'log'])
  }
}

export async function pull(repo: string, mode?: PullMode): Promise<void> {
  const tab = tabOf(repo)
  const cur = currentBranch(tab?.refs ?? null)
  if (!cur) {
    toast.error('Cannot pull: HEAD is detached')
    return
  }
  if (!cur.upstream) {
    toast.warning(`${cur.name} has no upstream branch`, {
      actions: [{ label: 'Set upstream…', onClick: () => void setUpstreamDialog(repo, cur) }]
    })
    return
  }
  const m = mode ?? store().settings.defaultPullMode
  const opId = newOpId('pull')
  const res = await run(repo, { busy: 'pull', busyLabel: 'Pulling…' }, () => api.pull(repo, { mode: m, opId }))
  store().setProgress(opId, null)
  if (!res) return
  if (res.ok) {
    const note: Note = { id: toast.success(/up to date/i.test(res.message) ? `${cur.name} is already up to date` : `Pulled ${cur.upstream} into ${cur.name}`) }
    recordMove(repo, `Pull ${cur.upstream}`, res, note)
    return
  }
  if (m === 'ff-only' && !res.conflicts.length && /not possible to fast-forward|diverg/i.test(res.message)) {
    const next = await choose<PullMode>({
      title: 'Branches have diverged',
      message: `${cur.name} and ${cur.upstream} have diverged and cannot be fast-forwarded.`,
      options: [
        { value: 'rebase', label: 'Pull (rebase)', description: 'Replay your local commits on top of the remote ones.' },
        { value: 'merge', label: 'Pull (merge)', description: 'Create a merge commit.' }
      ]
    })
    if (next) await pull(repo, next)
    return
  }
  handleOperationResult(repo, res, '')
}

export async function push(
  repo: string,
  opts: { branch?: string; remote?: string; remoteBranch?: string; force?: 'with-lease' | 'force' } = {}
): Promise<void> {
  const tab = tabOf(repo)
  const refs = tab?.refs ?? null
  const remoteNames = (tab?.info?.remotes ?? []).map((r) => r.name)
  if (!remoteNames.length) {
    toast.warning('This repository has no remotes', {
      actions: [{ label: 'Add remote…', onClick: () => store().openModal({ kind: 'remotes', repo }) }]
    })
    return
  }
  const branchName = opts.branch ?? currentBranch(refs)?.name
  if (!branchName) {
    toast.error('Cannot push: HEAD is detached')
    return
  }
  const branch = refs?.branches.find((b) => b.name === branchName)
  let remote = opts.remote
  let remoteBranch = opts.remoteBranch
  let setUpstream = false

  if (!remote && !branch?.upstream) {
    const res = await form({
      title: `Push ${branchName}`,
      message: `${branchName} has no upstream. Choose where to push it:`,
      fields: [
        { type: 'select', name: 'remote', label: 'Remote', options: remoteNames.map((n) => ({ value: n, label: n })), defaultValue: defaultRemote(refs, remoteNames) ?? remoteNames[0] },
        { type: 'text', name: 'remoteBranch', label: 'Remote branch', defaultValue: branchName, required: true, monospace: true, validate: (v) => validateRefName(v) }
      ],
      confirmLabel: 'Push'
    })
    if (!res) return
    remote = String(res.remote)
    remoteBranch = String(res.remoteBranch).trim()
    setUpstream = true
  }

  const service = usePulls.getState().repos[repo]?.data
  const trunk = !remote && branch ? mainItTracks(branch, refs, service ? [`${service.remote}/${service.defaultBranch}`] : []) : null
  if (trunk) {
    const to = await choose<'own' | 'main'>({
      title: `Push ${branchName} to ${trunk.remote}/${trunk.branch}?`,
      message: `${branchName} tracks ${trunk.remote}/${trunk.branch}, so its commits would go straight there.`,
      options: [
        { value: 'own', label: `Push to ${trunk.remote}/${branchName}`, description: 'A branch of its own, which it tracks from now on.' },
        { value: 'main', label: `Push to ${trunk.remote}/${trunk.branch}`, description: `These commits go into ${trunk.branch} for everyone.`, danger: true }
      ]
    })
    if (!to) return
    if (to === 'own') {
      remote = trunk.remote
      remoteBranch = branchName
      setUpstream = true
    }
  }

  const dest = remote ? `${remote}/${remoteBranch ?? branchName}` : branch?.upstream ?? `the remote ${branchName}`
  let force = opts.force
  // Behind its upstream, a plain push can only be rejected: offer the force push right away.
  const behind = !force && !remote && branch?.upstream && !branch.upstreamGone ? (branch.behind ?? 0) : 0
  if (force || behind) {
    const ok = await confirm({
      title: `Force push ${branchName}?`,
      message: behind
        ? `${dest} has ${pluralize(behind, 'commit')} that ${branchName} does not have. Force pushing replaces ${dest} with your local ${branchName} and removes ${behind === 1 ? 'that commit' : 'those commits'} from the remote for everyone.`
        : `${dest} will be overwritten with your local ${branchName}. Commits on the remote that you don't have locally will be removed for everyone.`,
      confirmLabel: 'Force push',
      danger: true
    })
    if (!ok) return
    force ??= 'with-lease'
  }

  const doPush = (mode = force) => {
    const opId = newOpId('push')
    return api
      .push(repo, { branch: branchName, remote, remoteBranch, setUpstream, force: mode ?? false, opId })
      .finally(() => store().setProgress(opId, null))
  }

  // The lease refuses when the remote has commits this branch never contained (someone else
  // pushed, possibly fetched in the background). Overwriting them needs an explicit decision.
  const leaseRefused = (e: unknown) =>
    /force push refused|stale info|remote ref updated since checkout/i.test(`${describeError(e)} ${(e as AdarError).stderr ?? ''}`)
  const offerOverwrite = async () => {
    const overwrite = await confirm({
      title: 'Someone else pushed to this branch',
      message: `The remote has commits that your local ${branchName} never contained. Overwriting removes them from the remote for everyone. Pull and review them first unless you are sure.`,
      confirmLabel: 'Overwrite remote commits',
      danger: true
    })
    if (!overwrite) return
    try {
      await doPush('force')
      toast.success(`Force pushed ${branchName}`)
    } catch (err3) {
      toast.error(err3)
    }
  }

  store().setBusy(`push:${repo}`, 'Pushing…')
  try {
    await doPush()
    withdrawUndo(repo)
    if (force) toast.success(`Force pushed ${branchName}`)
    else {
      const msg = `Pushed ${branchName}${remote ? ` to ${remote}` : branch?.upstream ? ` to ${branch.upstream}` : ''}`
      if (shouldOfferPullRequest(repo, branchName)) {
        const create = () => void import('./pulls').then((m) => m.startPullRequest(repo, { head: branchName }))
        toast.success(msg, { actions: [{ label: `Create ${pullNounFor(repo)}`, onClick: create }] })
      } else toast.success(msg)
    }
    void usePulls.getState().load(repo, { force: true })
  } catch (err) {
    const text = `${(err as AdarError).stderr ?? ''} ${describeError(err)}`
    if (force === 'with-lease' && leaseRefused(err)) await offerOverwrite()
    else if (/rejected|non-fast-forward|fetch first|stale info/i.test(text) && !force) {
      // The refs did not see it coming: someone pushed since the last fetch.
      const ok = await confirm({
        title: 'Push rejected',
        message: `${dest} has commits that ${branchName} does not have. Force pushing replaces ${dest} with your local ${branchName} and removes them from the remote for everyone.`,
        confirmLabel: 'Force push',
        danger: true
      })
      if (ok) {
        try {
          await doPush('with-lease')
          toast.success(`Force pushed ${branchName}`)
        } catch (err2) {
          if (leaseRefused(err2)) await offerOverwrite()
          else toast.error(err2)
        }
      }
    } else toast.error(err)
  } finally {
    store().setBusy(`push:${repo}`, null)
    void refresh(repo, ['refs', 'log', 'info'])
  }
}

export async function fetchRemote(repo: string, remote: string): Promise<boolean> {
  if (store().busy[`fetch:${repo}`]) return false
  const opId = newOpId('fetch')
  const ok = await run(
    repo,
    { busy: 'fetch', busyLabel: `Fetching ${remote}…`, success: `Fetched ${remote}`, refresh: ['refs', 'log', 'status'] },
    () => api.fetch(repo, { remote, prune: true, opId }).then(() => true)
  )
  store().setProgress(opId, null)
  if (ok) store().markFetched(repo)
  return !!ok
}

export async function addRemote(repo: string, name: string, url: string): Promise<boolean> {
  return !!(await run(repo, { success: `Added remote ${name}`, refresh: ['info', 'refs'] }, () => api.addRemote(repo, name, url).then(() => true)))
}

export async function renameRemote(repo: string, oldName: string, newName: string): Promise<boolean> {
  return !!(await run(repo, { success: `Renamed ${oldName} to ${newName}`, refresh: ['info', 'refs', 'log'] }, () =>
    api.renameRemote(repo, oldName, newName).then(() => {
      const from = `refs/remotes/${oldName}/`
      moveGraphFilters(repo, (r) => (r.startsWith(from) ? `refs/remotes/${newName}/${r.slice(from.length)}` : r))
      return true
    })
  ))
}

export async function removeRemote(repo: string, name: string): Promise<boolean> {
  const ok = await confirm({
    title: `Remove remote ${name}?`,
    message: 'Its remote-tracking branches are removed locally. Nothing is deleted on the server.',
    confirmLabel: 'Remove remote',
    danger: true
  })
  if (!ok) return false
  return !!(await run(repo, { success: `Removed remote ${name}`, refresh: ['info', 'refs', 'log'] }, () => api.removeRemote(repo, name).then(() => true)))
}

export async function setRemoteUrl(repo: string, name: string, url: string): Promise<boolean> {
  return !!(await run(repo, { success: `Updated URL of ${name}`, refresh: ['info'] }, () => api.setRemoteUrl(repo, name, url).then(() => true)))
}

export async function updateSubmodules(repo: string): Promise<boolean> {
  return !!(await run(
    repo,
    { busy: 'submodules', busyLabel: 'Updating submodules…', loadingToast: 'Updating submodules…', success: 'Submodules updated' },
    () => api.updateSubmodules(repo, { init: true, recursive: true }).then(() => true)
  ))
}

// ── Working tree ──────────────────────────────────────────────────────────

// Staging actions resolve to true on success, after the status refresh completed.
export async function stageFiles(repo: string, paths: string[]): Promise<boolean> {
  return !!(await run(repo, { refresh: ['status'] }, () => api.stageFiles(repo, paths).then(() => true)))
}
export async function unstageFiles(repo: string, paths: string[]): Promise<boolean> {
  return !!(await run(repo, { refresh: ['status'] }, () => api.unstageFiles(repo, paths).then(() => true)))
}
export async function stageAll(repo: string): Promise<boolean> {
  return !!(await run(repo, { refresh: ['status'] }, () => api.stageAll(repo).then(() => true)))
}
export async function unstageAll(repo: string): Promise<boolean> {
  return !!(await run(repo, { refresh: ['status'] }, () => api.unstageAll(repo).then(() => true)))
}
export async function markResolved(repo: string, paths: string[]): Promise<boolean> {
  if (!paths.length) return false
  return !!(await run(
    repo,
    { refresh: ['status', 'info'], success: paths.length === 1 ? `Marked ${paths[0]} as resolved` : `Marked ${paths.length} files as resolved` },
    () => api.markResolved(repo, paths).then(() => true)
  ))
}

export async function discardFiles(repo: string, paths: string[]): Promise<boolean> {
  if (!paths.length) return false
  const wanted = new Set(paths)
  const deletes = (tabOf(repo)?.status?.unstaged ?? []).some((f) => wanted.has(f.path) && (f.status === 'untracked' || f.status === 'added'))
  const ok = await confirm({
    title: paths.length === 1 ? `Discard changes to ${paths[0]}?` : `Discard changes to ${paths.length} files?`,
    message: deletes ? 'This cannot be undone. New (untracked) files will be deleted.' : 'This cannot be undone.',
    confirmLabel: 'Discard',
    danger: true
  })
  if (!ok) return false
  return !!(await run(repo, { refresh: ['status'], success: 'Changes discarded' }, () => api.discardFiles(repo, paths).then(() => true)))
}

export async function discardAll(repo: string): Promise<void> {
  const ok = await confirm({
    title: 'Discard all unstaged changes?',
    message: 'All unstaged modifications are reverted and untracked files are deleted. This cannot be undone.',
    confirmLabel: 'Discard all',
    danger: true
  })
  if (!ok) return
  await run(repo, { refresh: ['status'], success: 'All changes discarded' }, () => api.discardAll(repo))
}

export async function ignorePath(repo: string, pattern: string): Promise<void> {
  await run(repo, { refresh: ['status'], success: `Added ${pattern} to .gitignore` }, () => api.addToGitignore(repo, pattern))
}

/** Create a commit (or amend). Returns the new sha, or null on failure. */
export async function commit(repo: string, message: string, opts: { amend?: boolean; noVerify?: boolean; paths?: string[]; expect?: HeadSnapshot; reviewed?: ReviewedPath[] } = {}): Promise<string | null> {
  const msg = message.trim()
  if (!msg) {
    toast.error('Commit message is required')
    return null
  }
  const seen = opts.expect ?? headSeen(repo)
  const before = seen?.sha
  const note: Note = {}
  const sha = await run(
    repo,
    { busy: 'commit', busyLabel: 'Committing…', note, success: (s: string) => `${opts.amend ? 'Amended' : 'Committed'} ${s.slice(0, 7)}` },
    () => stoppable(repo, () => api.commit(repo, {
      message: msg, amend: opts.amend, noVerify: opts.noVerify, paths: opts.paths,
      ...((opts.amend || opts.paths) && { expect: seen }), ...(opts.reviewed && { reviewed: opts.reviewed })
    }))
  )
  if (!sha) return null
  if (before) {
    record(repo, {
      label: `${opts.amend ? 'Amend' : 'Commit'} "${msg.split('\n')[0].slice(0, 40)}${msg.split('\n')[0].length > 40 ? '…' : ''}"`,
      head: { sha, branch: seen!.branch },
      undo: async (at) => {
        // Soft reset keeps the committed changes staged.
        await api.reset(repo, opts.amend ? before : `${sha}~1`, 'soft', at)
        const draft = tabOf(repo)?.draft
        if (!opts.paths && !draft?.summary && !draft?.description) useApp.getState().updateDraft(repo, { summary: msg.split('\n')[0], description: msg.split('\n').slice(2).join('\n') })
        await refresh(repo)
      },
      redo: async (at) => {
        // Those files may have been written again since.
        if (opts.paths) await api.reset(repo, sha, 'soft', at)
        else await stoppable(repo, () => api.commit(repo, { message: msg, amend: opts.amend, noVerify: opts.noVerify, expect: at }))
        await refresh(repo)
      }
    }, note)
  }
  return sha
}

/**
 * Edit the message of a commit on the checked-out branch (GitKraken's "Edit commit message").
 * Asks first when the commit is already on a remote (the branch will need a force push, or other
 * branches keep the original). Resolves to the commit's new sha, or null when nothing happened.
 */
export async function rewordCommit(repo: string, sha: string, message: string): Promise<string | null> {
  const msg = message.replace(/\s+$/, '')
  if (!msg.trim()) {
    toast.error('The commit message cannot be empty')
    return null
  }
  let info: RewordInfo
  try {
    info = await api.getRewordInfo(repo, sha)
  } catch (err) {
    toast.error(err)
    return null
  }
  if (!info.editable) {
    toast.warning(info.reason ?? 'This commit cannot be edited')
    return null
  }
  if (cleanMessage(info.message) === cleanMessage(msg)) return sha
  if (info.upstream || info.remoteBranches.length) {
    const branch = info.branch ?? 'this branch'
    const recreated = info.rewritten > 1 ? ` (and the ${pluralize(info.rewritten - 1, 'commit')} after it)` : ''
    const ok = await confirm({
      title: 'Change the message of a pushed commit?',
      message: (
        <>
          {info.upstream && (
            <p>
              This commit{recreated} is already on {info.upstream}. Changing its message rewrites history: you will need to force push {branch}{' '}
              (with lease), and anyone who already pulled it will have to reset their copy.
            </p>
          )}
          {info.remoteBranches.length > 0 && (
            <p>
              {summarizeList(info.remoteBranches)} {info.remoteBranches.length === 1 ? 'also has' : 'also have'} it and will keep the original
              commit, so {branch} will diverge from {info.remoteBranches.length === 1 ? 'it' : 'them'}.
            </p>
          )}
        </>
      ),
      confirmLabel: 'Change message',
      danger: true
    })
    if (!ok) return null
  }
  const res = await run(repo, { busy: 'reword', busyLabel: 'Updating commit message…' }, () => api.rewordCommit(repo, sha, msg))
  if (!res) return null
  if (!res.ok || !res.newSha) {
    handleOperationResult(repo, res, '')
    return null
  }
  const newSha = res.newSha
  const previousHead = res.previousHead
  if (newSha === sha) {
    // Nothing to rewrite (e.g. the commit-msg hook gave the same message back).
    toast.info(res.message || 'The message did not change')
    return sha
  }
  store().select(repo, { kind: 'commit', sha: newSha })
  void store().ensureCommitLoaded(repo, newSha)

  const branchName = info.branch
  let pushToast: number | null = null
  const note: Note = {}
  if (info.upstream && branchName) {
    pushToast = toast.success(`Message updated. ${branchName} now differs from ${info.upstream}.`, {
      duration: 0,
      // The branch that was rewritten, even if another one is checked out by the time this is clicked.
      actions: [{ label: `Force push ${branchName}`, onClick: () => void push(repo, { branch: branchName, force: 'with-lease' }) }]
    })
  } else note.id = toast.success('Commit message updated')

  if (previousHead) {
    record(repo, {
      label: `Edit message of ${sha.slice(0, 7)}`,
      head: res.head,
      // Only messages changed (same trees): a soft reset to the old HEAD restores the old history
      // without touching the index or the working tree.
      undo: async (at) => {
        await api.reset(repo, previousHead, 'soft', at)
        if (pushToast !== null) toast.dismiss(pushToast)
        store().select(repo, { kind: 'commit', sha })
        await refresh(repo)
      },
      redo: async () => {
        const again = await api.rewordCommit(repo, sha, msg)
        if (again.newSha) {
          store().select(repo, { kind: 'commit', sha: again.newSha })
          void store().ensureCommitLoaded(repo, again.newSha)
        }
        await refresh(repo)
      }
    }, note)
  }
  return newSha
}

// ── In-progress operations ────────────────────────────────────────────────

export async function continueOperation(repo: string, message?: string): Promise<void> {
  const state = tabOf(repo)?.info?.state ?? 'none'
  if (state === 'none') {
    toast.info('There is no merge, rebase or cherry-pick in progress')
    return
  }
  const label = OPERATION_LABEL[state] ?? 'Operation'
  const go = () => api.continueOperation(repo, { message })
  const res = await run(repo, { busy: 'continue', busyLabel: 'Continuing…' }, () => (state === 'merge' ? stoppable(repo, go) : go()))
  if (handleOperationResult(repo, res, `${label} completed`)) showGraph(repo)
}

export async function abortOperation(repo: string): Promise<void> {
  const state = tabOf(repo)?.info?.state ?? 'none'
  const label = OPERATION_LABEL[state] ?? 'operation'
  const ok = await confirm({
    title: `Abort ${label.toLowerCase()}?`,
    message: 'The repository returns to the state before the operation started.',
    confirmLabel: `Abort ${label.toLowerCase()}`,
    danger: true
  })
  if (!ok) return
  const done = await run(repo, { busy: 'abort', busyLabel: `Aborting ${label.toLowerCase()}…`, success: `${label} aborted` }, () =>
    api.abortOperation(repo).then(() => true)
  )
  if (done) showGraph(repo)
}

export async function skipOperation(repo: string): Promise<void> {
  const tab = tabOf(repo)
  const state = tab?.info?.state ?? 'none'
  const st = tab?.status
  if ((state === 'rebase' || state === 'rebase-interactive') && st) {
    // git rebase --skip hard-resets the working tree: confirm before throwing away work done during the pause.
    const conflicts = st.conflicted.length > 0
    const dirty = conflicts || st.staged.length > 0 || st.unstaged.some((f) => f.status !== 'untracked')
    if (dirty) {
      const ok = await confirm({
        title: conflicts ? 'Skip this commit?' : 'Discard your changes and continue?',
        message: conflicts
          ? 'Skipping drops this commit and discards your conflict resolutions and all other uncommitted changes to tracked files. This cannot be undone.'
          : 'The commit stays, but all staged and unstaged changes to tracked files are discarded. This cannot be undone.',
        confirmLabel: 'Skip and discard',
        danger: true
      })
      if (!ok) return
    }
  }
  const res = await run(repo, { busy: 'skip', busyLabel: 'Skipping…' }, () => api.skipOperation(repo))
  handleOperationResult(repo, res, 'Skipped commit')
}

// ── Undo / redo ───────────────────────────────────────────────────────────

/** `only`: the action a toast offered to undo; nothing happens once another one is on top. */
export async function undo(repo: string, only?: HistoryEntry): Promise<void> {
  const tab = tabOf(repo)
  const entry = tab?.undoStack[tab.undoStack.length - 1]
  if (!entry) {
    toast.info('Nothing to undo')
    return
  }
  if (only && entry !== only) {
    toast.info(`Undo “${entry.label}” first`)
    return
  }
  withdrawUndo(repo)
  try {
    if (await store().undo(repo)) toast.success(`Undid: ${entry.label}`)
  } catch (err) {
    handleHistoryError(repo, err)
  } finally {
    void refresh(repo)
  }
}

export async function redo(repo: string): Promise<void> {
  const tab = tabOf(repo)
  const entry = tab?.redoStack[tab.redoStack.length - 1]
  if (!entry) {
    toast.info('Nothing to redo')
    return
  }
  withdrawUndo(repo)
  try {
    if (await store().redo(repo)) toast.success(`Redid: ${entry.label}`)
  } catch (err) {
    handleHistoryError(repo, err)
  } finally {
    void refresh(repo)
  }
}

function handleHistoryError(repo: string, err: unknown): void {
  // A commit made again that the user stopped, which has been said.
  if (err instanceof AdarError && err.code === 'CANCELLED') return
  if (err instanceof StaleHistoryError) {
    // Running an old inverse on a changed repository could destroy newer work: drop the history instead.
    store().clearHistory(repo)
    toast.warning(`${err.message}, so it can no longer be undone safely. Undo history cleared.`)
    return
  }
  if (err instanceof AdarError && err.code === 'CANCELLED') return
  toast.error(err)
}

/** Before an undo/redo that hard-resets: refuse to silently discard uncommitted work. */
async function guardHardReset(repo: string, what: string): Promise<void> {
  const st = await api.getStatus(repo)
  const dirty = st.staged.length > 0 || st.conflicted.length > 0 || st.unstaged.some((f) => f.status !== 'untracked')
  if (!dirty) return
  const ok = await confirm({
    title: `${what} discards uncommitted changes`,
    message: 'You have uncommitted changes. They will be permanently discarded. Commit or stash them first to keep them.',
    confirmLabel: `${what} anyway`,
    danger: true
  })
  if (!ok) throw new AdarError({ code: 'CANCELLED', message: 'Cancelled' })
}

// ── System ────────────────────────────────────────────────────────────────

export async function openInTerminal(path: string): Promise<void> {
  try {
    await api.openInTerminal(path)
  } catch (err) {
    toast.error(err)
  }
}

export async function showInFolder(path: string): Promise<void> {
  try {
    await api.showInFolder(path)
  } catch (err) {
    toast.error(err)
  }
}

export async function openInEditor(path: string): Promise<void> {
  try {
    await api.openInEditor(path)
  } catch (err) {
    toast.error(err)
  }
}

/** Join repo root and a repo-relative path. */
export function absPath(repo: string, rel: string): string {
  return `${repo.replace(/\/$/, '')}/${rel}`
}
