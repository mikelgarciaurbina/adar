import type { Locale } from '../routes';
import type { Topic } from './types';
import { words } from './labels';
import { REPO_URL } from '../../lib/url';

type Text = [en: string, es: string, eu: string];
interface Field {
  level: 'starter' | 'medium' | 'advanced';
  file: string;
  cta: Text;
  title: Text;
  lead: Text;
  faq: [Text, Text][];
}

const topics: Record<Topic, Field> = {
  terminals: {
    level: 'starter', file: 'main/terminal/manager.ts',
    cta: ["Try Adar beside your terminal","Prueba Adar junto a tu terminal","Probatu Adar zure terminalaren ondoan"],
    title: ["Compare them with the same task","Compáralas con la misma tarea","Alderatu zeregin berarekin"],
    lead: ["Start an agent in each of three projects in your usual terminal and work on something else for ten minutes. Then answer three questions: who is waiting, what each one changed and which commits have not been pushed. Repeat it in Adar and keep the one where the answers took less time.","Lanza un agente en tres proyectos desde tu terminal habitual y dedícate a otra cosa durante diez minutos. Después responde a tres preguntas: quién está esperando, qué ha cambiado cada uno y qué commits faltan por subir. Repítelo en Adar y quédate con la que te haya dado antes las respuestas.","Abiarazi agente bana hiru proiektutan zure ohiko terminalean eta aritu beste zerbaitetan hamar minutuz. Gero erantzun hiru galderari: nor dagoen zain, zer aldatu duen bakoitzak eta zein commit dauden igotzeke. Errepikatu Adarren eta geratu erantzunak azkarren eman dizkizunarekin."],
    faq: [
      [["Can I open the same repository in both?","¿Puedo abrir el mismo repositorio en las dos?","Biltegi bera bietan ireki al dezaket?"],
       ["Yes. Both work on the same folder, and Adar’s graph follows the commits you make outside it. Avoid two agents writing in the same folder at once: give each one a worktree.","Sí. Las dos trabajan en la misma carpeta, y el grafo de Adar sigue los commits que hagas fuera. Evita que dos agentes escriban a la vez en la misma carpeta: dale a cada uno un worktree.","Bai. Biek karpeta berean lan egiten dute, eta Adarren grafoak kanpoan egiten dituzun commitak jarraitzen ditu. Saihestu bi agentek karpeta berean aldi berean idaztea: eman bakoitzari worktree bat."]],
      [["Does Adar send what my agent prints anywhere?","¿Envía Adar a algún sitio lo que imprime mi agente?","Bidaltzen al du Adarrek nonbaitera nire agenteak idazten duena?"],
       ["No. Adar reads it on your computer to show the state of the terminal. The agent itself talks to its provider, as it does in any other terminal.","No. Adar lo lee en tu ordenador para mostrar el estado de la terminal. El agente sí habla con su proveedor, igual que en cualquier otra terminal.","Ez. Adarrek zure ordenagailuan irakurtzen du terminalaren egoera erakusteko. Agenteak berak bere hornitzailearekin hitz egiten du, beste edozein terminaletan bezala."]],
    ],
  },
  notify: {
    level: 'starter', file: 'main/terminal/manager.ts',
    cta: ["Get your agents’ alerts in Adar","Recibe en Adar los avisos de tus agentes","Jaso zure agenteen abisuak Adarren"],
    title: ["A Notification hook to copy","Un hook Notification para copiar","Kopiatzeko Notification hook bat"],
    lead: ["This one is for macOS. Merge it into ~/.claude/settings.json without removing what is there, then start a new session. On Linux, use notify-send as the command. Read any hook before you copy it, since it runs with your permissions. In Adar on macOS and Linux you do not need it.","Este es para macOS. Añádelo a ~/.claude/settings.json sin quitar lo que ya haya y empieza una sesión nueva. En Linux, usa notify-send como comando. Lee cualquier hook antes de copiarlo, porque se ejecuta con tus permisos. En Adar, en macOS y Linux, no te hace falta.","Hau macOSerako da. Gehitu ~/.claude/settings.json fitxategira lehendik dagoena kendu gabe, eta hasi saio berri bat. Linuxen, erabili notify-send komandoa. Irakurri edozein hook kopiatu aurretik, zure baimenekin exekutatzen baita. Adarren, macOS eta Linuxen, ez duzu behar."],
    faq: [
      [["Can I hear only when it needs me, and not when it finishes?","¿Puedo recibir el aviso solo cuando me necesita y no cuando termina?","Behar nauenean bakarrik jaso al dezaket abisua, eta ez amaitzean?"],
       ["In Claude Code, use a Notification hook and no Stop hook: Stop runs at the end of every turn. In Adar, the Agents switch covers both.","En Claude Code, usa un hook Notification y ningún hook Stop: Stop se ejecuta al final de cada turno. En Adar, el ajuste Agents incluye los dos.","Claude Coden, erabili Notification hook bat eta ez Stop hookik: Stop txanda bakoitzaren amaieran exekutatzen da. Adarren, Agents aukerak biak hartzen ditu."]],
      [["Which of my sessions is waiting?","¿Cuál de mis sesiones está esperando?","Nire saioetatik zein dago zain?"],
       ["In Adar, the robot on the tab bar lists them all, the ones that need you first. In iTerm2, its Claude Code integration shows the status of each session.","En Adar, el robot de la barra de pestañas las lista todas, primero las que te necesitan. En iTerm2, su integración con Claude Code muestra el estado de cada sesión.","Adarren, fitxa-barrako robotak guztiak zerrendatzen ditu, behar zaituztenak lehenik. iTerm2n, Claude Coderako integrazioak saio bakoitzaren egoera erakusten du."]],
    ],
  },
  parallel: {
    level: 'medium', file: 'renderer/src/actions/worktrees.tsx',
    cta: ["Run agents in Adar","Organiza tus agentes en Adar","Antolatu agenteak Adarren"],
    title: ["Try three independent tasks","Prueba tres tareas independientes","Probatu hiru zeregin independente"],
    lead: ["A third writer needs its own branch, folder and port. The sessions share Git objects, available credentials and any external database. Use separate test data. Approve only the intended test.","El tercer agente necesita rama, carpeta y puerto propios. Las sesiones comparten objetos Git, credenciales disponibles y posibles bases de datos externas. Separa los datos de prueba. Autoriza solo la prueba prevista.","Hirugarren agenteak bere adarra, karpeta eta ataka behar ditu. Saioek Git objektuak, kredentzial erabilgarriak eta kanpoko datu-baseak parteka ditzakete. Bereizi probetako datuak. Baimendu aurreikusitako proba soilik."],
    faq: [
      [["When should I use claude --worktree?","¿Cuándo conviene usar claude --worktree?","Noiz komeni da claude --worktree erabiltzea?"],
       ["For a new isolated session, run it once from the original project. In Adar you can pick the base and path yourself, open that tab and start Claude there without the flag. Combining both can create an extra worktree.","Para una sesión aislada nueva, ejecútalo una vez desde el proyecto original. En Adar puedes elegir base y ruta, abrir esa pestaña e iniciar Claude allí sin el parámetro. Combinar ambos métodos puede crear un worktree adicional.","Saio isolatu berri baterako, exekutatu behin jatorrizko proiektutik. Adarren oinarria eta bidea hautatu, fitxa ireki eta Claude bertan abia dezakezu aukerarik gabe. Biak konbinatzeak beste worktree bat sor dezake."]],
      [["Why does the second server report EADDRINUSE?","¿Por qué aparece EADDRINUSE al iniciar el segundo servidor?","Zergatik ageri da EADDRINUSE bigarren zerbitzarian?"],
       ["Folders do not isolate network ports. Pick a free port in the second server’s configuration and point its tests to that URL. Check the first server still serves its own branch.","Las carpetas no aíslan los puertos. Elige uno libre en la configuración del segundo servidor y dirige sus pruebas a esa URL. Verifica que el primero siga sirviendo su rama.","Karpetek ez dituzte atakak isolatzen. Aukeratu ataka libre bat bigarren zerbitzariaren konfigurazioan eta zuzendu probak URL horretara. Egiaztatu lehenak bere adarra zerbitzatzen jarraitzen duela."]],
    ],
  },
  aiReview: {
    level: 'medium', file: 'main/git/read/workReview.ts',
    cta: ["Review agent changes in Adar","Revisa el código del agente en Adar","Berrikusi agentearen kodea Adarren"],
    title: ["Would this patch pass your tests?","¿Detectarían el fallo tus pruebas?","Zure probek akatsa aurkituko lukete?"],
    lead: ["A weekend-only suite passes both versions. Add the Wednesday case to reveal the regression. Then inspect the practice branch for an unrelated debug flag. Check dependencies, lockfiles, scripts and configuration separately.","Si solo pruebas sábados, pasan ambas versiones. Añade el miércoles para detectar la regresión. Después busca en la rama de prueba una opción de depuración ajena al encargo. Revisa por separado dependencias, archivos de bloqueo, scripts y configuración.","Larunbatak bakarrik probatuta bi bertsioek gainditzen dituzte probak. Gehitu asteazkena atzerapausoa aurkitzeko. Ondoren bilatu eskatu gabeko arazketa-aukera proben adarrean. Aztertu mendekotasunak, blokeo-fitxategiak, scriptak eta konfigurazioa bereiz."],
    faq: [
      [["What if the agent changed the test too?","¿Y si el agente cambió también la prueba?","Eta agenteak proba ere aldatu badu?"],
       ["Compare assertions with the original requirement. Run the new test against the old implementation in a separate checkout. It should fail on the intended condition. A deleted assertion or a permissive mock can hide a regression.","Contrasta las aserciones con el requisito inicial. Ejecuta la prueba nueva sobre la implementación anterior en otra copia. Debe fallar por el motivo previsto. Una aserción eliminada o un mock permisivo pueden ocultar el error.","Alderatu egiaztapenak hasierako eskakizunarekin. Exekutatu proba berria aurreko kodearekin beste kopia batean. Aurreikusitako arrazoiagatik huts egin behar du. Kendutako egiaztapen batek edo mock malgu batek akatsa ezkuta dezake."]],
      [["Does the review include ignored .env files?","¿Incluye la revisión los archivos .env ignorados?","Berrikuspenean sartzen al dira ezikusitako .env fitxategiak?"],
       ["New ignored files are outside the ordinary snapshot. A previously tracked file can still appear. Check names locally before sharing the diff. If a credential was exposed, revoke it and replace it.","Los archivos nuevos ignorados quedan fuera de la captura normal. Uno que ya tenía seguimiento puede aparecer. Revisa los nombres localmente antes de compartir el diff. Si una credencial se ha expuesto, revócala y sustitúyela.","Ezikusitako fitxategi berriak ohiko argazkitik kanpo geratzen dira. Lehendik jarraitutako bat ager daiteke. Begiratu izenak lokalean diff-a partekatu aurretik. Kredentzial bat zabaldu bada, baliogabetu eta ordezkatu."]],
    ],
  },
  since: {
    level: 'advanced', file: 'renderer/src/actions/review.tsx',
    cta: ["Compare reviews in Adar","Compara revisiones en Adar","Alderatu berrikuspenak Adarren"],
    title: ["Which patch is actually new?","¿Qué parche es nuevo de verdad?","Zein adabaki da benetan berria?"],
    lead: ["After the rebase, the tax and currency patches have new IDs. The only new patch changes EUR to GBP. Comparing the tips also shows README.md from the new base. The simulation below compares the rebased series before and after the currency fix.","Tras el rebase, los parches de impuestos y moneda tienen otros identificadores. El único parche nuevo cambia EUR por GBP. Al comparar extremos también aparece README.md, que viene de la nueva base. La simulación parte del rebase ya hecho y compara la serie antes y después de corregir la moneda.","Rebasearen ostean, zerga eta moneta adabakiek beste identifikatzaile batzuk dituzte. Adabaki berri bakarrak EUR ordez GBP jartzen du. Muturrak alderatzean oinarri berriko README.md ere ageri da. Simulazioak rebasea egindako seriea alderatzen du moneta zuzendu aurretik eta ondoren."],
    faq: [
      [["Why is Since your review unavailable?","¿Por qué no puedo usar Since your review?","Zergatik ezin dut Since your review erabili?"],
       ["Adar offers one comparison alongside All changes. Read the label to see whether it uses a review, comment or last visit. If there is no usable baseline or it was the wrong point, open All changes and compare known IDs separately.","Adar ofrece una comparación junto a All changes. La etiqueta indica si parte de una revisión, un comentario o la última visita. Si falta una referencia válida o no corresponde a tu revisión, abre All changes y compara aparte los identificadores conocidos.","Adarrek konparazio bat eskaintzen du All changes aukeraren ondoan. Etiketak berrikuspena, iruzkina edo azken bisita adierazten du. Abiapuntu baliagarririk ez badago edo okerra bada, ireki All changes eta alderatu ezagunak diren identifikatzaileak bereiz."]],
      [["What does fatal: bad object mean after a force push?","¿Qué significa fatal: bad object tras un push forzado?","Zer esan nahi du fatal: bad object mezuak push behartuaren ondoren?"],
       ["Check the repository and full ID. Fetch the available PR refs. An old tip may no longer be reachable. Ask for the saved version or repeat the full review instead of guessing the old base.","Comprueba el repositorio y el identificador completo. Obtén primero las referencias disponibles de la PR. El extremo anterior puede haber dejado de estar accesible. Pide la versión guardada o repite la revisión completa si no puedes recuperarla.","Egiaztatu biltegia eta identifikatzaile osoa. Eskuratu PRaren erreferentzia erabilgarriak. Baliteke aurreko muturra eskuragarri ez egotea. Eskatu gordetako bertsioa edo errepikatu berrikuspen osoa."]],
    ],
  },
  cleanup: {
    level: 'medium', file: 'renderer/src/lib/cleanup.ts',
    cta: ["Inspect branches in Adar","Revisa tus ramas en Adar","Aztertu adarrak Adarren"],
    title: ["Why a squash disappears from --merged","¿Por qué puede faltar una rama con squash en --merged?","Zergatik ez da squash bat agertzen --merged zerrendan?"],
    lead: ["Both tips start at 212eae1. Squashing produced 11f73bd with the same files as e8072dc but without that commit as an ancestor. Git checks ancestry. Verify the merged PR’s target, head and any later commits before removing the local name.","Ambas ramas parten de 212eae1. El squash produjo 11f73bd con los mismos archivos que e8072dc, pero sin ese commit entre sus antecesores. Git comprueba la ascendencia. Verifica el destino, el último commit de la PR integrada y cualquier trabajo posterior antes de borrar el nombre local.","Bi adarrak 212eae1etik abiatzen dira. Squash bidez 11f73bd sortu zen, e8072dcren fitxategi berberekin baina hura arbaso izan gabe. Gitek arbasoak aztertzen ditu. Egiaztatu bateratutako PRaren helburua, azken commita eta ondorengo lana tokiko izena ezabatu aurretik."],
    faq: [
      [["What does “the branch is not fully merged” mean?","¿Qué significa «the branch is not fully merged»?","Zer esan nahi du «the branch is not fully merged» mezuak?"],
       ["Git checks the configured upstream or HEAD if there is none. Inspect the intended destination separately. Avoid forcing deletion when you cannot account for every unique commit.","Git comprueba la rama de seguimiento configurada o HEAD si falta. Examina aparte el destino previsto. Si no puedes explicar cada commit exclusivo, conserva la rama.","Gitek konfiguratutako jarraipen-adarra edo, halakorik ezean, HEAD begiratzen du. Aztertu nahi duzun helburua bereiz. Commit esklusibo guztiak argitu ezin badituzu, gorde adarra."]],
      [["Does deleting a local branch close a PR?","¿Borrar la rama local cierra la PR?","Tokiko adarra ezabatzeak PRa ixten du?"],
       ["Removing a local reference leaves the remote branch alone. Check open reviews and other worktrees before changing anything on the server.","Quitar una referencia local mantiene la rama del servidor. Comprueba las revisiones abiertas y los demás worktrees antes de cambiar nada en el remoto.","Tokiko erreferentzia kentzean zerbitzariko adarra mantentzen da. Egiaztatu irekitako berrikuspenak eta beste worktreeak urrunekoa aldatu aurretik."]],
    ],
  },
  inbox: {
    level: 'starter', file: 'renderer/src/components/pulls/ConnectDialog.tsx',
    cta: ["Open your review inbox in Adar","Organiza tus PR en Adar","Antolatu PRak Adarren"],
    title: ["Connect each service","Conecta cada servicio","Konektatu zerbitzu bakoitza"],
    lead: ["Choose the provider for each open repository in Settings → Accounts. Authorize the correct host and account, then open Pull Requests. Keep credentials out of Git URLs and screenshots.","En Settings → Accounts elige el proveedor de cada repositorio abierto. Autoriza la cuenta y el servidor correctos y abre Pull Requests. Mantén las credenciales fuera de las URL de Git y de las capturas.","Settings → Accounts atalean aukeratu irekitako biltegi bakoitzaren hornitzailea. Baimendu kontu eta zerbitzari zuzenak eta ireki Pull Requests. Ez jarri kredentzialik Git URLetan edo pantaila-argazkietan."],
    faq: [
      [["Why can I push but see no PRs?","¿Por qué puedo hacer push pero no veo las PR?","Zergatik egin dezaket push PRak ikusi gabe?"],
       ["SSH access can work independently of the provider API. Check the remote host, organization, account and API permissions. Compare one known open PR with the same account in the browser.","El acceso SSH puede funcionar independientemente de la API. Comprueba servidor, organización, cuenta y permisos de API. Contrasta una PR abierta conocida con la misma cuenta en el navegador.","SSH sarbideak APIaz aparte funtziona dezake. Egiaztatu zerbitzaria, erakundea, kontua eta API baimenak. Alderatu ezagutzen duzun PR ireki bat nabigatzailean kontu berarekin."]],
      [["What if the provider returns 401 or 403?","¿Y si el proveedor devuelve 401 o 403?","Eta hornitzaileak 401 edo 403 itzultzen badu?"],
       ["For 401 check sign-in and token expiry. For 403 check project access, scopes and organization restrictions. Reconnect with the minimum permissions for your task.","Ante un 401 comprueba la sesión y la caducidad del token. Ante un 403 revisa el acceso al proyecto, los permisos y las restricciones de la organización. Reconecta con los permisos mínimos para tu tarea.","401 bada, begiratu saioa eta tokenaren iraungipena. 403 bada, begiratu proiekturako sarbidea, baimenak eta erakundearen mugak. Konektatu berriro behar diren gutxieneko baimenekin."]],
    ],
  },
  partial: {
    level: 'medium', file: 'shared/patch.ts',
    cta: ["Stage selected lines in Adar","Prepara líneas sueltas en Adar","Prestatu lerro solteak Adarren"],
    title: ["Build a commit without the log","Prepara el commit sin el registro","Prestatu commita erregistrorik gabe"],
    lead: ["Select the two lines that correct the minimum stay. The preview reconstructs the staged file. The working copy always retains the log until you edit it.","Marca las dos líneas que corrigen la estancia mínima. La vista previa reconstruye el archivo preparado. La copia de trabajo conserva el registro hasta que lo edites.","Markatu gutxieneko egonaldia zuzentzen duten bi lerroak. Aurrebistak prestatutako fitxategia erakusten du. Laneko kopiak erregistroa mantentzen du editatu arte."],
    faq: [
      [["What if “Sorry, cannot split this hunk” appears?","¿Qué hago si aparece «Sorry, cannot split this hunk»?","Zer egin «Sorry, cannot split this hunk» agertzen bada?"],
       ["Choose `e` in `git add -p`. To exclude an addition, remove its entire + line from the patch. To keep an original line, replace its leading minus sign with one space. Preserve context and save. Check `git diff --cached` before committing.","Pulsa `e` en `git add -p`. Para excluir una adición borra del parche la línea completa con +. Para conservar una línea original sustituye su signo menos inicial por un espacio. Mantén el contexto y guarda. Revisa `git diff --cached` antes del commit.","Hautatu `e` `git add -p` aukeran. Gehitutakoa baztertzeko kendu + lerro osoa adabakitik. Jatorrizko lerroa gordetzeko aldatu hasierako minus ikurra zuriune batera. Mantendu testuingurua eta gorde. Begiratu `git diff --cached` commita egin aurretik."]],
      [["Why does Git say “No changes” for a new file?","¿Por qué Git dice «No changes» con un archivo nuevo?","Zergatik dio Gitek «No changes» fitxategi berri batekin?"],
       ["Check for ?? in short status. For a new file you intend to track, `git add -N -- path` records intent in the index. Replace path and retry patch selection. Check ignored and sensitive files first.","Busca ?? en el estado breve. Para un archivo nuevo que quieras seguir, `git add -N -- ruta` registra la intención en el índice. Sustituye la ruta y repite la selección. Comprueba antes si es un archivo ignorado o sensible.","Bilatu ?? egoera laburrean. Jarraitu nahi duzun fitxategi berri baterako `git add -N -- bidea` komandoak asmoa indizean gordetzen du. Ordeztu bidea eta hautatu berriro. Begiratu lehenik ezikusitako edo isilpeko fitxategia den."]],
    ],
  },
  undo: {
    level: 'medium', file: 'renderer/src/actions/git.tsx',
    cta: ["Undo with the graph in Adar","Deshaz commits con el grafo de Adar","Desegin commitak Adarreko grafotik"],
    title: ["Which action fits your commit?","¿Qué opción encaja con tu commit?","Zein aukera dagokio zure commitari?"],
    lead: ["In Adar, open Reset on the parent for Soft or Mixed, Revert on the commit itself, or edit the last message with Amend. Choose just one action. A revert changes the files too. If you also need an editable copy, keep a separate branch at the original tip first.","En Adar abre Reset sobre el padre para Soft o Mixed, Revert sobre el propio commit o edita el último mensaje con Amend. Elige una sola acción. Revert también cambia los archivos. Si quieres una copia editable, conserva antes otra rama en el extremo original.","Adarren ireki Reset gurasoan Soft edo Mixed egiteko, Revert commit berean edo editatu azken mezua Amend erabiliz. Hautatu ekintza bakarra. Revert aukerak fitxategiak ere aldatzen ditu. Kopia editagarria behar baduzu, gorde lehenik beste adar bat jatorrizko muturrean."],
    faq: [
      [["What if I committed on the wrong branch?","¿Y si hice el commit en la rama equivocada?","Eta commit bat adar okerrean egin badut?"],
       ["Keep a new branch at the current tip first. Verify the commit is reachable there. On the mistaken branch use the local or shared procedure as appropriate. To move it to an existing branch, inspect dependencies before cherry-picking the saved commit.","Crea primero otra rama en el extremo actual y verifica que contiene el commit. En la rama equivocada aplica el procedimiento local o compartido según corresponda. Para trasladarlo a una rama existente revisa sus dependencias antes de hacer cherry-pick del commit guardado.","Sortu beste adar bat uneko muturrean eta egiaztatu commita duela. Okerreko adarrean erabili tokiko edo partekatutako prozedura. Lehendik dagoen adar batera eramateko aztertu mendekotasunak gordetako commitari cherry-pick egin aurretik."]],
      [["Why does revert ask for a mainline parent?","¿Por qué Revert me pide elegir un padre?","Zergatik eskatzen du Revert aukerak guraso bat?"],
       ["A merge has multiple parents. Inspect the graph and select the parent whose side should remain. `-m 1` is only correct when that is the first parent. A later merge may skip changes already in the ancestry. Test on a separate branch first.","Un merge tiene varios padres. Mira el grafo y elige el padre cuya línea quieres conservar. `-m 1` solo sirve si es el primero. Un merge posterior puede omitir cambios que ya forman parte del historial. Pruébalo primero en otra rama.","Merge batek hainbat guraso ditu. Begiratu grafikoa eta hautatu mantendu nahi duzun lerroko gurasoa. `-m 1` egokia da lehena bada soilik. Ondorengo merge batek historian dauden aldaketak salta ditzake. Probatu beste adar batean lehenik."]],
    ],
  },
  conflicts: {
    level: 'medium', file: 'renderer/src/actions/git.tsx',
    cta: ["Resolve conflicts in Adar","Resuelve conflictos en Adar","Ebatzi gatazkak Adarren"],
    title: ["Keep both booking rules","Conserva las dos reglas de reserva","Gorde bi erreserba-arauak"],
    lead: ["Compare A, B and your result. The minimum is two ordinary nights or three on holidays. In the practice clone, inspect the conflict, then abort the example before trying a real resolution.","Compara A, B y tu resultado. El mínimo son dos noches ordinarias o tres en festivo. En el clon de prueba inspecciona el conflicto y cancela el ejemplo antes de probar una resolución real.","Alderatu A, B eta zure emaitza. Gutxienekoa bi gau arrunt edo hiru jaiegunetan da. Probako klonean aztertu gatazka eta bertan behera utzi adibidea benetako ebazpena saiatu aurretik."],
    faq: [
      [["Why are ours and theirs reversed during rebase?","¿Por qué se invierten ours y theirs en un rebase?","Zergatik trukatzen dira ours eta theirs rebasean?"],
       ["During a merge, ours is normally your current branch. During a rebase, ours is the new base plus already replayed commits. Theirs is the commit being replayed. Compare both expressions before choosing.","En un merge, ours suele ser tu rama actual. En un rebase es la nueva base con los commits ya reaplicados. Theirs es el commit que Git está volviendo a aplicar. Compara ambas expresiones antes de elegir.","Merge batean ours uneko adarra izan ohi da. Rebase batean oinarri berria da, berriro aplikatutako commitekin. Theirs Gitek une horretan aplikatzen duen commita da. Alderatu bi adierazpenak aukeratu aurretik."]],
      [["Why does Git still report unmerged files?","¿Por qué sigue apareciendo «unmerged files»?","Zergatik jarraitzen du «unmerged files» agertzen?"],
       ["Editing conflict markers does not update the index. Review the saved file, stage its path and list unresolved paths again. Check the staged diff and run tests before continuing.","Editar los marcadores no actualiza el índice. Revisa el archivo guardado, prepara esa ruta y vuelve a listar los conflictos. Revisa el diff preparado y ejecuta las pruebas antes de continuar.","Markak editatzeak ez du indizea eguneratzen. Egiaztatu gordetako fitxategia, prestatu bidea eta zerrendatu berriro gatazkak. Berrikusi prestatutako diff-a eta exekutatu probak jarraitu aurretik."]],
    ],
  },
  history: {
    level: 'advanced', file: 'main/git/read/history.ts',
    cta: ["Find a commit in Adar","Busca el commit en Adar","Bilatu commita Adarren"],
    title: ["Find the first broken version","Encuentra la primera versión con el fallo","Aurkitu huts egiten duen lehen bertsioa"],
    lead: ["Filter sample changes by text. Then use bisect in the clean practice clone. This test assumes a single transition from good to bad and checks a literal value. In a real project reproduce the failing behavior with a reliable test.","Filtra los cambios de ejemplo por texto. Después usa bisect en el clon de práctica limpio. Esta prueba supone una única transición de correcto a incorrecto y comprueba un valor literal. En tu proyecto reproduce el fallo con una prueba fiable.","Iragazi adibideko aldaketak testuaren arabera. Ondoren erabili bisect praktiketako klon garbian. Proba honek aldaketa bakarra suposatzen du ondotik gaizkira eta balio literala egiaztatzen du. Zure proiektuan errepikatu akatsa proba fidagarri batekin."],
    faq: [
      [["What if Git reports “bad revision”?","¿Qué hago si Git muestra «bad revision»?","Zer egin Gitek «bad revision» erakusten badu?"],
       ["Check the branch, tags and depth of the clone. Fetch missing history from the correct remote. The two example tags exist only in the practice repository.","Comprueba rama, etiquetas y profundidad del clon. Trae el historial que falte del remoto correcto. Las dos etiquetas del ejemplo solo existen en el repositorio de práctica.","Begiratu adarra, etiketak eta klonaren sakonera. Ekarri falta den historia urruneko egokitik. Adibideko bi etiketak praktiketako biltegian bakarrik daude."]],
      [["Can I skip a commit that does not build?","¿Puedo saltarme un commit que no compila?","Konpilatzen ez den commita salta dezaket?"],
       ["Use `git bisect skip` during a manual search. If the skipped commits surround the regression Git can return several candidates. Report that uncertainty and inspect them separately.","Usa `git bisect skip` en una búsqueda manual. Si omites commits cercanos al fallo, Git puede devolver varios candidatos. Indica esa incertidumbre y revísalos por separado.","Erabili `git bisect skip` eskuzko bilaketan. Hutsegitetik gertuko commitak saltatuz gero, Gitek hautagai batzuk itzul ditzake. Adierazi zalantza hori eta aztertu banan-banan."]],
    ],
  },
  worktrees: {
    level: 'starter', file: 'main/git/write/worktrees.ts',
    cta: ["Open two worktrees in Adar","Abre dos worktrees en Adar","Ireki bi worktree Adarren"],
    title: ["When do I need another folder?","¿Cuándo necesito otra carpeta?","Noiz behar dut beste karpeta bat?"],
    lead: ["Use a worktree for concurrent branches, a stash to pause briefly in one folder, or a clone for independent Git configuration and refs. Worktrees share branches, objects and usually configuration. They have separate files, HEAD and index.","Usa un worktree para ramas simultáneas, stash para una pausa breve en la misma carpeta o un clon para tener referencias y configuración independientes. Los worktrees comparten ramas, objetos y normalmente configuración. Cada uno tiene archivos, HEAD e índice propios.","Erabili worktree bat aldi bereko adarretarako, stash eten labur baterako karpeta berean edo klon bat erreferentzia eta konfigurazio independenteetarako. Worktreeek adarrak, objektuak eta normalean konfigurazioa partekatzen dituzte. Bakoitzak bere fitxategiak, HEAD eta indizea ditu."],
    faq: [
      [["What does “already used by worktree” mean?","¿Qué significa «already used by worktree»?","Zer esan nahi du «already used by worktree» mezuak?"],
       ["Find the path with `git worktree list`. Reopen that folder or create a different branch from the desired commit. Give each writing agent a separate branch, even for the same feature.","Localiza la ruta con `git worktree list`. Reabre esa carpeta o crea una rama distinta desde el commit deseado. Da a cada agente que vaya a escribir su propia rama, incluso en la misma funcionalidad.","Bilatu bidea `git worktree list` erabiliz. Ireki karpeta hori edo sortu beste adar bat nahi duzun commitetik. Eman idatziko duen agente bakoitzari bere adarra, eginbide bera bada ere."]],
      [["Why are .env and node_modules missing?","¿Por qué faltan .env y node_modules?","Zergatik falta dira .env eta node_modules?"],
       ["Git checks out tracked files. Install dependencies from the lockfile after reviewing project scripts. Configure local variables from the project template and choose separate ports and test databases.","Git extrae los archivos con seguimiento. Revisa los scripts del proyecto e instala las dependencias desde el archivo de bloqueo. Configura las variables locales con la plantilla del proyecto y separa puertos y bases de datos de prueba.","Gitek jarraitutako fitxategiak ateratzen ditu. Berrikusi proiektuko scriptak eta instalatu mendekotasunak blokeo-fitxategitik. Konfiguratu tokiko aldagaiak txantiloitik eta bereizi atakak eta probetako datu-baseak."]],
      [["I moved or deleted a worktree by hand. What now?","He movido o borrado la carpeta a mano. ¿Cómo lo arreglo?","Karpeta eskuz mugitu edo ezabatu dut. Nola konpondu?"],
       ["For a moved directory, run `git worktree repair` from the main checkout with the new path. For a missing one reconnect any external disk first. Preview obsolete records with `git worktree prune --dry-run -v`. Pruning cannot restore files.","Si la moviste, ejecuta `git worktree repair` con la ruta nueva desde la copia principal. Si falta, reconecta antes cualquier disco externo. Consulta los registros obsoletos con `git worktree prune --dry-run -v`. La limpieza no recupera archivos.","Mugitu baduzu, exekutatu `git worktree repair` bide berriarekin kopia nagusitik. Falta bada, konektatu kanpoko diskoa lehenik. Aurreikusi erregistro zaharrak `git worktree prune --dry-run -v` erabiliz. Garbitzeak ez ditu fitxategiak berreskuratzen."]],
      [["How do I transfer unfinished changes?","¿Cómo llevo los cambios sin commit a otro worktree?","Nola eraman commitik gabeko aldaketak beste worktree batera?"],
       ["Make a temporary commit of the intended files on a private branch. In the target folder cherry-pick its ID, verify the diff and run tests. Keep the source branch until the transfer is verified.","Haz un commit temporal con los archivos deseados en una rama privada. En la carpeta de destino aplica ese identificador con cherry-pick, comprueba el diff y ejecuta las pruebas. Conserva la rama original hasta verificar el traslado.","Egin behin-behineko commit bat nahi dituzun fitxategiekin adar pribatuan. Helburuko karpetan aplikatu identifikatzailea cherry-pick bidez, begiratu diff-a eta probatu. Mantendu jatorrizko adarra lekualdaketa egiaztatu arte."]],
      [["How do I combine two worktrees?","¿Cómo integro el trabajo de dos worktrees?","Nola bateratu bi worktreetako lana?"],
       ["Commit each branch, then merge the branches one at a time into a clean integration branch. Run the combined tests before merging the PR. Remove a folder only after checking for local edits and ignored files.","Haz commit en cada rama e intégralas una a una en una rama de integración limpia. Ejecuta las pruebas conjuntas antes de fusionar la PR. Antes de quitar una carpeta revisa las ediciones locales y los archivos ignorados.","Egin commita adar bakoitzean eta bateratu banan-banan integrazio-adar garbi batean. Exekutatu proba bateratuak PRa bateratu aurretik. Karpeta kendu aurretik begiratu tokiko aldaketak eta ezikusitako fitxategiak."]],
    ],
  },
  agents: {
    level: 'starter', file: 'main/terminal/manager.ts',
    cta: ["Run your terminals in Adar","Abre tus terminales en Adar","Ireki terminalak Adarren"],
    title: ["Check your local tools","Comprueba tus herramientas locales","Egiaztatu tokiko tresnak"],
    lead: ["Run the version check for the agent you installed. A version number confirms the binary is available. Sign-in, permissions and the current project still need to be checked separately.","Ejecuta la consulta de versión del agente instalado. Ver el número de versión confirma que el programa está disponible. Comprueba aparte la sesión, los permisos y el proyecto actual.","Kontsultatu instalatutako agentearen bertsioa. Bertsio-zenbakiak programa erabilgarri dagoela baieztatzen du. Egiaztatu saioa, baimenak eta uneko proiektua bereiz."],
    faq: [
      [["Why do I get “command not found”?","¿Por qué aparece «command not found»?","Zergatik ageri da «command not found»?"],
       ["Check the CLI is installed for your user and available on the PATH of your login shell. Open a new terminal after configuring it. On Windows check whether your installation is native or inside WSL.","Comprueba que instalaste la CLI para tu usuario y que está en el PATH de tu shell de inicio. Abre otra terminal tras configurarla. En Windows distingue una instalación nativa de una dentro de WSL.","Egiaztatu CLIa zure erabiltzailearentzat instalatuta eta saio-hasierako shellaren PATH bidean dagoela. Ireki beste terminal bat konfiguratu ondoren. Windowsen bereizi jatorrizko instalazioa eta WSL barrukoa."]],
      [["Does a finished indicator mean the tests passed?","¿Un indicador de tarea terminada implica que pasaron las pruebas?","Amaierako adierazleak probak gainditu direla esan nahi du?"],
       ["Check the terminal output, test exit status and diff. A signal can indicate that the turn ended or needs input. It cannot certify the change.","Comprueba la salida, el estado de las pruebas y el diff. Una señal puede indicar que terminó el turno o que hace falta intervenir. No valida el cambio.","Egiaztatu irteera, proben egoera eta diff-a. Seinaleak txanda amaitu dela edo esku hartu behar dela adieraz dezake. Ez du aldaketa baliozkotzen."]],
    ],
  },
  recovery: {
    level: 'medium', file: 'renderer/src/actions/reflog.tsx',
    cta: ["Find lost commits in Adar","Recupera commits en Adar","Berreskuratu commitak Adarren"],
    title: ["How do I verify a recovered commit?","¿Cómo compruebo el commit recuperado?","Nola egiaztatu berreskuratutako commita?"],
    lead: ["The sample ID 437a873 belongs to the screenshot. Replace it with your own ID. Compare the patch, parent and date before creating a branch. Check that the branch points to the same full ID before restoring anything else.","El identificador 437a873 corresponde a la captura. Sustitúyelo por el tuyo. Compara el parche, el padre y la fecha antes de crear la rama. Comprueba que apunta al mismo identificador completo antes de restaurar nada más.","437a873 pantaila-argazkiko identifikatzailea da. Ordeztu zurearekin. Alderatu adabakia, gurasoa eta data adarra sortu aurretik. Begiratu identifikatzaile oso bera duen ezer gehiago leheneratu aurretik."],
    faq: [
      [["Why is the reflog empty in a new clone?","¿Por qué está vacío el reflog en un clon nuevo?","Zergatik dago refloga hutsik klon berri batean?"],
       ["Reflogs are local. Look in the original clone and the worktree that ran the operation. Check a teammate’s existing branch or backup if the object is missing locally.","Los reflogs son locales. Busca en el clon original y en el worktree donde realizaste la operación. Si falta el objeto, comprueba si otro miembro del equipo conserva una rama o una copia.","Reflogak tokikoak dira. Bilatu jatorrizko klonean eta eragiketa egin zenuen worktreean. Objektua falta bada, begiratu taldekide batek adar bat edo kopia bat duen."]],
      [["What if “unknown revision” appears?","¿Y si aparece «unknown revision»?","Eta «unknown revision» agertzen bada?"],
       ["Verify the full ID in the original clone. Check other refs and backups. If Git has pruned the object, the local reflog alone cannot recreate it. Avoid running cleanup during recovery.","Verifica el identificador completo en el clon original. Comprueba otras referencias y copias. Si Git ya eliminó el objeto, el reflog por sí solo no puede reconstruirlo. Evita las limpiezas durante la recuperación.","Egiaztatu identifikatzaile osoa jatorrizko klonean. Begiratu beste erreferentzia eta kopiak. Gitek objektua kendu badu, reflogak bakarrik ezin du berreraiki. Saihestu garbiketak berreskuratzean."]],
    ],
  },
};

export const version = '0.34.2';
export const gitVersion = '2.54.0';

export function field(page: Topic, lang: Locale) {
  const { level, file, cta, title, lead, faq } = topics[page];
  const i = { en: 0, es: 1, eu: 2 }[lang];
  return {
    level: words(lang)(level), cta: cta[i], title: title[i], lead: lead[i],
    source: REPO_URL + '/blob/v' + version + '/src/' + file,
    report: REPO_URL + '/issues/new?title=' + encodeURIComponent('[' + lang + '] ' + title[i]),
    questions: faq.map(([q, a]) => [q[i], a[i]] as [string, string]),
  };
}
