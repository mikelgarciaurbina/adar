// Installing a downloaded update quits Adar. Nothing restarts it behind the user's
// back: "Update" only downloads, and "Restart to update" first checks for work a
// restart would interrupt (running git operations) or lose (commit drafts and
// merge-tool edits that only live in memory) and asks before going ahead. When Adar
// cannot replace itself (the administrator password was cancelled, a read-only copy),
// it explains how to install the download by hand.

import { api, isElectron, updates } from '@renderer/api/client'
import { confirm } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import { unsavedConflictEdits } from '@renderer/components/conflicts/editorCache'
import { draftsNotKept, unsavedFileLines } from '@renderer/actions/editor'
import { whereOf } from '@renderer/components/terminal/model'
import { basename, pluralize } from '@renderer/lib/format'
import { useApp, type AppState } from '@renderer/store/appStore'
import { reminderLines, RESUME_HINT } from '@shared/reminders'
import type { TerminalInfo } from '@shared/terminal'
import type { ManualInstall } from '@shared/update'
import { useUpdates } from './updateStore'

/** What a restart would interrupt or discard, one human-readable line each (empty = nothing). */
export function workLostOnRestart(state: Pick<AppState, 'busy' | 'tabs'>, conflictEdits: ReadonlyArray<{ repo: string; path: string }>): string[] {
  const lines: string[] = []
  for (const label of Object.values(state.busy)) lines.push(`${label.replace(/[.…]+$/, '')} (still running)`)
  const nameOf = (repo: string) => state.tabs.find((t) => t.path === repo)?.name ?? basename(repo)
  for (const tab of state.tabs) {
    if (tab.draft.summary.trim() || tab.draft.description.trim()) lines.push(`Unsaved commit message in ${tab.name}`)
  }
  const editsByRepo = new Map<string, number>()
  for (const e of conflictEdits) editsByRepo.set(e.repo, (editsByRepo.get(e.repo) ?? 0) + 1)
  for (const [repo, n] of editsByRepo) lines.push(`Unsaved merge-tool changes to ${pluralize(n, 'conflicted file')} in ${nameOf(repo)}`)
  return lines
}

/** Said when an agent is stopped halfway through its turn. */
const BACK_HINT = 'Claude Code and Codex go back to their conversations when Adar opens again; what they are doing now stops.'

/** The same for what they set for later: nothing fires while Adar is closed. */
const REMINDERS_BACK_HINT = 'What an agent set for later comes back with its conversation, unless its time passes while Adar is closed.'

/** The terminals whose program quitting would stop for good, or halfway: an agent that waits for you, in a conversation Adar goes back to, loses nothing. */
export function stoppedByQuitting(terminals: readonly TerminalInfo[], reopen: boolean): TerminalInfo[] {
  return terminals.filter((t) => t.busy && !(reopen && t.resumes && t.state !== 'working' && t.state !== 'needs-you'))
}

/**
 * Terminals end with Adar: a line for those with a program still running, and one for what an agent set for later
 * in each; `hints` say what comes back (none in the browser, which has no terminals).
 */
async function terminalsLost(): Promise<{ lines: string[]; hints: string[] }> {
  if (!isElectron) return { lines: [], hints: [] }
  const all = await api.terminalList().catch(() => [])
  const reopen = useApp.getState().settings.terminalReopen
  const busy = stoppedByQuitting(all, reopen)
  const names = [...new Set(busy.map((t) => t.name || t.process || 'a program'))].join(', ')
  const app = useApp.getState()
  const set = reminderLines(all, (owner) => whereOf(owner, app.tabs, app.settings.tabGroups), Date.now())
  const lines = busy.length ? [`${busy.length === 1 ? 'A terminal' : `${pluralize(busy.length, 'terminal')}`} running ${names}`] : []
  const hints = reopen && busy.some((t) => t.resumes) ? [BACK_HINT] : []
  if (set.length) hints.push(reopen && all.every((t) => t.resumes || !t.reminders.length) ? REMINDERS_BACK_HINT : RESUME_HINT)
  return { lines: [...lines, ...set], hints }
}

/** True when it is fine to restart now: nothing would be lost, or the user agreed. */
export async function confirmRestartForUpdate(): Promise<boolean> {
  const terminals = await terminalsLost()
  // Drafts are written now, whatever was still waiting: only one that could not be is something to lose.
  const lost = [...workLostOnRestart(useApp.getState(), unsavedConflictEdits()), ...unsavedFileLines(), ...(await draftsNotKept()), ...terminals.lines]
  if (!lost.length) return true
  return confirm({
    title: 'Restart Adar to update?',
    message: (
      <>
        <p>Adar quits to install the update. This would interrupt or discard:</p>
        <ul className="up-restart-list">
          {lost.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {terminals.hints.map((h) => (
          <p key={h}>{h}</p>
        ))}
        <p>Finish or save your work first, or restart anyway.</p>
      </>
    ),
    confirmLabel: 'Restart anyway',
    cancelLabel: 'Not now',
    danger: true
  })
}

/** "Restart to update" / "Open installer". Only the in-place install restarts Adar, so only it asks. */
export async function installUpdate(): Promise<void> {
  const restarts = useUpdates.getState().status?.canInstall !== false
  if (restarts && !(await confirmRestartForUpdate())) return
  // Unpacking and checking the update takes a few seconds before Adar quits (or macOS asks for a password).
  const busy = restarts ? toast.loading('Preparing the update…') : null
  try {
    const manual = await updates.updateInstall()
    if (busy !== null) toast.dismiss(busy)
    if (manual) await offerManualInstall(manual)
  } catch (err) {
    if (busy !== null) toast.dismiss(busy)
    toast.error(err)
  }
}

/** What to tell the user when Adar could not replace itself with version `version`. */
export function manualInstallText(manual: ManualInstall, version: string): { title: string; reason: string; steps: string } {
  const steps = `To install ${version ? `Adar ${version}` : 'the update'} yourself, show the download in Finder, quit Adar, then open the .zip and drag Adar to Applications.`
  if (manual.reason === 'read-only') {
    return {
      title: 'Move Adar to Applications',
      reason: 'Adar is running from a disk image or from a download macOS keeps apart until it is moved, so it cannot replace itself.',
      steps: 'Show the download in Finder, quit Adar, open the .zip and drag Adar to Applications. Open it from there: later updates install by themselves.'
    }
  }
  if (manual.reason === 'cancelled') {
    return {
      title: 'Update not installed',
      reason: `Adar needs an administrator's name and password to replace itself in ${manual.folder}.`,
      steps: `${steps} Tip: in the Applications folder of your home folder (~/Applications), Adar updates without a password.`
    }
  }
  // The title says it failed; the error says why ("Could not get administrator rights to replace Adar: …").
  const error = (manual.error || 'Adar could not replace itself').replace(/[.\s]+$/, '')
  return { title: 'Update not installed', reason: `${error}.`, steps }
}

async function offerManualInstall(manual: ManualInstall): Promise<void> {
  const text = manualInstallText(manual, useUpdates.getState().status?.info?.latestVersion ?? '')
  const show = await confirm({
    title: text.title,
    message: (
      <>
        <p>{text.reason}</p>
        <p>{text.steps}</p>
      </>
    ),
    confirmLabel: 'Show in Finder',
    cancelLabel: 'Not now'
  })
  if (show) await updates.updateShowDownload()
}

/** "Update": download only. The card, release notes and Settings then offer "Restart to update". */
export async function startUpdate(): Promise<void> {
  useUpdates.setState({ dismissed: null })
  try {
    await updates.updateDownload()
  } catch (err) {
    toast.error(err)
  }
}

/** Cmd+Q / quitting: ask before interrupting running git operations or losing unsaved work. */
export async function confirmQuit(): Promise<boolean> {
  const terminals = await terminalsLost()
  // Drafts are written now, whatever was still waiting: only one that could not be is something to lose.
  const lost = [...workLostOnRestart(useApp.getState(), unsavedConflictEdits()), ...unsavedFileLines(), ...(await draftsNotKept()), ...terminals.lines]
  return confirmLoss('Quit Adar?', 'Quitting now would interrupt or discard:', 'Quit anyway', lost, terminals.hints)
}

export async function confirmCloseWindow(): Promise<boolean> {
  const { tabs } = useApp.getState()
  const lost = [...workLostOnRestart({ busy: {}, tabs }, unsavedConflictEdits()), ...unsavedFileLines(), ...(await draftsNotKept())]
  return confirmLoss('Close the window?', 'Adar and its terminals go on, but this would be lost:', 'Close anyway', lost, [])
}

let nothingDrawn = false
/** With the whole page failed there is nothing to draw Adar's own dialog. */
export const pageFailed = (failed: boolean): void => void (nothingDrawn = failed)

async function confirmLoss(title: string, says: string, confirmLabel: string, lost: string[], hints: string[]): Promise<boolean> {
  if (!lost.length) return true
  if (nothingDrawn) return window.confirm([title, says, ...lost.map((l) => `• ${l}`), ...hints].join('\n'))
  return confirm({
    title,
    message: (
      <>
        <p>{says}</p>
        <ul className="up-restart-list">
          {lost.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {hints.map((h) => (
          <p key={h}>{h}</p>
        ))}
      </>
    ),
    confirmLabel,
    cancelLabel: 'Cancel',
    danger: true
  })
}
