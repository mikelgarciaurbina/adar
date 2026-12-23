import { useEffect, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { api } from '@renderer/api/client'
import { starAdar } from '@renderer/actions/star'
import { Button, IconButton } from '@renderer/components/common/Button'
import { Modal } from '@renderer/components/common/Modal'
import { toast } from '@renderer/components/common/toast'
import { formatGitVersion } from '@renderer/components/layout/chrome'
import { AdarLogo, AdarWord } from '@renderer/components/layout/Logo'
import { usePulls } from '@renderer/components/pulls/pullStore'
import { checkForUpdatesNow } from '@renderer/components/update/UpdateNotice'
import { useApp } from '@renderer/store/appStore'
import { closeIfTopmost } from './controls'
import { REPO_URL } from './updates'

function openRepositoryPage(): void {
  api.openExternal(REPO_URL).catch((err) => toast.error(err))
}

export function AboutModal() {
  const appInfo = useApp((s) => s.appInfo)
  const gitVersion = formatGitVersion(appInfo?.gitVersion)
  const [checking, setChecking] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Starred or not by the github.com sign-in, asked each time About opens (null: no sign-in, or GitHub would not say).
  const signedIn = usePulls((s) => !!s.connection?.method && !!s.connection.login)
  const [starred, setStarred] = useState<boolean | null>(null)
  const [starring, setStarring] = useState(false)
  useEffect(() => {
    if (!signedIn) return
    api
      .getAdarStar()
      .then((s) => {
        if (mounted.current) setStarred(s)
      })
      .catch(() => undefined)
  }, [signedIn])

  const star = async () => {
    setStarring(true)
    try {
      if ((await starAdar(false)) && mounted.current) setStarred(true)
    } finally {
      if (mounted.current) setStarring(false)
    }
  }

  const check = async () => {
    setChecking(true)
    try {
      await checkForUpdatesNow()
    } finally {
      if (mounted.current) setChecking(false)
    }
  }

  return (
    <Modal
      title={null}
      label="About Adar"
      className="md-modal md-about"
      width={420}
      onClose={() => closeIfTopmost('md-about')}
    >
      <div className="md-about-body">
        <AdarLogo bare size={56} />
        <AdarWord className="md-about-name" height={22} />
        <p className="md-about-tagline">Your terminal, with the graph and the files beside it.</p>
        <p className="md-about-version selectable">{[appInfo?.version, gitVersion && `git ${gitVersion}`].filter(Boolean).join(' · ')}</p>
        <p className="md-about-meaning">“Branch” and “antler” in Basque.</p>
        <div className="md-about-actions">
          <Button data-tip={REPO_URL.replace(/^https:\/\//, '')} onClick={openRepositoryPage}>
            GitHub
          </Button>
          <Button loading={checking} onClick={() => void check()}>
            Check for updates
          </Button>
          <IconButton
            label={starred ? 'You starred Adar. Thank you' : signedIn ? 'Star Adar with your GitHub sign-in' : 'Star Adar on GitHub'}
            className={starred ? 'md-about-starred' : ''}
            disabled={!!starred || starring}
            onClick={() => void star()}
          >
            <Star size={15} fill={starred ? 'currentColor' : 'none'} />
          </IconButton>
        </div>
      </div>
    </Modal>
  )
}
