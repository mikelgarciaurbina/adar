import { FolderOpen } from '../components/icons'
import { Button, Empty } from '../components/ui'
import { sync } from '../connection/session'
import { home } from '../stores/navigation'

// The grant is still there, so nothing of this folder has been discarded.
// Its pages stay in the stack and continue as soon as the Mac lists it.
export function Unopened() {
  return <Empty icon={FolderOpen} title="This folder is not open on the Mac"
    note="Open it in Adar on the Mac to continue. What you had not saved is kept as long as you do not close this app.">
    <Button variant="main" onPress={sync}>Check again</Button>
    <Button variant="quiet" onPress={()=>home('projects')}>Back to projects</Button>
  </Empty>
}
