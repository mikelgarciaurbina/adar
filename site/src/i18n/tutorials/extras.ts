import type { Locale } from '../routes';
import type { Exercise, Topic } from './types';

interface Extra {
  icon: string;
  docs: string[];
  related: Topic[];
  copy: Record<Locale, Exercise>;
}

export const extras = {
  worktrees: {
    icon: 'branch', docs: ['worktree', 'status', 'stash'], related: ['parallel', 'aiReview', 'cleanup'],
    copy: {
      en: {
        prompt: 'How do I work on two Git branches at the same time?',
        before: 'Keep your current folder on the unfinished feature and open a second worktree for the fix. Each folder has its own checked-out branch, files and index. No stash or second clone is required. Which workflow fits your task?',
        rows: [
          ['feature/cart  ·  ./shop', 'Leave the half-written cart and its staged edits here. Run git status --short --branch and note the branch before creating the other folder.'],
          ['fix/checkout  ·  ../checkout-fix', 'Start the fix at main in the new folder. Use a second port if the first server is running. Commit the fix here. Switch back to shop and verify its original status.'],
          ['stash  ·  git stash push -u', 'If you only need one folder and can pause the first task, a stash can hold tracked and untracked changes temporarily. Ignored files stay out. Reapplying a stash can cause conflicts.'],
        ],
        after: 'Worktrees share local branch references, objects and the stash list. A fetch in one can update references visible to both. Before removal, check `git status --ignored` in the extra folder and save any local data you need.',
      },
      es: {
        prompt: '¿Cómo trabajo en dos ramas de Git al mismo tiempo?',
        before: 'Deja la funcionalidad a medias en su carpeta y abre otro worktree para la corrección. Cada carpeta tiene su propia rama activa, archivos e índice. Puedes seguir con ambas sin guardar un stash ni clonar otra vez. ¿Qué opción encaja con tu tarea?',
        rows: [
          ['feature/cart  ·  ./shop', 'Deja aquí el carrito a medio hacer y sus cambios preparados. Ejecuta git status --short --branch y anota la rama antes de crear la otra carpeta.'],
          ['fix/checkout  ·  ../checkout-fix', 'Parte de main en la carpeta nueva. Usa otro puerto si sigue activo el primer servidor. Haz aquí el commit de la corrección. Vuelve a shop y comprueba que conserva su estado original.'],
          ['stash  ·  git stash push -u', 'Si puedes pausar la primera tarea y solo necesitas una carpeta, un stash guarda temporalmente cambios con y sin seguimiento. Los archivos ignorados quedan fuera. Al recuperarlo puede haber conflictos.'],
        ],
        after: 'Los worktrees comparten referencias de ramas locales, objetos y la lista de stashes. Un fetch en uno puede actualizar referencias visibles en ambos. Antes de quitar la carpeta adicional, revisa `git status --ignored` y guarda los datos locales que necesites.',
      },
      eu: {
        prompt: 'Nola egin lan bi Git adarretan aldi berean?',
        before: 'Utzi amaitu gabeko funtzioa bere karpetan eta ireki bigarren worktree bat zuzenketarako. Karpeta bakoitzak bere adar aktiboa, fitxategiak eta indizea ditu. Biak erabil ditzakezu stash edo beste klon bat egin gabe. Zein aukera komeni zaizu?',
        rows: [
          ['feature/cart  ·  ./shop', 'Utzi saskia erdi eginda eta prestatutako aldaketak hemen. Exekutatu git status --short --branch eta apuntatu adarra beste karpeta sortu aurretik.'],
          ['fix/checkout  ·  ../checkout-fix', 'Hasi main adarretik karpeta berrian. Erabili beste ataka bat lehen zerbitzaria martxan badago. Egin zuzenketaren commita hemen. Itzuli shop karpetara eta egiaztatu jatorrizko egoera.'],
          ['stash  ·  git stash push -u', 'Lehen ataza eten badezakezu eta karpeta bakarra behar baduzu, stash batek jarraipeneko eta jarraipenik gabeko aldaketak gorde ditzake aldi baterako. Baztertutakoak kanpoan geratzen dira. Berrezartzean gatazkak sor daitezke.'],
        ],
        after: 'Worktreeek adar lokalen erreferentziak, objektuak eta stash zerrenda partekatzen dituzte. Batean fetch egiteak biotan ikusgai dauden erreferentziak egunera ditzake. Karpeta kendu aurretik begiratu `git status --ignored` eta gorde behar dituzun tokiko datuak.',
      },
    },
  },
  recovery: {
    icon: 'history', docs: ['reflog', 'branch', 'show'], related: ['undo', 'history', 'cleanup'],
    copy: {
      en: {
        prompt: 'How do I recover a deleted Git branch?',
        before: 'Recover the name by pointing a new branch at the last verified commit. Start in the original clone. Check for a remote copy before pruning, resetting or running maintenance. Choose the evidence you still have.',
        rows: [
          ['origin/feature/cart', 'Check git branch -a and inspect git show origin/feature/cart. If it is the right tip, git branch recovered/cart origin/feature/cart creates a local reference without switching. It may lack unpushed work.'],
          ['HEAD@{4}  ·  checkout', 'If you had the branch checked out, inspect git reflog show HEAD. Find the checkout away from the deleted branch and examine the entry immediately older than that switch. Copy its actual hash and verify the patch.'],
          ['437a873  ·  checkout.ts', 'If the deletion message gave you a hash, inspect it directly with git show. In Adar use Restore when the branch is recognized, or Create branch here… on the verified commit.'],
        ],
        after: 'Check the recovered history with `git log -3 --oneline recovered/cart` if that is the name you chose. A deleted branch can lose its own reflog. If no local reference survives, check a colleague’s clone, a PR or a backup before assuming the objects are gone.',
      },
      es: {
        prompt: '¿Cómo recupero una rama borrada en Git?',
        before: 'Vuelve a crear una rama en el último commit que puedas verificar. Empieza por el clon original. Antes de podar referencias, hacer un reset o ejecutar mantenimiento, busca una copia remota. Elige la pista que conservas.',
        rows: [
          ['origin/feature/cart', 'Consulta git branch -a e inspecciona git show origin/feature/cart. Si es el extremo correcto, git branch recovered/cart origin/feature/cart crea una referencia local sin cambiar de rama. Podrían faltar los commits sin subir.'],
          ['HEAD@{4}  ·  checkout', 'Si tuviste la rama activa, consulta git reflog show HEAD. Localiza el cambio que te sacó de la rama borrada y examina la entrada inmediatamente anterior en el tiempo. Copia su hash real y verifica el parche.'],
          ['437a873  ·  checkout.ts', 'Si el mensaje de borrado incluía un hash, inspecciónalo con git show. En Adar usa Restore si reconoce la rama o Create branch here… sobre el commit comprobado.'],
        ],
        after: 'Verifica el historial con `git log -3 --oneline recovered/cart` si elegiste ese nombre. Al borrar una rama puede desaparecer su propio reflog. Si no queda una referencia local, busca en otro clon, una PR o una copia de seguridad antes de dar los objetos por perdidos.',
      },
      eu: {
        prompt: 'Nola berreskuratu ezabatutako Git adar bat?',
        before: 'Sortu adar bat egiaztatu dezakezun azken commitean. Hasi jatorrizko klonean. Erreferentziak garbitu, reset egin edo mantentze-lanak hasi aurretik, bilatu urruneko kopia bat. Aukeratu geratzen zaizun arrastoa.',
        rows: [
          ['origin/feature/cart', 'Begiratu git branch -a eta aztertu git show origin/feature/cart. Mutur egokia bada, git branch recovered/cart origin/feature/cart komandoak tokiko erreferentzia sortzen du adarrez aldatu gabe. Bidali gabeko commitak falta daitezke.'],
          ['HEAD@{4}  ·  checkout', 'Adarra aktibo izan bazenuen, begiratu git reflog show HEAD. Aurkitu ezabatutako adarretik atera zintuen aldaketa eta aztertu denboran aurreko sarrera. Kopiatu benetako identifikatzailea eta egiaztatu adabakia.'],
          ['437a873  ·  checkout.ts', 'Ezabaketaren mezuak identifikatzailea bazekarren, aztertu git show erabiliz. Adarren erabili Restore adarra ezagutzen badu edo Create branch here… egiaztatutako commitean.'],
        ],
        after: 'Egiaztatu historia `git log -3 --oneline recovered/cart` erabiliz izen hori hautatu baduzu. Adarra ezabatzean bere refloga desager daiteke. Tokiko erreferentziarik ez badago, begiratu beste klon batean, PR batean edo babeskopia batean.',
      },
    },
  },
  agents: {
    icon: 'bell', docs: ['hooks', 'claude'], related: ['notify', 'terminals', 'aiReview'],
    copy: {
      en: {
        prompt: 'What do the dots on an agent’s tab mean?',
        before: 'On macOS or Linux, open Settings → General and, under “Notify me about”, turn on “Agents”: you hear when one finishes its task and when it needs you for a question or an approval. Allow Adar notifications in your operating system and start a fresh Claude Code session from the launcher.',
        rows: [
          ['Working', 'Try asking Claude to summarize a file without editing it. Switch to another app while it works. Keep Adar and the session running so Adar can receive the event.'],
          ['Needs you', 'The agent paused for input. Click the notification to return to the correct terminal. Read the proposed operation before answering. This is separate from task completion.'],
          ['Finished', 'The agent ended its turn. Return to the tab, read the outcome and inspect the diff. A finished turn does not prove that tests passed or a commit was created.'],
        ],
        after: 'If the dot changes without an alert, check system permissions, Focus mode and that setting. Adar avoids duplicate alerts for a terminal you are already watching. If even the dot stays unchanged, verify the session was launched inside Adar and check the agent version. The Windows launcher does not add these Claude Code hooks automatically.',
      },
      es: {
        prompt: '¿Qué significa el punto en la pestaña de un agente?',
        before: 'En macOS o Linux, abre Settings → General y, en “Notify me about”, activa “Agents”: te avisa cuando uno termina su tarea y cuando te necesita para una pregunta o un permiso. Permite las notificaciones de Adar en el sistema e inicia una sesión nueva de Claude Code desde el lanzador.',
        rows: [
          ['Working', 'Prueba a pedirle que resuma un archivo sin editarlo. Cambia a otra aplicación mientras trabaja. Mantén Adar y la sesión abiertos para que llegue el evento.'],
          ['Needs you', 'El agente se ha detenido para pedirte una respuesta. Pulsa el aviso para volver a la terminal correcta. Lee la operación propuesta antes de responder. Es un aviso distinto al de finalización.'],
          ['Finished', 'El agente ha terminado su turno. Vuelve a la pestaña, lee el resultado e inspecciona el diff. Que termine el turno no demuestra que hayan pasado las pruebas ni que haya creado un commit.'],
        ],
        after: 'Si el punto cambia sin aviso, revisa los permisos del sistema, el modo de concentración y ese ajuste. Adar evita enviar otro aviso cuando ya estás viendo esa terminal. Si tampoco cambia el punto, comprueba que iniciaste la sesión dentro de Adar y revisa la versión del agente. En Windows, el lanzador no añade automáticamente estos hooks de Claude Code.',
      },
      eu: {
        prompt: 'Zer esan nahi du agente baten fitxako puntuak?',
        before: 'macOSen edo Linuxen, ireki Settings → General eta, “Notify me about” atalean, gaitu “Agents”: agente batek zeregina amaitzen duenean eta galdera edo baimen baterako behar zaituenean abisatzen dizu. Baimendu Adarren jakinarazpenak sisteman eta hasi Claude Code saio berria abiarazletik.',
        rows: [
          ['Working', 'Probatzeko, eskatu fitxategi bat aldatu gabe laburtzeko. Joan beste aplikazio batera lanean ari den bitartean. Utzi Adar eta saioa irekita gertaera jasotzeko.'],
          ['Needs you', 'Agentea erantzunaren zain gelditu da. Sakatu jakinarazpena dagokion terminalera itzultzeko. Irakurri proposatutako eragiketa erantzun aurretik. Amaierako abisua eta hau desberdinak dira.'],
          ['Finished', 'Agenteak txanda amaitu du. Itzuli fitxara, irakurri emaitza eta aztertu diffa. Txanda amaitzeak ez du esan nahi probak gainditu direnik edo commit bat sortu denik.'],
        ],
        after: 'Puntua aldatu arren abisurik ez badago, egiaztatu sistemaren baimenak, kontzentrazio-modua eta ezarpen hori. Adarrek ez du beste abisurik bidaltzen terminal hori ikusten ari bazara. Puntua ere aldatzen ez bada, egiaztatu saioa Adarren hasi duzula eta begiratu agentearen bertsioa. Windowsen abiarazleak ez ditu Claude Coderen hook horiek automatikoki gehitzen.',
      },
    },
  },
} satisfies Record<'worktrees' | 'recovery' | 'agents', Extra>;
