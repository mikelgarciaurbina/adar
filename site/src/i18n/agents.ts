// Only what Adar already does. Strings may contain trusted inline HTML (set:html); the app's own words stay English.
import type { Locale } from './config';

const en = {
  meta: {
    title: 'Terminal for Claude Code and Codex, with Git review | Adar',
    description: 'Run Claude Code, Codex, Gemini CLI or Grok in Adar’s terminal. Know when an agent needs you, review its work before the pull request and fix the small things yourself.',
    ogTitle: 'Run your agents here. Review what they write.',
    ogDescription: 'A terminal in every project, a dot that says when an agent needs you, and an editor for the line you would rather fix yourself.',
  },
  hero: {
    title: 'Run your agents here. Review what they write.',
    lede: 'Every project’s tab in Adar has a terminal. Start Claude Code, Codex, Gemini CLI or Grok there, see when it needs you, and go through its changes before there is a pull request.',
    howItWorks: 'How it works',
  },
  shot: {
    alt: 'Adar’s Terminal view on a demo repository: Claude Code waits for an answer in one pane, a shell runs beside it, and a second tab runs Codex.',
    bar: 'storefront — Terminal',
  },
  run: {
    title: 'Run them',
    text: 'One agent or several, each in your own shell and next to the code it changes.',
    items: [
      ['Start it where the code is', 'Switch a project’s tab to <i>Terminal</i>, or keep it below the graph with the button beside it. Your shell starts in it, and a button turns it into Claude Code, Codex, Gemini CLI or Grok, whichever you have installed. It all runs in your own login shell, in the repository’s folder, with the accounts you are already signed in to.', 'Terminal ⌘E'],
      ['Know when it needs you', 'A dot on the tab says that an agent you are not watching has finished, or is waiting for your answer. A notification tells you when it stops to ask or is done, and a click on it takes you to that terminal. On macOS and Linux, the default Claude Code launcher and an up-to-date Codex can report both.', 'Needs you'],
      ['Run as many as you need', 'Split a terminal into panes or open more tabs: one agent building, another testing, your own shell beside them. Give each agent a worktree of its own and each gets its tab, side by side in the project’s group.', 'Split Right ⌘D'],
      ['Hand it a screenshot', 'Drop a picture or any file on a terminal and its path is typed there for the agent to read. Adar uploads nothing: it is the file on your disk.', 'Drag & drop'],
    ],
    alt: 'A terminal in Adar after three commands. The second one, npm run lint, failed: it is marked in red, with the 1.2 seconds it took and a button to copy its output.',
    bar: 'storefront — zsh',
    caption: 'In zsh, <code>⌘↑</code> and <code>⌘↓</code> go from one command to another. Each says how long it took, in red if it failed, and its output is ready to copy.',
  },
  reminders: {
    title: 'A reminder for tomorrow, in plain sight.',
    text: 'Tell Claude Code “tomorrow at nine, run the tests again” and it sets a reminder inside that session. It lives in that terminal: close it and it does not run, so Adar marks the terminal that holds one and asks first. Quit Adar and, on macOS and Linux, it comes back with its conversation when you open it again, unless its time has passed.',
    ticks: [
      'A clock on the terminal’s tab, which says the day and the time',
      'A question before you close it or quit Adar',
      'It comes back if you resume that session in time: <code>claude --resume</code>',
      'When it runs, the dot and a notification tell you, as for any prompt',
    ],
    note: 'The same for a task that repeats (<code>/loop</code>). Adar hears of them from Claude Code itself, on macOS and Linux, and only shows them: running one is Claude Code’s job, with the computer on at its time.',
  },
  read: {
    title: 'Check their work',
    text: 'What an agent writes is still a branch. Look at it before anyone else does.',
    items: [
      ['Read what it wrote', '⌘-click a path the agent printed. A plan in Markdown opens as it will look and follows the file while it is being written, a picture shows over its link, a file of code opens at the line it names, and a web address opens beside the terminal.', '⌘-click'],
      ['Ask about a line', 'The files your agent changed wait in a card over its terminal until you commit them, on macOS and Linux. Open one to read the diff, click a line and write your question: it goes to the agent’s prompt with the file and the line, and you send it. If all is well, commit from the same card.', '2 files'],
      ['Review before the pull request', 'Choose <i>Review its work</i> on the worktree to compare it with the base branch, including uncommitted changes. Leave notes on individual lines and copy them into the agent’s chat. Next time you can review just the changes made since.', 'Review'],
      ['Fix the small thing yourself', 'A wrong word, a <code>.env</code> the agent will not touch, one line not worth another prompt: <i>Edit</i> on a change, or ⌘-click on a path, opens the file in Adar’s own editor. Save, and it is among your changes, ready to commit.', 'Files ⇧⌘E'],
    ],
  },
  review: {
    alt: 'Claude Code in Adar’s terminal and, over its corner, the card with the files still to commit: the diff of src/card/charge.ts with one line chosen and a question about it being written.',
    bar: 'payments — Terminal',
    caption: 'The question goes to the agent with <code>src/card/charge.ts:15</code> in front, so it knows which line you mean.',
  },
  editor: {
    title: 'An editor for the small fix, and nothing more.',
    text: 'Your agent writes the code, and your IDE is still there for the long sessions. Adar’s editor is for the two minutes in between: the line you would rather change than explain.',
    alt: 'Adar after a ⌘-click on a path in the terminal: the file is open at that line, with the agent’s changes marked beside the line numbers, the repository’s files on the left and the terminals below.',
    bar: 'storefront — src/lib/rates.ts',
    caption: 'A ⌘-click on <code>src/lib/rates.ts</code> in the terminal opens the file, at its line when the path gives one.',
    items: [
      ['Simple on purpose', 'Syntax colours, find and replace, several cursors and undo. No autocomplete, no language server, no extensions: nothing to set up, and nothing to keep up to date.'],
      ['It knows an agent is writing too', 'If the file changes on disk while it is open, the text follows it. If you had changes of your own, Adar tells you before anything is written over.'],
      ['Every file of the repository', 'The tree lists what Git ignores as well, so the <code>.env</code> your agent will not open is one click away. Find any file by name with ⌘P.'],
      ['Edit, save, commit', 'What you save shows at once among your changes, and the marks beside the line numbers say which lines are new. Stage and commit when it is right.'],
    ],
  },
  ship: {
    title: 'Take it to main',
    text: 'Once there is a pull request, the rest of the team comes in.',
    items: [
      ['Review the pull request', 'Open the pull request in Adar to see each file’s diff and comment threads. Mark files as viewed and send your review to the hosting service. Use <i>Since your review</i> to see what changed after your feedback.', 'Since your review'],
      ['Know when to look', '<i>Pull Requests</i> lists the pull requests waiting for you, the ones you follow and yours, across every open repository. A blue dot marks what changed since you looked, and a notification tells you while you’re doing something else.', 'Pull Requests ⇧⌘R'],
      ['Merge, tidy up, take back', 'Once the pull request is merged, you can remove its branch and worktree together. If an agent reset or force-pushed what it shouldn’t have, Adar finds the lost commits in the reflog, and Undo takes back the last git action.', 'Recover Lost Commits…'],
    ],
  },
  inbox: {
    alt: 'Adar’s pull request inbox: one waiting for review, one followed with a new reply, two of the user’s own, one approved and ready to merge.',
    bar: 'Pull requests — every open repository',
    caption: 'Everything waiting for you, in one place. The blue dot is what changed since you looked.',
  },
  yours: {
    mobile: 'Answer them from your phone',
    title: 'You keep the keys.',
    text: 'Adar drives the git already on your machine, with the credentials you already use. It has no account, no servers and no telemetry, and talks to GitHub, GitLab, Bitbucket or Azure DevOps only when you turn pull requests on.',
    ticks: [
      'Your git and SSH keys',
      'GitHub, GitHub Enterprise, GitLab, Bitbucket, Azure DevOps',
      'Every agent tool: nothing to install in them',
      'Free and open source · MIT',
    ],
  },
  cta: {
    title: 'Try it with your agents.',
    text: 'Free, open source, and on the git you already have.',
    download: 'Download Adar',
  },
  legal: 'Claude Code is a product of Anthropic and Codex a product of OpenAI. Adar is an independent open-source project, not affiliated with either.',
};

type AgentsCopy = typeof en;

const es: AgentsCopy = {
  meta: {
    title: 'Terminal para Claude Code y Codex, con revisión en Git | Adar',
    description: 'Lanza Claude Code, Codex, Gemini CLI o Grok en la terminal de Adar. Sabe cuándo te necesitan, revisa su trabajo antes del pull request y arregla tú lo pequeño.',
    ogTitle: 'Lanza aquí tus agentes. Revisa lo que escriben.',
    ogDescription: 'Una terminal en cada proyecto, un punto que avisa cuando un agente te necesita y un editor para la línea que prefieres arreglar tú.',
  },
  hero: {
    title: 'Lanza aquí tus agentes. Revisa lo que escriben.',
    lede: 'En Adar, la pestaña de cada proyecto tiene una terminal. Lanza ahí Claude Code, Codex, Gemini CLI o Grok, mira cuándo te necesita y repasa sus cambios antes de que haya un pull request.',
    howItWorks: 'Cómo funciona',
  },
  shot: {
    alt: 'La vista Terminal de Adar en un repositorio de ejemplo: Claude Code espera una respuesta en un panel, hay un shell al lado y Codex trabaja en otra pestaña.',
    bar: 'storefront — Terminal',
  },
  run: {
    title: 'Lánzalos',
    text: 'Uno o varios agentes, cada uno en tu propio shell y junto al código que cambia.',
    items: [
      ['Lánzalo donde está el código', 'Cambia la pestaña del proyecto a <i lang="en">Terminal</i>, o déjala debajo del grafo con el botón de al lado. Se abre con tu shell, y un botón la convierte en Claude Code, Codex, Gemini CLI o Grok, según lo que tengas instalado. Todo se ejecuta en tu propio shell de inicio de sesión, en la carpeta del repositorio y con las cuentas en las que ya has iniciado sesión.', 'Terminal ⌘E'],
      ['Sabe cuándo te necesita', 'Un punto en la pestaña dice que un agente que no estás viendo ha terminado o espera tu respuesta. Una notificación te avisa cuando se para a preguntar o cuando acaba, y al hacer clic en ella vas a esa terminal. En macOS y Linux, el lanzador predeterminado de Claude Code y un Codex actualizado pueden informar de ambas cosas.', 'Needs you'],
      ['Lanza los que necesites', 'Divide una terminal en paneles o abre más pestañas: un agente construyendo, otro probando y tu shell al lado. Dale a cada agente su propio worktree y cada uno tendrá su pestaña, una junto a otra en el grupo del proyecto.', 'Split Right ⌘D'],
      ['Pásale una captura', 'Suelta una imagen o cualquier archivo sobre una terminal y se escribe su ruta para que el agente lo lea. Adar no sube nada: es el archivo de tu disco.', 'Drag & drop'],
    ],
    alt: 'Una terminal de Adar tras tres comandos. El segundo, npm run lint, ha fallado: está marcado en rojo, con los 1,2 segundos que tardó y un botón para copiar su salida.',
    bar: 'storefront — zsh',
    caption: 'En zsh, <code>⌘↑</code> y <code>⌘↓</code> van de un comando a otro. Cada uno dice cuánto tardó, en rojo si falló, y su salida está lista para copiar.',
  },
  reminders: {
    title: 'Un recordatorio para mañana, a la vista.',
    text: 'Dile a Claude Code «mañana a las nueve, vuelve a pasar los tests» y crea un recordatorio dentro de esa sesión. Vive en esa terminal: si la cierras, no se ejecuta, así que Adar marca la terminal que tiene uno y pregunta antes. Si sales de Adar, en macOS y Linux vuelve con su conversación al abrirlo otra vez, salvo que ya haya pasado su hora.',
    ticks: [
      'Un reloj en la pestaña de la terminal, que dice el día y la hora',
      'Una pregunta antes de cerrarla o de salir de Adar',
      'Vuelve si reanudas esa sesión a tiempo: <code>claude --resume</code>',
      'Cuando se ejecuta, el punto y una notificación te avisan, como con cualquier prompt',
    ],
    note: 'Lo mismo con una tarea que se repite (<code>/loop</code>). Adar se entera por el propio Claude Code, en macOS y Linux, y solo lo muestra: ejecutarlo es cosa de Claude Code, con el equipo encendido a esa hora.',
  },
  read: {
    title: 'Revisa su trabajo',
    text: 'Lo que escribe un agente sigue siendo una rama. Míralo antes que nadie.',
    items: [
      ['Lee lo que ha escrito', 'Haz ⌘-clic sobre una ruta que haya impreso el agente. Un plan en Markdown se abre con formato y sigue al archivo mientras se escribe, una imagen se muestra sobre su enlace, un archivo de código se abre en la línea que indica y una dirección web se abre junto a la terminal.', '⌘-click'],
      ['Pregunta por una línea', 'Los archivos que ha cambiado tu agente esperan en una tarjeta sobre su terminal hasta que haces el commit, en macOS y Linux. Abre uno para leer el diff, haz clic en una línea y escribe tu pregunta: llega al prompt del agente con el archivo y la línea, y la envías tú. Si todo está bien, haz el commit desde la misma tarjeta.', '2 files'],
      ['Revisa antes de abrir un pull request', 'Selecciona <i lang="en">Review its work</i> en el worktree para comparar su trabajo con la rama base, incluidos los cambios pendientes de commit. Deja notas por línea y cópialas juntas en su chat. En la siguiente revisión puedes centrarte en lo que ha cambiado desde entonces.', 'Review'],
      ['Arregla tú lo pequeño', 'Una palabra mal puesta, un <code>.env</code> que el agente no quiere tocar, una línea que no merece otro prompt: <i lang="en">Edit</i> sobre un cambio, o ⌘-clic sobre una ruta, abre el archivo en el editor de Adar. Guarda y ya está entre tus cambios, listo para el commit.', 'Files ⇧⌘E'],
    ],
  },
  review: {
    alt: 'Claude Code en la terminal de Adar y, sobre su esquina, la tarjeta con los archivos sin commit: el diff de src/card/charge.ts con una línea elegida y una pregunta a medio escribir.',
    bar: 'payments — Terminal',
    caption: 'La pregunta le llega al agente con <code>src/card/charge.ts:15</code> delante, así sabe de qué línea hablas.',
  },
  editor: {
    title: 'Un editor para el arreglo pequeño, y nada más.',
    text: 'Tu agente escribe el código y tu IDE sigue ahí para las sesiones largas. El editor de Adar es para los dos minutos de en medio: la línea que prefieres cambiar antes que explicar.',
    alt: 'Adar tras un ⌘-clic sobre una ruta en la terminal: el archivo abierto en esa línea, con los cambios del agente marcados junto a los números de línea, los archivos del repositorio a la izquierda y las terminales debajo.',
    bar: 'storefront — src/lib/rates.ts',
    caption: 'Un ⌘-clic sobre <code>src/lib/rates.ts</code> en la terminal abre el archivo, en su línea si la ruta la indica.',
    items: [
      ['Simple a propósito', 'Colores de sintaxis, buscar y reemplazar, varios cursores y deshacer. Sin autocompletado, sin servidor de lenguaje y sin extensiones: nada que configurar ni que mantener al día.'],
      ['Sabe que el agente también escribe', 'Si el archivo cambia en disco mientras lo tienes abierto, el texto lo sigue. Si tenías cambios tuyos, Adar te avisa antes de sobrescribir nada.'],
      ['Todos los archivos del repositorio', 'El árbol muestra también lo que Git ignora, así que el <code>.env</code> que tu agente no quiere abrir está a un clic. Encuentra cualquier archivo por su nombre con ⌘P.'],
      ['Edita, guarda y haz commit', 'Lo que guardas aparece al momento entre tus cambios, y las marcas junto a los números de línea dicen cuáles son nuevas. Haz el stage y el commit cuando esté bien.'],
    ],
  },
  ship: {
    title: 'Llévalo a main',
    text: 'Cuando ya hay un pull request, entra el resto del equipo.',
    items: [
      ['Revisa el pull request', 'Abre el pull request en Adar para ver las diferencias y los hilos de comentarios de cada archivo. Marca los archivos revisados y envía tu revisión al servicio que aloja el repositorio. Con <i lang="en">Since your review</i> puedes ver qué cambió después.', 'Since your review'],
      ['Qué revisiones tienes pendientes', '<i lang="en">Pull Requests</i> reúne los pull requests que esperan tu revisión, los que sigues y los tuyos, de todos tus repositorios abiertos. Un punto azul marca lo que ha cambiado desde que miraste, y un aviso te lo dice mientras haces otra cosa.', 'Pull Requests ⇧⌘R'],
      ['Fusiona la rama y limpia el worktree', 'Después de fusionar el pull request, puedes eliminar la rama y su worktree en un solo paso. Si un agente hizo un reset o un force push que no debía, Adar encuentra los commits perdidos en el reflog, y Undo deshace la última acción de git.', 'Recover Lost Commits…'],
    ],
  },
  inbox: {
    alt: 'La bandeja de pull requests de Adar: uno esperando revisión, uno seguido con una respuesta nueva, y dos propios, uno aprobado y listo para integrar.',
    bar: 'Pull requests — todos los repositorios abiertos',
    caption: 'Todo lo que te espera, en un solo sitio. El punto azul es lo que ha cambiado desde que miraste.',
  },
  yours: {
    mobile: 'Contéstales desde el móvil',
    title: 'Las llaves son tuyas.',
    text: 'Adar usa el git que ya tienes, con las credenciales que ya usas. No tiene cuenta, ni servidores, ni telemetría, y solo habla con GitHub, GitLab, Bitbucket o Azure DevOps cuando activas los pull requests.',
    ticks: [
      'Tu git y tus claves SSH',
      'GitHub, GitHub Enterprise, GitLab, Bitbucket, Azure DevOps',
      'Cualquier herramienta de agentes: nada que instalar en ellas',
      'Gratis y de código abierto · MIT',
    ],
  },
  cta: {
    title: 'Pruébalo con tus agentes.',
    text: 'Gratis, de código abierto y con el git que ya tienes.',
    download: 'Descargar Adar',
  },
  legal: 'Claude Code es un producto de Anthropic y Codex, de OpenAI. Adar es un proyecto independiente de código abierto, sin relación con ninguno de los dos.',
};

const eu: AgentsCopy = {
  meta: {
    title: 'Abiarazi Claude Code eta Codex eta berrikusi | Adar',
    description: 'Abiarazi Claude Code, Codex, Gemini CLI edo Grok Adarren terminalean. Jakin noiz behar zaituzten, berrikusi haien lana eta konpondu zuk zeuk txikikeriak.',
    ogTitle: 'Abiarazi hemen zure agenteak. Berrikusi idazten dutena.',
    ogDescription: 'Terminal bat proiektu bakoitzean, agente batek zure beharra duenean abisatzen duen puntu bat, eta editore bat zuk zeuk konpondu nahiago duzun lerrorako.',
  },
  hero: {
    title: 'Abiarazi hemen zure agenteak. Berrikusi idazten dutena.',
    lede: 'Adarren, proiektu bakoitzaren fitxak terminal bat du. Abiarazi han Claude Code, Codex, Gemini CLI edo Grok, ikusi noiz behar zaituen eta begiratu haren aldaketak pull requesta egon aurretik.',
    howItWorks: 'Nola dabilen',
  },
  shot: {
    alt: 'Adarren Terminal ikuspegia adibide-biltegi batean: Claude Code erantzun baten zain panel batean, shell bat ondoan eta Codex lanean beste fitxa batean.',
    bar: 'storefront — Terminal',
  },
  run: {
    title: 'Abiarazi',
    text: 'Agente bat edo hainbat, bakoitza zure shellean eta aldatzen duen kodearen ondoan.',
    items: [
      ['Abiarazi kodea dagoen tokian', 'Aldatu proiektuaren fitxa <i lang="en">Terminal</i> ikuspegira, edo utzi terminala grafoaren azpian alboko botoiarekin. Zure shellarekin irekitzen da, eta botoi batek Claude Code, Codex, Gemini CLI edo Grok bihurtzen du, instalatuta duzunaren arabera. Dena zure saio-hasierako shellean exekutatzen da, biltegiaren karpetan eta dagoeneko saioa hasita duzun kontuekin.', 'Terminal ⌘E'],
      ['Jakin noiz behar zaituen', 'Fitxako puntu batek esaten du ikusten ari ez zaren agente batek amaitu duela edo zure erantzunaren zain dagoela. Jakinarazpen batek abisatzen dizu galdetzeko gelditzen denean edo amaitzen duenean, eta haren gainean klik eginda terminal horretara joango zara. macOSen eta Linuxen, Claude Coderen ohiko abiarazleak eta Codex eguneratu batek biak jakinaraz ditzakete.', 'Needs you'],
      ['Abiarazi behar adina', 'Zatitu terminal bat paneletan edo ireki fitxa gehiago: agente bat eraikitzen, beste bat probatzen eta zure shella ondoan. Eman agente bakoitzari bere worktreea eta bakoitzak bere fitxa izango du, bata bestearen ondoan proiektuaren taldean.', 'Split Right ⌘D'],
      ['Eman pantaila-argazki bat', 'Jaregin irudi bat edo edozein fitxategi terminal baten gainean eta haren bidea idatziko da, agenteak irakur dezan. Adarrek ez du ezer igotzen: zure diskoko fitxategia da.', 'Drag & drop'],
    ],
    alt: 'Adarren terminal bat hiru komandoren ondoren. Bigarrenak, npm run lint, huts egin du: gorriz markatuta dago, behar izan dituen 1,2 segundoekin eta irteera kopiatzeko botoi batekin.',
    bar: 'storefront — zsh',
    caption: 'zsh-n, <code>⌘↑</code> eta <code>⌘↓</code> teklekin komando batetik bestera zoaz. Bakoitzak zenbat iraun duen esaten du, gorriz huts egin badu, eta irteera kopiatzeko prest dago.',
  },
  reminders: {
    title: 'Biharko gogorarazle bat, begien bistan.',
    text: 'Esan Claude Coderi «bihar bederatzietan, exekutatu testak berriro» eta gogorarazle bat sortuko du saio horren barruan. Terminal horretan bizi da: ixten baduzu, ez da exekutatuko; horregatik markatzen du Adarrek gogorarazle bat duen terminala, eta aurretik galdetzen dizu. Adarretik irteten bazara, macOS eta Linuxen bere elkarrizketarekin itzultzen da berriro irekitzean, ordua pasatu ez bada.',
    ticks: [
      'Erloju bat terminalaren fitxan, eguna eta ordua esaten dituena',
      'Galdera bat terminala itxi edo Adarretik irten aurretik',
      'Itzuli egiten da saio hori garaiz berrekiten baduzu: <code>claude --resume</code>',
      'Exekutatzen denean, puntuak eta jakinarazpen batek abisatzen dizute, edozein promptekin bezala',
    ],
    note: 'Gauza bera errepikatzen den zeregin batekin (<code>/loop</code>). Adarrek Claude Codek berak esanda jakiten du, macOSen eta Linuxen, eta erakutsi besterik ez du egiten: exekutatzea Claude Coderen lana da, ordenagailua ordu horretan piztuta dagoela.',
  },
  read: {
    title: 'Berrikusi haien lana',
    text: 'Agente batek idazten duena adar bat da oraindik. Begiratu beste inork baino lehen.',
    items: [
      ['Irakurri idatzi duena', 'Egin ⌘-klik agenteak idatzitako bide batean. Markdown plan bat formatuarekin irekiko da eta fitxategiari jarraituko dio idazten den bitartean, irudi bat bere estekaren gainean erakutsiko da, kode-fitxategi bat adierazitako lerroan irekiko da, eta web-helbide bat terminalaren ondoan.', '⌘-click'],
      ['Galdetu lerro bati buruz', 'Agenteak aldatutako fitxategiak bere terminalaren gaineko txartel batean dituzu zain, commita egin arte, macOS eta Linuxen. Ireki bat diffa irakurtzeko, egin klik lerro batean eta idatzi galdera: agentearen promptera iristen da, fitxategiarekin eta lerroarekin, eta zuk bidaltzen duzu. Dena ondo badago, egin commita txartel beretik.', '2 files'],
      ['Berrikusi pull requesta ireki aurretik', 'Aukeratu <i lang="en">Review its work</i> worktreean haren lana oinarri-adarrarekin alderatzeko. Oraindik commitean sartu gabeko aldaketak ere ikusiko dituzu. Idatzi oharrak lerroetan eta kopiatu denak agentearen txatera. Hurrengoan, ordutik egindako aldaketak soilik berrikus ditzakezu.', 'Review'],
      ['Konpondu zuk zeuk txikikeriak', 'Gaizki idatzitako hitz bat, agenteak ukitu nahi ez duen <code>.env</code> bat, beste prompt bat merezi ez duen lerro bat: aldaketa batean <i lang="en">Edit</i> sakatuta, edo bide batean ⌘-klik eginda, fitxategia Adarren editorean irekiko da. Gorde, eta zure aldaketen artean izango da, commiterako prest.', 'Files ⇧⌘E'],
    ],
  },
  review: {
    alt: 'Claude Code Adarren terminalean eta, izkinaren gainean, commitik gabeko fitxategien txartela: src/card/charge.ts fitxategiaren diffa, lerro bat hautatuta eta hari buruzko galdera bat idazten.',
    bar: 'payments — Terminal',
    caption: 'Galdera <code>src/card/charge.ts:15</code> aurretik duela iristen zaio agenteari; horrela badaki zein lerrori buruz ari zaren.',
  },
  editor: {
    title: 'Editore bat konponketa txikirako, eta besterik ez.',
    text: 'Zure agenteak idazten du kodea, eta zure IDEa hor dago oraindik saio luzeetarako. Adarren editorea tarteko bi minutuetarako da: azaldu baino lehenago aldatu nahiago duzun lerro horretarako.',
    alt: 'Adar, terminaleko bide batean ⌘-klik egin ondoren: fitxategia lerro horretan irekita, agentearen aldaketak lerro-zenbakien ondoan markatuta, biltegiko fitxategiak ezkerrean eta terminalak behean.',
    bar: 'storefront — src/lib/rates.ts',
    caption: 'Terminalean <code>src/lib/rates.ts</code> bidean ⌘-klik eginda, fitxategia irekitzen da, bideak lerroa badakar lerro horretan bertan.',
    items: [
      ['Nahita sinplea', 'Sintaxi-koloreak, bilatu eta ordeztu, hainbat kurtsore eta desegin. Osatze automatikorik gabe, lengoaia-zerbitzaririk gabe eta luzapenik gabe: ez dago ezer konfiguratzeko, ezta eguneratuta mantentzeko ere.'],
      ['Badaki agentea ere idazten ari dela', 'Fitxategia diskoan aldatzen bada irekita duzun bitartean, testuak jarraitu egiten dio. Zure aldaketak bazenituen, Adarrek abisatuko dizu ezer gainidatzi aurretik.'],
      ['Biltegiko fitxategi guztiak', 'Zuhaitzak Gitek baztertzen duena ere erakusten du; beraz, zure agenteak ireki nahi ez duen <code>.env</code> hori klik batera dago. Aurkitu edozein fitxategi izenez, ⌘P-rekin.'],
      ['Editatu, gorde eta egin commit', 'Gordetzen duzuna berehala agertzen da zure aldaketen artean, eta lerro-zenbakien ondoko markek zein diren berriak esaten dute. Egin stage eta commit ondo dagoenean.'],
    ],
  },
  ship: {
    title: 'Eraman mainera',
    text: 'Pull requesta dagoenean, taldeko gainerakoak sartzen dira.',
    items: [
      ['Berrikusi pull requesta', 'Ireki pull requesta Adarren fitxategi bakoitzeko aldaketak eta iruzkin-hariak ikusteko. Markatu berrikusitako fitxategiak eta bidali berrikuspena biltegia ostatatzen duen zerbitzura. <i lang="en">Since your review</i> aukerarekin ordutik zer aldatu den ikusi dezakezu.', 'Since your review'],
      ['Jakin noiz begiratu', '<i lang="en">Pull Requests</i> aukerak zure berrikuspenaren zain dauden pull requestak, jarraitzen dituzunak eta zureak biltzen ditu, irekita dituzun biltegi guztietakoak. Puntu urdin batek begiratu zenuenetik aldatu dena markatzen du, eta jakinarazpen batek beste zerbaitetan zabiltzanean esaten dizu.', 'Pull Requests ⇧⌘R'],
      ['Bateratu adarra eta garbitu lan-karpeta', 'Pull requesta bateratu ondoren, adarra eta haren lan-karpeta batera ezaba ditzakezu. Agente batek behar ez zuen reset edo force push bat egin badu, Adarrek galdutako commitak reflogean aurkitzen ditu, eta Undo-k azken git ekintza desegiten du.', 'Recover Lost Commits…'],
    ],
  },
  inbox: {
    alt: 'Adarren pull requesten sarrera-ontzia: bat berrikuspenaren zain, bat jarraitua erantzun berri batekin, eta erabiltzailearen bi, bat onartua eta mergeatzeko prest.',
    bar: 'Pull requestak — irekitako biltegi guztiak',
    caption: 'Zure zain dagoen guztia, toki bakarrean. Puntu urdina begiratu zenuenetik aldatu dena da.',
  },
  yours: {
    mobile: 'Erantzun mugikorretik',
    title: 'Giltzak zureak dira.',
    text: 'Adarrek dagoeneko duzun git-a erabiltzen du, dagoeneko erabiltzen dituzun kredentzialekin. Ez du konturik, ez zerbitzaririk, ez telemetriarik, eta pull requestak aktibatzen dituzunean bakarrik hitz egiten du GitHub, GitLab, Bitbucket edo Azure DevOpsekin.',
    ticks: [
      'Zure git-a eta SSH gakoak',
      'GitHub, GitHub Enterprise, GitLab, Bitbucket, Azure DevOps',
      'Edozein agente-tresna: ezer instalatu gabe haietan',
      'Doakoa eta kode irekikoa · MIT',
    ],
  },
  cta: {
    title: 'Probatu zure agenteekin.',
    text: 'Doakoa, kode irekikoa eta dagoeneko duzun git-arekin.',
    download: 'Deskargatu Adar',
  },
  legal: 'Claude Code Anthropicen produktua da, eta Codex OpenAIrena. Adar kode irekiko proiektu independentea da, eta ez du inolako loturarik haiekin.',
};

export const agents: Record<Locale, AgentsCopy> = { en, es, eu };
