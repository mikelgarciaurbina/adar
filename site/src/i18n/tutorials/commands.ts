import type { Locale } from '../routes';
import type { Label } from './labels';

type Note = [effect: Label, en: string, es: string, eu: string];
const notes: Record<string, Note> = {
  "git status --short --branch":
    ["read","Check the current branch on the ## line and any pending files below.","La línea ## identifica la rama y debajo aparecen los cambios pendientes.","## lerroan uneko adarra ageri da eta azpian egiteko dauden aldaketak."],
  "git status":
    ["read","Identify the branch, pending edits and any unfinished merge or rebase.","Identifica la rama, las ediciones pendientes y cualquier merge o rebase en curso.","Identifikatu adarra, gorde gabeko aldaketak eta abian den merge edo rebasea."],
  "git status --short":
    ["read","The first column describes the index, the second the working tree. MM means both changed.","La primera columna describe el índice y la segunda la copia de trabajo. MM indica cambios en ambos.","Lehen zutabea indizeari dagokio eta bigarrena laneko kopiari. MM ikusiz gero, biak aldatu dira."],
  "git status --short --untracked-files=all":
    ["read","Look for ?? next to each untracked file. Ignored files remain hidden.","Busca ?? junto a cada archivo sin seguimiento. Los ignorados siguen ocultos.","Bilatu ?? jarraitu gabeko fitxategi bakoitzaren ondoan. Ezikusitakoak ezkutuan daude oraindik."],
  "git worktree add -b task/login ../app-login main":
    ["folder","Create the login branch at local main in a new sibling folder. Check main is current first.","Crea la rama de acceso desde main local en una carpeta contigua nueva. Comprueba antes que main está al día.","Sortu saioa hasteko adarra tokiko mainetik alboko karpeta berri batean. Egiaztatu lehenik main eguneratuta dagoela."],
  "git worktree add -b task/tests ../app-tests main":
    ["folder","Start the test branch at the same base. It cannot see uncommitted login edits.","Inicia la rama de pruebas en la misma base. No verá las ediciones de acceso sin commit.","Hasi proben adarra oinarri berean. Ez ditu saioa hasteko commitik gabeko aldaketak ikusiko."],
  "git worktree add -b fix/checkout ../checkout-fix main":
    ["folder","Create a new branch from local main. Choose a free path next to your project.","Crea una rama desde main local. Elige una ruta libre junto a tu proyecto.","Sortu adar bat tokiko mainetik. Aukeratu bide libre bat proiektuaren alboan."],
  "git worktree list":
    ["read","Match every folder with its commit and branch before opening a terminal there.","Relaciona cada carpeta con su commit y rama antes de abrir allí una terminal.","Lotu karpeta bakoitza bere commitarekin eta adarrarekin bertan terminala ireki aurretik."],
  "git diff main...HEAD":
    ["read","Three dots compare the common ancestor with the tip, excluding uncommitted changes.","Los tres puntos comparan el ancestro común con el último commit. Quedan fuera las ediciones sin commit.","Hiru puntuek arbaso komuna azken commitarekin alderatzen dute. Commitik gabeko aldaketak kanpoan geratzen dira."],
  "git diff --cached":
    ["read","Compare the index with HEAD. This patch is what a normal commit would include.","Compara el índice con HEAD. Este parche entraría en un commit normal.","Alderatu indizea HEADekin. Adabaki hau commit arrunt batean sartuko litzateke."],
  "git diff":
    ["read","Check tracked edits outside the index. New untracked files need a separate inspection.","Revisa los cambios sin preparar en archivos con seguimiento. Examina aparte los archivos nuevos sin seguimiento.","Aztertu jarraitutako fitxategietako prestatu gabeko aldaketak. Ikuskatu fitxategi berri jarraitu gabeak bereiz."],
  "git show -s --oneline 9255c0b":
    ["read","Confirm the reviewed subject. -s omits the patch.","Confirma el título del commit revisado. -s omite el parche.","Egiaztatu berrikusitako commit ikurra eta izenburua. -s aukerak adabakia ezkutatzen du."],
  "git show -s --oneline 1c4d43e":
    ["read","Confirm the new tip after the push.","Confirma el último commit tras el push.","Egiaztatu azken commita push egin ostean."],
  "git diff --stat 9255c0b 1c4d43e":
    ["read","Check the affected paths and counts before reading the patch.","Comprueba las rutas y los recuentos antes de leer el parche.","Egiaztatu bideak eta kopuruak adabakia irakurri aurretik."],
  "git diff 9255c0b 1c4d43e":
    ["read","Read the change from the first tree to the second, including any base updates.","Lee los cambios del primer árbol al segundo, incluidas las actualizaciones de la base.","Irakurri lehen zuhaitzetik bigarrenera egindako aldaketak, oinarriaren eguneraketak barne."],
  "git fetch --prune origin":
    ["refs","Update origin and drop stale tracking references. Check the remote and its refspecs first.","Actualiza origin y elimina referencias de seguimiento obsoletas. Revisa antes el remoto y qué referencias sincroniza.","Eguneratu origin eta kendu jarraipen-erreferentzia zaharkituak. Begiratu lehenik urrunekoa eta zer sinkronizatzen duen."],
  "git branch --merged origin/main":
    ["read","List local branches whose tip is reachable from origin/main.","Lista las ramas locales cuyo último commit es alcanzable desde origin/main.","Zerrendatu azken commita origin/mainetik atzigarri duten tokiko adarrak."],
  "git branch -vv":
    ["read","Inspect the upstream and last commit. A gone upstream alone is insufficient evidence.","Mira la rama de seguimiento y el último commit. Que falte el remoto no basta para decidir.","Begiratu jarraipen-adarra eta azken commita. Urrunekoa falta izatea ez da nahikoa."],
  "is:pr is:open review-requested:@me":
    ["search","Open requests awaiting your review.","PR abiertas pendientes de tu revisión.","Zure berrikuspenaren zain dauden PR irekiak."],
  "is:pr is:open author:@me":
    ["search","Open pull requests you created.","PR abiertas que has creado.","Zuk sortutako PR irekiak."],
  "is:pr is:open involves:@me":
    ["search","Include participation such as comments or mentions. Results can overlap.","Incluye participación como comentarios o menciones. Puede haber resultados repetidos entre consultas.","Iruzkinak edo aipamenak ere kontuan hartzen ditu. Kontsultek emaitza berak izan ditzakete."],
  "git add -p -- src/checkout.ts":
    ["index","Choose hunks interactively for this path. y stages, n skips and q stops, keeping previous choices.","Elige bloques para esta ruta. y prepara, n omite y q termina conservando las selecciones anteriores.","Aukeratu bide honetako blokeak. y prestatzeko, n baztertzeko eta q amaitzeko aurreko hautuak mantenduta."],
  "git diff -- src/checkout.ts":
    ["read","Inspect the working file against the index. During a conflict Git can show a combined diff.","Compara el archivo con el índice. En un conflicto Git puede mostrar un diff combinado.","Alderatu fitxategia indizearekin. Gatazkan Gitek diff konbinatua erakuts dezake."],
  "git log -2 --oneline --decorate":
    ["read","Read the two most recent commits and the refs pointing to them.","Lee los dos commits más recientes y las referencias que los señalan.","Irakurri bi commit berrienak eta haien erreferentziak."],
  "git show --stat HEAD":
    ["read","Check the current commit and its file statistics.","Verifica el commit actual y el resumen por archivo.","Egiaztatu uneko commita eta fitxategi bakoitzaren laburpena."],
  "git diff --name-only --diff-filter=U":
    ["read","List paths still marked unmerged in the index.","Lista las rutas todavía sin resolver en el índice.","Zerrendatu indizean oraindik ebatzi gabe dauden bideak."],
  "git log -S'minNights' -p -- src/rules.ts":
    ["read","-S checks occurrence counts. -p includes each matching patch.","-S detecta cambios de recuento. -p muestra cada parche encontrado.","-S aukerak kopuru-aldaketak aurkitzen ditu. -p aukerak adabakiak erakusten ditu."],
  "git log -G'minNights.*=' -p -- src/rules.ts":
    ["read","-G matches the regular expression on added or removed lines.","-G busca la expresión regular en líneas añadidas o eliminadas.","-G aukerak adierazpen erregularra bilatzen du gehitutako edo kendutako lerroetan."],
  "git blame -L 1,1 -- src/rules.ts":
    ["read","-L restricts attribution to line one. Adjust both numbers for your file.","-L limita la búsqueda a la primera línea. Ajusta ambos números a tu archivo.","-L aukerak lehen lerrora mugatzen du bilaketa. Egokitu bi zenbakiak zure fitxategira."],
  "git reflog show HEAD":
    ["read","Inspect local HEAD movements in this worktree. Find the entry just before the loss.","Consulta los movimientos locales de HEAD en este worktree. Busca la entrada previa a la pérdida.","Begiratu HEADen tokiko mugimenduak worktree honetan. Bilatu galdu aurreko sarrera."],
  "git show 437a873":
    ["read","Replace the example ID with the candidate from your reflog. Check its patch.","Sustituye el identificador de ejemplo por el de tu reflog y verifica el parche.","Ordeztu adibideko identifikatzailea zure reflogekoarekin eta egiaztatu adabakia."],
  "git branch recovered/checkout 437a873":
    ["refs","Use the verified ID and an unused branch name. HEAD stays put.","Usa el identificador verificado y un nombre de rama libre. HEAD no se mueve.","Erabili egiaztatutako identifikatzailea eta erabili gabeko izen bat. HEAD ez da mugitzen."],
  "git clone -b main adar-lab.bundle adar-lab":
    ["folder","Create an offline copy on main. Choose a location without an existing adar-lab folder.","Crea una copia local en main. Elige una ubicación donde no exista adar-lab.","Sortu tokiko kopia main adarrean. Hautatu adar-lab karpetarik gabeko kokalekua."],
  "cd adar-lab":
    ["read","Enter the new clone before trying the example.","Entra en el clon recién creado antes de probar el ejemplo.","Sartu sortu berri den klonean adibidea probatu aurretik."],
  "git range-diff --no-color old-base..reviewed new-base..current":
    ["read","Each range excludes its base. = pairs equivalent patches, > marks a new one and ! would indicate a changed patch.","Cada intervalo excluye su base. = empareja parches equivalentes, > marca uno nuevo y ! indicaría uno modificado.","Tarte bakoitzak bere oinarria baztertzen du. = ikurrak adabaki baliokideak parekatzen ditu, > berria da eta ! aldaketa litzateke."],
  "git branch -r --merged origin/main":
    ["read","-r checks the remote-tracking branches in your clone. Look for origin/fix/tax.","-r consulta las ramas de seguimiento remoto del clon. Busca origin/fix/tax.","-r aukerak kloneko urruneko jarraipen-adarrak aztertzen ditu. Bilatu origin/fix/tax."],
  "git diff --stat origin/feat/cart main":
    ["read","No output means the trees match exactly here. Confirm the PR and subsequent commits separately.","Que aquí no haya salida significa que los árboles coinciden. Verifica aparte la PR y los commits posteriores.","Hemen irteerarik ez badago, zuhaitzak berdinak dira. Egiaztatu PRa eta ondorengo commitak bereiz."],
  "git merge origin/holiday":
    ["move","In a clean demo clone on main, start a merge that stops at a deliberate conflict.","En el clon de prueba limpio y desde main, inicia un merge que se detendrá en un conflicto deliberado.","Probarako klon garbian, hasi nahita gatazka sortuko duen mergea mainetik."],
  "git merge --abort":
    ["move","After inspecting the demo, discard the merge resolution and return to the initial clean state.","Tras inspeccionar el ejemplo, descarta la resolución de prueba y vuelve al estado limpio inicial.","Adibidea aztertutakoan, baztertu probako ebazpena eta itzuli hasierako egoera garbira."],
  "git bisect start v2-bad v1-good":
    ["move","Start with the broken tag first and the known good one second. Git checks out an intermediate commit.","Indica primero la etiqueta con el fallo y después la que funciona. Git abre un commit intermedio.","Adierazi lehenik huts egiten duen etiketa eta gero ondo dabilena. Gitek tarteko commit bat irekiko du."],
  "git bisect run git grep -q 'minNights = 1' HEAD -- src/rules.ts":
    ["move","Test each revision automatically. Finding the old value exits with 0 (good), missing it with 1 (bad). A real test can return 125 to skip a revision.","Prueba cada versión. Encontrar el valor anterior devuelve 0 (bien) y su ausencia 1 (mal). Una prueba real puede devolver 125 para omitir una versión.","Probatu bertsio bakoitza. Aurreko balioa aurkitzeak 0 ematen du (ondo) eta ez aurkitzeak 1 (gaizki). Proba batek 125 eman dezake bertsio bat saltatzeko."],
  "git bisect reset":
    ["move","End the search and restore the starting branch, even if you stopped early.","Cierra la búsqueda y recupera la rama inicial aunque hayas interrumpido la prueba.","Amaitu bilaketa eta berreskuratu hasierako adarra, proba goiz eten baduzu ere."],
  "git diff main...origin/review-demo":
    ["read","Look for a new file outside the requested scope. Check its callers before accepting.","Busca un archivo nuevo fuera del alcance acordado. Comprueba quién lo usa antes de aceptar.","Bilatu adostutako eremutik kanpoko fitxategi berri bat. Egiaztatu nork erabiltzen duen onartu aurretik."],
  "git reset --soft HEAD~1":
    ["rewrite","Reset to the first parent with Soft. The index and working files stay intact.","Vuelve al primer padre con Soft. Conserva el índice y los archivos de trabajo.","Itzuli lehen gurasora Soft erabiliz. Indizea eta fitxategiak bere horretan geratuko dira."],
  "git reset --mixed HEAD~1":
    ["rewrite","Reset to the first parent with Mixed. This also clears any previous staging choices.","Vuelve al primer padre con Mixed. También borra las selecciones que ya habías preparado.","Itzuli lehen gurasora Mixed erabiliz. Lehendik prestatutako hautaketak ere garbitzen ditu."],
  "git revert HEAD":
    ["commit","Revert creates an inverse commit. Resolve any conflicts and check the result.","Revert crea un commit inverso. Resuelve los posibles conflictos y comprueba el resultado.","Revert aukerak alderantzizko commita sortzen du. Ebatzi gatazkak eta egiaztatu emaitza."],
  "git commit --amend --only":
    ["rewrite","Amend opens the last message for editing and leaves unrelated staged changes out.","Amend abre el último mensaje para editarlo y deja fuera otros cambios preparados.","Amend aukerak azken mezua irekitzen du editatzeko eta bestelako aldaketa prestatuak kanpoan uzten ditu."],
  "claude --worktree login":
    ["agent","Alternative from the original project with Claude Code installed. Creates a worktree for login. Use a distinct name per task and check the base.","Alternativa desde el proyecto original con Claude Code instalado. Crea un worktree para login. Usa un nombre distinto por tarea y comprueba la base.","Beste aukera bat jatorrizko proiektutik Claude Code instalatuta. Worktree bat sortzen du login egiteko. Erabili izen desberdina zeregin bakoitzeko eta egiaztatu oinarria."],
  "claude --version":
    ["read","Check Claude Code is available in this shell before starting a session.","Comprueba que esta terminal encuentra Claude Code antes de iniciar la sesión.","Egiaztatu terminalak Claude Code aurkitzen duela saioa hasi aurretik."],
  "claude --resume":
    ["agent","Lists earlier Claude Code conversations of this folder and continues the one you pick.","Muestra las conversaciones anteriores de Claude Code en esta carpeta y continúa la que elijas.","Karpeta honetako Claude Coderen aurreko elkarrizketak erakusten ditu eta aukeratzen duzunarekin jarraitzen du."],
  "printf '\\a'":
    ["read","Rings the terminal’s bell, the same signal Claude Code sends with terminal_bell.","Hace sonar la campana de la terminal, la misma señal que envía Claude Code con terminal_bell.","Terminalaren kanpaia jotzen du, Claude Codek terminal_bell aukerarekin bidaltzen duen seinale bera."],
  "codex --version":
    ["read","Check which Codex version the terminal finds on your PATH.","Comprueba qué versión de Codex encuentra la terminal en tu PATH.","Egiaztatu terminalak zure PATH bidean zer Codex bertsio aurkitzen duen."],
};

export function describeCommand(command: string, lang: Locale) {
  const note = notes[command];
  if (!note) throw new Error('Missing guide command: ' + command);
  return { effect: note[0], detail: note[{ en: 1, es: 2, eu: 3 }[lang]] };
}

export const setup = ['git clone -b main adar-lab.bundle adar-lab', 'cd adar-lab'];
export const undoCommands = ['git reset --soft HEAD~1', 'git reset --mixed HEAD~1', 'git revert HEAD', 'git commit --amend --only'];
export const versions = ['claude --version', 'codex --version'];
