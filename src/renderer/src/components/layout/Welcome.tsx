// Start screen shown when no repository tab is open.

import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, Download, Folder, FolderOpen, Plus, Search, TriangleAlert, UserRound, X } from 'lucide-react'
import { api, isElectron } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { forgetGroup, openGroup, renameGroup } from '@renderer/actions/groups'
import { Button } from '@renderer/components/common/Button'
import { showContextMenu } from '@renderer/components/common/ContextMenu'
import { toast } from '@renderer/components/common/toast'
import { groupLine } from '@renderer/lib/groupColors'
import { useApp } from '@renderer/store/appStore'
import { summarizeList } from '@renderer/lib/format'
import { folderName } from '@renderer/lib/tabGroups'
import type { Identity, RecentRepo, TabGroup } from '@shared/types'
import { tildify } from './chrome'
import { AdarLogo } from './Logo'
import './layout.css'

const FILTER_THRESHOLD = 6

const parentOf = (path: string): string => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '')

export function Welcome() {
  const recent = useApp((s) => s.recent)
  const groups = useApp((s) => s.settings.tabGroups)
  const appInfo = useApp((s) => s.appInfo)
  const openModal = useApp((s) => s.openModal)
  const modal = useApp((s) => s.modal)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [filter, setFilter] = useState('')
  const [pathInput, setPathInput] = useState('')
  const [opening, setOpening] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Global identity check (re-run after the identity/settings modal closes).
  useEffect(() => {
    if (modal) return
    let alive = true
    api.getIdentity(null).then(
      (id) => alive && setIdentity(id),
      () => alive && setIdentity(null)
    )
    return () => {
      alive = false
    }
  }, [modal])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const sorted = [...recent].sort((a, b) => b.lastOpened - a.lastOpened)
    if (!q) return sorted
    return sorted.filter((r) => r.name.toLowerCase().includes(q) || r.path.toLowerCase().includes(q))
  }, [recent, filter])

  const open = async (path: string) => {
    if (opening) return
    setOpening(path)
    try {
      await git.openRepoAt(path)
    } finally {
      setOpening(null)
    }
  }

  const remove = async (r: RecentRepo) => {
    try {
      await api.removeRecentRepo(r.path)
      await useApp.getState().refreshRecent()
    } catch (err) {
      toast.error(err)
    }
  }

  const gitMissing = !!appInfo && (appInfo.gitVersion === '' || /not (found|installed)/i.test(appInfo.gitVersion))
  const identityMissing = !!identity && (identity.scope === 'none' || !identity.name.trim() || !identity.email.trim())

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('.wl-recent-item') ?? [])
    if (!items.length) return
    e.preventDefault()
    const idx = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1)
    items[idx < 0 ? 0 : next]?.focus()
  }

  return (
    <div className="wl-root">
      <div className="wl-content">
        <div className="wl-intro">
          <header className="wl-hero">
            <AdarLogo bare size={40} />
            <h1 className="wl-title">adar</h1>
            <p className="wl-tagline">Your terminal, with the graph and the files beside it.</p>
          </header>

          {gitMissing && (
            <div className="wl-warning" role="alert">
              <TriangleAlert size={18} />
              <div className="wl-warning-body">
                <strong>Git was not found on this system.</strong>
                <span>Adar uses your installed git. Install it (e.g. Xcode Command Line Tools: xcode-select --install) and restart.</span>
              </div>
            </div>
          )}

          <div className="wl-actions">
            <button className="wl-action wl-action-primary" onClick={() => void git.openRepoDialog()}>
              <FolderOpen size={16} />
              Open a folder
            </button>
            <button className="wl-action" onClick={() => openModal({ kind: 'clone' })}>
              <Download size={16} />
              Clone a repository
            </button>
            <button className="wl-action" onClick={() => openModal({ kind: 'init' })}>
              <Plus size={16} />
              Start a new one
            </button>
          </div>

          {!isElectron && (
            <form
              className="wl-path-form"
              onSubmit={(e) => {
                e.preventDefault()
                const p = pathInput.trim()
                if (p) void open(p)
              }}
            >
              <label className="wl-path-label" htmlFor="wl-path">
                Open by path
              </label>
              <input
                id="wl-path"
                className="ui-input ui-mono"
                placeholder="/absolute/path/to/folder"
                value={pathInput}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setPathInput(e.target.value)}
              />
              <Button type="submit" variant="primary" disabled={!pathInput.trim()} loading={!!opening && opening === pathInput.trim()} icon={<CornerDownLeft size={14} />}>
                Open
              </Button>
            </form>
          )}

          {identityMissing && (
            <div className="wl-warning">
              <UserRound size={18} />
              <div className="wl-warning-body">
                <strong>Your Git identity is not set</strong>
                <span>Commits need a name and email. Set a global identity used by all repositories.</span>
              </div>
              <Button size="sm" variant="primary" onClick={() => openModal({ kind: 'identity', repo: null })}>
                Set identity…
              </Button>
            </div>
          )}
        </div>

        <div className="wl-lists">
          {groups.length > 0 && <GroupList groups={groups} homeDir={appInfo?.homeDir ?? null} />}

          <section>
            <div className="wl-recent-head">
              <h2 className="wl-section-title">Recent</h2>
              {recent.length > FILTER_THRESHOLD && (
                <div className="wl-filter">
                  <Search size={12} />
                  <input
                    className="wl-filter-input"
                    placeholder="Filter…"
                    value={filter}
                    spellCheck={false}
                    onChange={(e) => setFilter(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        listRef.current?.querySelector<HTMLElement>('.wl-recent-item')?.focus()
                      } else if (e.key === 'Escape' && filter) {
                        e.stopPropagation()
                        setFilter('')
                      }
                    }}
                    aria-label="Filter recent repositories"
                  />
                </div>
              )}
            </div>
            {recent.length === 0 ? (
              <div className="wl-recent-empty">Repositories you open will be here.</div>
            ) : filtered.length === 0 ? (
              <div className="wl-recent-empty">No repositories match “{filter}”.</div>
            ) : (
              <div className="wl-recent-list" ref={listRef} onKeyDown={onListKeyDown}>
                {filtered.map((r) => (
                  <div
                    key={r.path}
                    className={`wl-recent-item${opening === r.path ? ' wl-opening' : ''}`}
                    role="button"
                    tabIndex={0}
                    data-tip={r.path}
                    onClick={() => void open(r.path)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        void open(r.path)
                      } else if (e.key === 'Delete' || e.key === 'Backspace') {
                        e.preventDefault()
                        void remove(r)
                      }
                    }}
                    onContextMenu={(e) =>
                      showContextMenu(e, [
                        { label: 'Open', onClick: () => open(r.path) },
                        {
                          label: 'Copy Path',
                          onClick: () => git.copyText(r.path, 'Path copied')
                        },
                        {
                          label: 'Remove from List',
                          danger: true,
                          onClick: () => remove(r)
                        }
                      ])
                    }
                  >
                    {opening === r.path && <span className="ui-spinner ui-spinner-sm" />}
                    <span className="wl-recent-name">{r.name}</span>
                    <span className="wl-recent-path">
                      <bdi>{tildify(parentOf(r.path), appInfo?.homeDir)}</bdi>
                    </span>
                    <button
                      className="wl-recent-remove"
                      data-tip="Remove from recent list"
                      aria-label={`Remove ${r.name} from recent list`}
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation()
                        void remove(r)
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

/** Saved tab groups: one click reopens all of a project's repositories. */
function GroupList({ groups, homeDir }: { groups: TabGroup[]; homeDir: string | null }) {
  const [opening, setOpening] = useState<string | null>(null)
  const open = async (id: string) => {
    if (opening) return
    setOpening(id)
    try {
      await openGroup(id)
    } finally {
      setOpening(null)
    }
  }
  const forget = (g: TabGroup) => void forgetGroup(g.id)
  return (
    <section>
      <div className="wl-recent-head">
        <h2 className="wl-section-title">Groups</h2>
      </div>
      <div className="wl-recent-list">
        {groups.map((g) => {
          const names = g.repos.map(folderName)
          return (
            <div
              key={g.id}
              className={`wl-recent-item${opening === g.id ? ' wl-opening' : ''}`}
              role="button"
              tabIndex={0}
              data-tip={g.repos.map((p) => tildify(p, homeDir)).join('\n')}
              onClick={() => void open(g.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  void open(g.id)
                }
              }}
              onContextMenu={(e) =>
                showContextMenu(e, [
                  { label: 'Open All', onClick: () => open(g.id) },
                  { label: 'Rename…', onClick: () => renameGroup(g.id) },
                  {
                    label: 'Forget Group',
                    danger: true,
                    onClick: () => forget(g)
                  }
                ])
              }
            >
              {opening === g.id ? <span className="ui-spinner ui-spinner-sm" /> : <Folder size={15} style={{ color: groupLine(g.color), flex: 'none' }} />}
              <span className="wl-recent-name">{g.name || 'Unnamed group'}</span>
              <span className="wl-recent-path">
                <bdi>{summarizeList(names, 5)}</bdi>
              </span>
              <button
                className="wl-recent-remove"
                data-tip="Forget this group (its repositories stay in the recent list)"
                aria-label={`Forget group ${g.name}`}
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation()
                  forget(g)
                }}
              >
                <X size={13} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
