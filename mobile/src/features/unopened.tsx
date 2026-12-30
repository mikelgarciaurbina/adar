import { FolderOpen } from '../components/icons'
import { Button, Empty } from '../components/ui'
import { sync } from '../connection/session'
import { home } from '../stores/navigation'

// The grant is still there, so nothing of this folder has been discarded.
// Its pages stay in the stack and continue as soon as the Mac lists it.
export function Unopened() {
  return <Empty icon={FolderOpen} title="Esta carpeta no está abierta en el Mac"
    note="Ábrela en Adar en el Mac para continuar. Lo que no habías guardado se conserva mientras no cierres esta app.">
    <Button variant="main" onPress={sync}>Comprobar de nuevo</Button>
    <Button variant="quiet" onPress={()=>home('projects')}>Volver a proyectos</Button>
  </Empty>
}
