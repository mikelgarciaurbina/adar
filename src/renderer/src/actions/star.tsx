// A star on GitHub for Adar, asked for once: the first time a github.com sign-in is known (right after GitHub pull
// requests are turned on, or at the first start after updating for those who had them on already), unless the
// sign-in has starred Adar already. Only a click stars it, with that sign-in; without one, or when GitHub refuses
// (a token without that permission), the repository's page opens instead. About keeps a button for it.

import { useEffect } from 'react'
import { UPDATE_REPO } from '@shared/update'
import { api } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import { REPO_URL } from '@renderer/components/modals/updates'
import { usePulls } from '@renderer/components/pulls/pullStore'
import { useApp } from '@renderer/store/appStore'

/** The github.com sign-in works: GitHub pull requests are on and GitHub said who is signed in. */
export function githubSignedIn(): boolean {
  const c = usePulls.getState().connection
  return !!c?.method && !!c.login
}

export function openAdarRepo(): void {
  api.openExternal(REPO_URL).catch((err) => toast.error(err))
}

/**
 * Star Adar after a click: true when it was starred from Adar; otherwise its page opens, where it can be.
 * `thank`: say thank you in a toast (About says it in its own button instead).
 */
export async function starAdar(thank = true): Promise<boolean> {
  const starred = githubSignedIn() && (await api.starAdar().catch(() => false))
  if (!starred) {
    openAdarRepo()
    return false
  }
  void useApp.getState().updateSettings({ starAsked: true })
  if (thank) toast.success(`Starred ${UPDATE_REPO}. Thank you!`, { actions: [{ label: 'Open on GitHub', onClick: openAdarRepo }] })
  return true
}

/** Resolves once no dialog is open (What's new after an update, a dialog that follows the sign-in). */
function whenNoModal(): Promise<void> {
  if (!useApp.getState().modal) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = useApp.subscribe((s) => {
      if (s.modal) return
      stop()
      resolve()
    })
  })
}

let asking = false

/** Ask for a star, once ever (see the top of this file). `justConnected`: GitHub pull requests were just turned on. */
export async function askForStar(justConnected: boolean): Promise<void> {
  if (asking || useApp.getState().settings.starAsked || !githubSignedIn()) return
  asking = true
  try {
    const starred = await api.getAdarStar().catch(() => null)
    // GitHub would not say: perhaps at the next start.
    if (starred === null) return
    if (!starred) await whenNoModal()
    if (useApp.getState().settings.starAsked) return
    // Asked is asked, whatever the answer: dismissing the toast, or never answering it, is a no.
    await useApp.getState().updateSettings({ starAsked: true })
    if (starred) return
    toast.star(`${justConnected ? 'GitHub pull requests are on. ' : ''}If Adar is useful to you, a star on GitHub helps other people find it.`, {
      actions: [
        { label: 'Star Adar on GitHub', onClick: () => void starAdar() },
        { label: 'No thanks', quiet: true, onClick: () => undefined }
      ]
    })
  } finally {
    asking = false
  }
}

/**
 * For those who had GitHub pull requests on before Adar asked: the first time the sign-in is known after the
 * settings are read. Turning them on later asks from the sign-in dialog instead (`askForStar(true)`).
 */
export function useStarPrompt(ready: boolean): void {
  useEffect(() => {
    if (!ready) return
    if (usePulls.getState().connection) {
      void askForStar(false)
      return
    }
    const stop = usePulls.subscribe((s) => {
      if (!s.connection) return
      stop()
      void askForStar(false)
    })
    return stop
  }, [ready])
}
