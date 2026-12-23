import { useEffect, useState } from 'react'
import { FileCode2 } from 'lucide-react'
import { editFile } from '@renderer/actions/editor'
import { api } from '@renderer/api/client'
import { EmptyState } from '@renderer/components/common/Button'
import { changedFiles, howLong } from '@renderer/components/agents/board'
import { StatusIcon } from '@renderer/components/details/FileList'
import { fileBaseName, fileDirName } from '@renderer/components/details/fileTree'
import { useNow } from '@renderer/components/layout/hooks'
import type { WorkingStatus } from '@shared/types'
import { useFileLists } from './fileList'
import { recentFiles } from './recent'
import { startLists, type StartFile } from './model'

export function FilesStart({ repo, status }: { repo: string; status: WorkingStatus | null }) {
  const listing = useFileLists((s) => s.repos[repo]?.listing ?? null)
  const [times, setTimes] = useState<Record<string, number>>({})
  const [opened] = useState(() => recentFiles(repo))
  const now = useNow(30_000)

  useEffect(() => {
    const paths = changedFiles(status).map((f) => f.path)
    if (!paths.length) return
    let gone = false
    void api
      .getFileTimes(repo, paths)
      .then((t) => !gone && setTimes(t))
      .catch(() => undefined)
    return () => {
      gone = true
    }
  }, [repo, status])

  const { changed, before } = startLists(changedFiles(status), times, opened, listing)
  if (!changed.length && !before.length) return <EmptyState icon={<FileCode2 size={28} />} title="Pick a file" />
  return (
    <div className="ed-start">
      <StartList repo={repo} title="Changed" files={changed} now={now} />
      <StartList repo={repo} title="Opened before" files={before} now={now} />
    </div>
  )
}

function StartList({ repo, title, files, now }: { repo: string; title: string; files: readonly StartFile[]; now: number }) {
  if (!files.length) return null
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      {files.map((f) => (
        <button key={f.path} className="ed-start-file" data-tip={f.path} onClick={() => void editFile(repo, f.path)}>
          {f.status && <StatusIcon status={f.status} />}
          <span className="ed-start-path">
            {fileBaseName(f.path)}
            {fileDirName(f.path) && <span className="ed-start-dir">{fileDirName(f.path)}</span>}
          </span>
          {f.at !== undefined && <span className="ed-start-when">{howLong(f.at, now)}</span>}
        </button>
      ))}
    </section>
  )
}
