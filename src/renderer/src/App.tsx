import { useEffect, type ReactNode } from 'react'
import { isMac } from '@renderer/api/client'
import { ContextMenuHost } from '@renderer/components/common/ContextMenu'
import { DialogHost } from '@renderer/components/common/dialogs'
import { ErrorBoundary } from '@renderer/components/common/ErrorBoundary'
import { useVisits } from '@renderer/components/since/sinceStore'
import { AgentsView } from '@renderer/components/agents/AgentsView'
import { Resizer, RowResizer } from '@renderer/components/common/Resizer'
import { toast, ToastHost } from '@renderer/components/common/toast'
import { Avatar } from '@renderer/components/common/Avatar'
import { TooltipHost, type PersonPicture } from '@renderer/components/common/Tooltip'
import { Spinner } from '@renderer/components/common/Button'
import { ConflictView } from '@renderer/components/conflicts/ConflictView'
import { OperationBanner } from '@renderer/components/conflicts/OperationBanner'
import { RightPanel } from '@renderer/components/details/RightPanel'
import { BlameView } from '@renderer/components/diff/BlameView'
import { DiffView } from '@renderer/components/diff/DiffView'
import { FileHistoryView } from '@renderer/components/diff/FileHistoryView'
import { TabBar } from '@renderer/components/layout/TabBar'
import { Toolbar } from '@renderer/components/layout/Toolbar'
import { Welcome } from '@renderer/components/layout/Welcome'
import { CredentialDialog } from '@renderer/components/modals/CredentialDialog'
import { ModalHost } from '@renderer/components/modals/ModalHost'
import { TabSwitcher } from '@renderer/components/layout/TabSwitcher'
import { CommandPalette } from '@renderer/components/palette/CommandPalette'
import { RebaseView } from '@renderer/components/rebase/RebaseView'
import { UpdateNotice } from '@renderer/components/update/UpdateNotice'
import { showWhatsNewAfterUpdate } from '@renderer/components/update/WhatsNew'
import { usePullRequestSync } from '@renderer/components/pulls/pullStore'
import { ReflogView } from '@renderer/components/reflog/ReflogView'
import { ReviewView } from '@renderer/components/review/ReviewView'
import { InboxView } from '@renderer/components/pulls/InboxView'
import { useAgentActivity } from '@renderer/components/agents/activityStore'
import { useAgentSync } from '@renderer/components/agents/agentStore'
import { ChangesView } from '@renderer/components/diff/ChangesView'
import { changesKey, GraphAndChanges } from '@renderer/components/diff/GraphAndChanges'
import { LeftPanel } from '@renderer/components/sidebar/LeftPanel'
import { GroupWorkspace } from '@renderer/components/terminal/GroupView'
import { TerminalWorkspace } from '@renderer/components/terminal/TerminalView'
import { useTerminalSync } from '@renderer/components/terminal/terminalStore'
import { WebLayer } from '@renderer/components/web/WebPane'
import { TerminalLinkLayer } from '@renderer/components/terminal/LinkLayer'
import { MarkdownReader } from '@renderer/components/markdown/MarkdownReader'
import { closeMarkdown, useMarkdown } from '@renderer/components/markdown/markdownStore'
import { FilesView } from '@renderer/components/editor/FilesView'
import { useEditor } from '@renderer/components/editor/editorStore'
import { FileSheet } from '@renderer/components/editor/FileSheet'
import { useAccentTokens } from '@renderer/lib/colors'
import { projectColor } from '@renderer/lib/tabGroups'
import { useLanes } from '@renderer/store/laneStore'
import { useStarPrompt } from '@renderer/actions/star'
import { showTerminal, terminalsAvailable } from '@renderer/actions/terminal'
import { useAutoFetch, useBackendEvents, useFolderWatch, useGlobalShortcuts, useOpenRequests, useRefreshOnFocus, useTheme } from '@renderer/hooks/useAppEffects'
import { AGENTS_VIEW, useActiveTab, useApp, type RepoTab } from '@renderer/store/appStore'
import { leftShown, NARROW_PX, rightShown } from '@renderer/store/panels'
import type { TabGroup } from '@shared/types'
import { terminalViewOf } from '@shared/terminal'

function CenterPanel({ tab }: { tab: RepoTab }) {
  const view = tab.center
  switch (view.kind) {
    case 'diff':
      return <DiffView key={JSON.stringify(view.target)} tab={tab} target={view.target} siblings={view.siblings} />
    case 'changes':
      if (view.below) return <GraphAndChanges tab={tab} />
      return <ChangesView key={changesKey(view)} tab={tab} view={view} />
    case 'conflict':
      return <ConflictView key={view.path} tab={tab} path={view.path} />
    case 'rebase':
      return <RebaseView key={view.base} tab={tab} base={view.base} />
    case 'history':
      return <FileHistoryView key={view.path} tab={tab} path={view.path} />
    case 'blame':
      return <BlameView key={`${view.path}@${view.rev ?? ''}`} tab={tab} path={view.path} rev={view.rev} />
    case 'reflog':
      return <ReflogView tab={tab} mode={view.mode} />
    case 'review':
      return <ReviewView key={view.number} tab={tab} view={view} />
    case 'work-review':
      return <ReviewView key="work" tab={tab} view={view} />
    case 'inbox':
      return <InboxView tab={tab} />
    case 'files':
      return <FilesView tab={tab} view={view} />
    default:
      return <GraphAndChanges tab={tab} />
  }
}

function Bar({ area, className, resetKey, children }: { area: string; className: string; resetKey?: unknown; children: ReactNode }) {
  return (
    <ErrorBoundary
      area={area}
      resetKey={resetKey}
      fallback={(error, retry) => (
        <div className={`${className} app-bar-failed`} role="alert">
          <span data-tip={error.message}>Something went wrong in {area}</span>
          <button className="ui-btn ui-btn-sm ui-btn-default" onClick={retry}>
            Try again
          </button>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}

/** What opens over the window: one that fails closes and says so, and the window under it stays. */
function Over({ area, open, close, children }: { area: string; open: unknown; close: () => void; children: ReactNode }) {
  const failed = (error: Error) => {
    toast.error(`Something went wrong in ${area}`, { detail: error.message })
    close()
  }
  return (
    <ErrorBoundary area={area} resetKey={open} onError={failed} fallback={() => null}>
      {children}
    </ErrorBoundary>
  )
}

function Overlays() {
  const modal = useApp((s) => s.modal)
  const palette = useApp((s) => s.paletteOpen)
  const doc = useMarkdown((s) => s.doc)
  const sheet = useEditor((s) => s.sheet)
  return (
    <>
      <Over area="the dialog" open={modal} close={() => useApp.getState().closeModal()}>
        <ModalHost />
      </Over>
      <Over area="the search" open={palette} close={() => useApp.getState().setPaletteOpen(false)}>
        <CommandPalette />
      </Over>
      <Over area="the document" open={doc} close={closeMarkdown}>
        <MarkdownReader />
      </Over>
      <Over area="the file" open={sheet} close={() => useEditor.setState({ sheet: null })}>
        <FileSheet />
      </Over>
    </>
  )
}

function RepoWorkspace({ tab }: { tab: RepoTab }) {
  const plain = !!tab.info?.plain
  const right = useApp((s) => !plain && rightShown(s, tab.center.kind))
  const leftWidth = useApp((s) => s.settings.leftPanelWidth)
  const rightWidth = useApp((s) => s.settings.rightPanelWidth)
  const updateSettings = useApp((s) => s.updateSettings)
  // A review has its own file list on the left, and so has the Files view (its tree); the inbox spans the window.
  const left = useApp((s) => leftShown(s, tab.center.kind))
  // What the tab shows: the graph, the terminal, or the graph with the terminal docked under it.
  const view = useApp((s) => (terminalsAvailable ? terminalViewOf(s.settings.terminalViews, tab.path) : 'graph'))
  const dock = useApp((s) => s.settings.terminalDockHeight)
  useFolderWatch(plain ? tab.path : null, view !== 'terminal')

  if (view === 'terminal') {
    return (
      <>
        <Bar area="the toolbar" className="tb-toolbar" resetKey={tab.path}>
          <Toolbar tab={tab} />
        </Bar>
        <div className="app-main">
          <ErrorBoundary area="the terminal" resetKey={tab.path}>
            <TerminalWorkspace owner={tab.path} cwd={tab.path} bare />
          </ErrorBoundary>
        </div>
      </>
    )
  }

  return (
    <>
      <Bar area="the toolbar" className="tb-toolbar" resetKey={tab.path}>
        <Toolbar tab={tab} />
      </Bar>
      <div className="app-main">
        {left && (
          <>
            <div className="app-left" style={{ width: leftWidth }}>
              <ErrorBoundary area="the left panel" resetKey={tab.path}>
                <LeftPanel tab={tab} />
              </ErrorBoundary>
            </div>
            <Resizer side="left" width={leftWidth} min={180} max={520} onResize={(w) => void updateSettings({ leftPanelWidth: w })} />
          </>
        )}
        <div className="app-center">
          <ErrorBoundary area="the operation under way" resetKey={tab.path} fallback={() => null}>
            <OperationBanner tab={tab} />
          </ErrorBoundary>
          <div className="app-center-body">
            <ErrorBoundary area="this view" resetKey={`${tab.path}:${tab.center.kind}`}>
              <CenterPanel tab={tab} />
            </ErrorBoundary>
          </div>
        </div>
        {right && (
          <>
            <Resizer side="right" width={rightWidth} min={280} max={720} onResize={(w) => void updateSettings({ rightPanelWidth: w })} />
            <div className="app-right" style={{ width: rightWidth }}>
              <ErrorBoundary area="the right panel" resetKey={tab.path}>
                <RightPanel tab={tab} />
              </ErrorBoundary>
            </div>
          </>
        )}
      </div>
      {view === 'both' && (
        <>
          <RowResizer height={dock} min={140} max={() => Math.max(180, window.innerHeight - 280)} onResize={(h) => void updateSettings({ terminalDockHeight: h })} />
          <div className="app-dock" style={{ height: dock }}>
            <ErrorBoundary area="the terminal" resetKey={tab.path}>
              <TerminalWorkspace owner={tab.path} cwd={tab.path} />
            </ErrorBoundary>
          </div>
        </>
      )}
    </>
  )
}

function useNarrow(): void {
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${NARROW_PX - 1}px)`)
    const follow = () => useApp.getState().setNarrow(query.matches)
    follow()
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])
}

function useAccent(group: TabGroup | null): void {
  const color = useApp((s) => group?.color ?? (s.activePath ? projectColor(s.settings, s.activePath) : null) ?? s.settings.accentColor)
  const sha = useApp((s) => s.tabs.find((t) => t.path === s.activePath)?.refs?.head.sha)
  const lane = useLanes((s) => (sha ? s.tips[useApp.getState().activePath ?? '']?.get(sha) : undefined))
  useAccentTokens(color, lane)
}

const tipPicture: PersonPicture = (who) => <Avatar {...who} size={32} />

export function App() {
  const ready = useApp((s) => s.ready)
  const tab = useActiveTab()
  // A tab group's own view (its terminals) may be in front instead of a repository's tab.
  const agents = useApp((s) => s.groupView === AGENTS_VIEW)
  const group = useApp((s) => (s.groupView ? (s.settings.tabGroups.find((g) => `group:${g.id}` === s.groupView) ?? null) : null))

  useEffect(() => {
    if (!useApp.getState().ready) void useApp.getState().init()
  }, [])
  useEffect(() => {
    if (ready) showWhatsNewAfterUpdate()
  }, [ready])
  useBackendEvents()
  useGlobalShortcuts()
  useAutoFetch()
  useRefreshOnFocus()
  useOpenRequests()
  useTheme()
  usePullRequestSync()
  useAgentSync()
  useAgentActivity()
  useVisits()
  useStarPrompt(ready)
  useAccent(group)
  useNarrow()
  useTerminalSync(showTerminal)

  return (
    <div className="app">
      <Bar area="the tabs" className={`tb-tabbar${isMac ? ' tb-tabbar-mac' : ''}`} resetKey={tab?.path}>
        <TabBar />
      </Bar>
      {!ready ? (
        <div className="app-loading">
          <Spinner size="lg" />
        </div>
      ) : agents ? (
        <ErrorBoundary area="the agents">
          <AgentsView />
        </ErrorBoundary>
      ) : group ? (
        <ErrorBoundary area="this group" resetKey={group.id}>
          <GroupWorkspace key={group.id} group={group} />
        </ErrorBoundary>
      ) : tab ? (
        <RepoWorkspace key={tab.path} tab={tab} />
      ) : (
        <Welcome />
      )}
      <WebLayer />
      <Overlays />
      <TabSwitcher />
      <CredentialDialog />
      <UpdateNotice />
      <DialogHost />
      <ContextMenuHost />
      <TerminalLinkLayer />
      <ToastHost />
      <TooltipHost picture={tipPicture} />
    </div>
  )
}
