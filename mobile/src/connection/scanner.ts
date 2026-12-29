type Access = { granted: boolean; canAskAgain: boolean }
export async function cameraAccess(camera: {
  getCameraPermissionsAsync(): Promise<Access>
  requestCameraPermissionsAsync(): Promise<Access>
}) {
  try {
    let access = await camera.getCameraPermissionsAsync()
    if (!access.granted && access.canAskAgain) access = await camera.requestCameraPermissionsAsync()
    return access.granted ? 'allowed' : 'denied'
  } catch { return 'failed' }
}

export type ScanSignal = { kind: 'ready' | 'waiting' | 'denied' | 'failed' } | { kind: 'code'; data: string }
export const PREVIEW_TIMEOUT = 7000

type SystemResult = { kind: 'manual' | 'inline' | 'cancel' | 'denied' | 'failed' } | { kind: 'code'; data: string }
export interface SystemReader {
  scan(id: string): Promise<SystemResult>
  close(id: string): Promise<void>
}

let nextScan = 0
export function openReader(reader: SystemReader, accept: (result: SystemResult) => void) {
  const id = String(++nextScan)
  let open = true
  function finish(result: SystemResult) {
    if (!open) return
    open = false
    accept(result)
  }
  void reader.scan(id).then(finish, () => finish({ kind: 'failed' }))
  return () => {
    if (!open) return
    open = false
    void reader.close(id).catch(() => undefined)
  }
}

// One instance per foreground preview. Late native events after Back, a
// permission dialog or a retry must not start a second pairing request.
export function scanAttempt(active: () => boolean, accept: (signal: ScanSignal) => void) {
  let ended = false
  let timer: ReturnType<typeof setTimeout> | undefined
  function close() {
    ended = true
    clearTimeout(timer)
  }
  function wait() {
    if (!timer) timer = setTimeout(() => signal({ kind: 'failed' }), PREVIEW_TIMEOUT)
  }
  function signal(event: ScanSignal) {
    if (ended || !active()) { close(); return }
    if (event.kind === 'waiting') wait()
    else if (event.kind === 'ready') {
      clearTimeout(timer)
      timer = undefined
    } else close()
    accept(event)
  }
  wait()
  return { signal, close }
}
