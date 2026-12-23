// "Clean up branches": fetches the remote with prune, then lists the local branches whose work is in the
// base branch (ticked), those whose branch on the remote was deleted (ticked only when nothing would be
// lost) and, folded away, the remote branches already in the base branch. Branches kept for good (Never
// clean up, protected by the service) leave the list; Edit… opens their list on top. Deleting is
// cleanUpBranches.

import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Pin, Sparkle, TriangleAlert } from 'lucide-react'
import { cleanUpBranches, loadCleanupPlan, setKept, useKeepRules, useSafeToDelete, type CleanupData } from '@renderer/actions/cleanup'
import { Button } from '@renderer/components/common/Button'
import { Modal } from '@renderer/components/common/Modal'
import { cleanupPlan, defaultSelection, type CleanupItem } from '@renderer/lib/cleanup'
import { pluralize, relativeTime } from '@renderer/lib/format'
import { useApp } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import { closeIfTopmost } from './controls'
import { KeptBranchesDialog } from './KeptBranchesDialog'

export function BranchCleanupDialog({ repo }: { repo: string }) {
  const [loaded, setLoaded] = useState<CleanupData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const rules = useKeepRules(repo)
  const close = () => closeIfTopmost('md-cleanup')

  const load = (fetch: boolean) => {
    setLoaded(null)
    setError(null)
    loadCleanupPlan(repo, { fetch })
      .then((l) => {
        setLoaded(l)
        setChosen(defaultSelection(l.plan))
      })
      .catch((err) => setError(describeError(err)))
  }
  useEffect(() => {
    load(true)
    // Load once when the dialog opens; "Fetch again" reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo])

  // Redone whenever the kept branches change (Never clean up here, a branch's menu, Edit…).
  const plan = useMemo(() => (loaded ? cleanupPlan(loaded.info, loaded.pulls, rules) : null), [loaded, rules])
  useEffect(() => {
    if (plan) useSafeToDelete.getState().setSafe(repo, plan.inBase.map((i) => i.name))
  }, [repo, plan])
  const all = useMemo(() => (plan ? [...plan.inBase, ...plan.gone, ...plan.remote] : []), [plan])
  const picked = all.filter((i) => chosen.has(i.key))
  const localCount = picked.filter((i) => i.scope === 'local').length
  const remoteCount = picked.length - localCount
  const losing = picked.filter((i) => i.loses > 0)
  const nothing = !!plan && all.length === 0

  const keep = (item: CleanupItem) => void setKept(repo, item.name, true)

  const toggle = (keys: string[], on: boolean) =>
    setChosen((s) => {
      const next = new Set(s)
      for (const k of keys) {
        if (on) next.add(k)
        else next.delete(k)
      }
      return next
    })

  const submit = async () => {
    if (!plan || !picked.length) return
    setBusy(true)
    useApp.getState().closeModal()
    try {
      await cleanUpBranches(repo, plan, picked)
    } finally {
      setBusy(false)
    }
  }

  const footer = nothing ? undefined : (
    <>
      <span className="md-footer-start md-cleanup-undo">
        {remoteCount ? `${localCount} here · ${remoteCount} on ${plan?.remoteName}` : localCount ? 'You can undo this.' : ''}
      </span>
      <Button variant="ghost" onClick={close}>
        Cancel
      </Button>
      <Button variant="danger" loading={busy} disabled={!picked.length} onClick={() => void submit()}>
        {picked.length > 1 ? `Delete ${picked.length}` : 'Delete'}
      </Button>
    </>
  )

  return (
    <Modal
      title="Clean up branches"
      className="md-modal md-cleanup"
      width={nothing ? 460 : 560}
      onClose={close}
      footer={footer}
    >
      <div className="md-cleanup-body">
        {error ? (
          <div className="md-cleanup-warn" role="alert">
            <TriangleAlert size={15} />
            <span>{error}</span>
          </div>
        ) : !loaded ? (
          <>
            <span className="md-cleanup-checked">
              <span className="ui-spinner ui-spinner-sm" /> Fetching to see which branches are gone…
            </span>
            <div className="md-cleanup-group md-cleanup-skeleton" aria-hidden="true">
              <i style={{ width: '46%' }} />
              <i style={{ width: '72%' }} />
              <i style={{ width: '58%' }} />
            </div>
          </>
        ) : (
          <>
            {loaded.fetchError && (
              <div className="md-cleanup-warn" role="alert">
                <TriangleAlert size={15} />
                <span>
                  Could not fetch: {loaded.fetchError}{' '}
                  <button type="button" className="ui-link" onClick={() => load(true)}>
                    Try again
                  </button>
                </span>
              </div>
            )}
            {nothing ? (
              <div className="md-cleanup-empty">
                <Sparkle size={26} />
                <strong>Nothing to clean up</strong>
                <span>Every local branch has work that is not in {plan?.base} yet{plan?.remoteName ? `, and is still on ${plan.remoteName}` : ''}.</span>
              </div>
            ) : (
              <>
                <Group
                  title="Already in"
                  name={plan!.base}
                  items={plan!.inBase}
                  chosen={chosen}
                  onToggle={toggle}
                  onKeep={keep}
                  base={plan!.base}
                />
                <Group
                  title="Gone from"
                  name={plan!.remoteName ?? 'the remote'}
                  items={plan!.gone}
                  chosen={chosen}
                  onToggle={toggle}
                  onKeep={keep}
                  base={plan!.base}
                />
                {plan!.remote.length > 0 && (
                  <Group
                    title="On"
                    name={plan!.remoteName ?? ''}
                    items={plan!.remote}
                    chosen={chosen}
                    onToggle={toggle}
                    onKeep={keep}
                    base={plan!.base}
                    folded={!remoteOpen}
                    onFold={() => setRemoteOpen((o) => !o)}
                  />
                )}
                {losing.length > 0 && (
                  <div className="md-cleanup-warn" role="alert">
                    <TriangleAlert size={15} />
                    <span>
                      {losing.length === 1 ? (
                        <>
                          <strong>{losing[0].label}</strong> has {pluralize(losing[0].loses, 'commit')} that {losing[0].loses === 1 ? 'is' : 'are'} in no other branch.
                        </>
                      ) : (
                        <>
                          {losing.length} branches have {pluralize(losing.reduce((n, i) => n + i.loses, 0), 'commit')} that are in no other branch.
                        </>
                      )}{' '}
                      After deleting, only Undo brings {losing.length === 1 && losing[0].loses === 1 ? 'it' : 'them'} back.
                    </span>
                  </div>
                )}
                {remoteCount > 0 && (
                  <div className="md-cleanup-warn" role="alert">
                    <TriangleAlert size={15} />
                    <span>
                      Branches on {plan!.remoteName} are deleted for everyone who works on it, and Undo does not bring them back. Their commits stay in {plan!.base}.
                    </span>
                  </div>
                )}
              </>
            )}
            <button type="button" className="ui-link md-cleanup-kept" onClick={() => setEditing(true)}>
              Branches never cleaned up…
            </button>
          </>
        )}
      </div>
      {editing && <KeptBranchesDialog repo={repo} onClose={() => setEditing(false)} />}
    </Modal>
  )
}

function Group(props: {
  title: string
  name: string
  items: CleanupItem[]
  chosen: Set<string>
  base: string
  onToggle(keys: string[], on: boolean): void
  onKeep(item: CleanupItem): void
  folded?: boolean
  onFold?(): void
}) {
  const { items, chosen, onToggle } = props
  if (!items.length) return null
  const on = items.filter((i) => chosen.has(i.key)).length
  // Ticking the group ticks what Adar would pick; unticking it clears all.
  const groupKeys = items.filter((i) => i.ticked).map((i) => i.key)
  const all = on > 0 && on === items.length
  return (
    <div className="md-cleanup-group">
      <div className="md-cleanup-gh">
        {props.onFold ? (
          <button type="button" className="md-cleanup-fold" aria-expanded={!props.folded} onClick={props.onFold}>
            {props.folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            {props.title} <b>{props.name}</b>
          </button>
        ) : (
          <span>
            {props.title} <b>{props.name}</b>
          </span>
        )}
        {items.length > 1 && !props.folded && (
          <button type="button" className="ui-link" onClick={() => onToggle(all || !groupKeys.length ? items.map((i) => i.key) : groupKeys, !on)}>
            {on ? 'None' : 'All'}
          </button>
        )}
      </div>
      {!props.folded &&
        items.map((i) => (
          <label key={i.key} className="md-cleanup-row">
            <input type="checkbox" checked={chosen.has(i.key)} onChange={(e) => onToggle([i.key], e.target.checked)} />
            <span className="md-cleanup-name" data-tip={i.subject}>
              {i.label}
            </span>
            <Reason item={i} />
            <button
              type="button"
              className="md-cleanup-keep"
              data-tip={`Clean up branches never offers ${i.name} again, here or on the remote`}
              onClick={(e) => {
                e.preventDefault()
                props.onKeep(i)
              }}
            >
              <Pin size={12} /> Never clean up
            </button>
            <span className="md-cleanup-when">{i.date ? relativeTime(i.date) : ''}</span>
            {(i.environment || i.isHead || i.loses > 0) && (
              <span className="md-cleanup-sub">
                {i.environment && <span className="md-cleanup-env">Looks like an environment</span>}
                {i.isHead && <span>Adar switches to {props.base} first</span>}
                {i.loses > 0 && <span className="md-cleanup-bad">{pluralize(i.loses, 'commit')} in no other branch</span>}
              </span>
            )}
          </label>
        ))}
    </div>
  )
}

function Reason({ item }: { item: CleanupItem }) {
  if (item.isHead) return <span className="md-cleanup-tag ui-tag">checked out</span>
  switch (item.reason.kind) {
    case 'pull':
      return (
        <span className="md-cleanup-tag ui-tag">
          {item.reason.ref} merged
        </span>
      )
    case 'gone':
      return null
    default:
      return null
  }
}
