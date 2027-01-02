// The app's own controls stay in English. Headings, step text and answers may contain trusted inline HTML.
import { githubDesktop, sourcetree, freeGit } from './clients';
import type { ComparisonPage } from './comparisons';
import { alternatives } from './alternatives';
import { linux, mac, win } from './platforms';
import type { GuideKey, Locale, PageKey } from './config';

export interface Guide {
  title: string;
  description: string;
  heading: string;
  intro: string;
  jump: string;
  alt: string;
  caption: string;
  stepsTitle: string;
  steps: [title: string, text: string, control: string][];
  related: [PageKey, string];
  questions: [question: string, answer: string][];
  cta: string;
}
export interface Comparison extends Guide {
  table: {
    title: string;
    client: ComparisonPage;
    picks: [adar: string, other: string];
    rows: [feature: string, adar: string, other: string][];
  };
}
interface Tutorial extends Guide {
  terminal: { title: string; text: string; docs: string };
}

export const guideUI = {
  en: { questions: 'Common questions', compare: 'Compare Git clients' },
  es: { questions: 'Preguntas frecuentes', compare: 'Comparar clientes de Git' },
  eu: { questions: 'Ohiko galderak', compare: 'Alderatu Git bezeroak' },
} satisfies Record<Locale, unknown>;

const comparison: Record<Locale, Comparison> = {
  en: {
    title: 'Free GitKraken alternative for private repositories | Adar',
    description: 'Adar works with private remotes for free. Compare GitKraken Desktop plans, worktrees, agent sessions and pull request reviews, then try your existing clone.',
    heading: 'A free alternative to GitKraken.',
    intro: 'Adar is a free, open-source Git client for private repositories. Open your existing clone with the SSH keys or credentials you already use in the terminal.',
    jump: 'Compare features',
    alt: 'Adar showing a commit graph with branch labels, a branch list on the left and a staging panel on the right.',
    caption: 'Drag one branch label onto another to choose a merge or a rebase. Select a file on the right to stage individual lines.',
    table: {
      client: 'comparison', title: 'Adar and GitKraken Desktop.',
      picks: [
        'You want to review a private branch before anyone pushes it, without paying per seat or creating an Adar account.',
        'Your team plans around issues and pull requests in Launchpad, or you want the app to create a worktree for each agent session.',
      ],
      rows: [
        ['Private remotes', 'Free for personal and commercial use under MIT. Your Git host controls access.', 'Community covers local repositories and public remotes. Private remotes require Pro or higher after the 14-day trial.'],
        ['Cost for two developers', '€0 for both seats. Hosting and agent subscriptions are separate.', 'Pro covers up to two seats. At €8 per seat per month billed annually, two cost €192 a year before tax and promotional discounts.'],
        ['Desktop builds', 'Apple silicon Macs, Windows x64 and Linux x64 (DEB or AppImage).', 'Intel and Apple silicon Macs, Windows and Linux (DEB or RPM).'],
        ['Getting started', 'Uses your system Git 2.26+ and its credential helper.', 'Git is bundled. Basic operations work without a separate Git installation.'],
        ['Worktrees', 'Open each branch in its own tab. Compare uncommitted changes with the base branch.', 'Create, switch, lock and remove worktrees in the left panel.'],
        ['Coding agents', 'Launch Claude Code or Codex in a terminal. Leave line notes and copy them into the chat together.', 'Agents starts each session in its own worktree. Community limits the session view to public repositories.'],
        ['Pull requests', 'Review diffs, reply to threads and submit a review inside Adar on GitHub, GitLab, Bitbucket or Azure DevOps.', 'Manage pull requests on the same four services. Open GitKraken Code Review on GitKraken.dev for reviews.'],
        ['Self-hosted reviews', 'Connect GitHub Enterprise Server, self-managed GitLab or Bitbucket Data Center with your own credentials.', 'Self-hosted integrations and the team view in Launchpad start on Advanced.'],
        ['Across projects', 'One list collects pull requests from your open repositories. Tab groups are local.', 'Launchpad groups issues, pull requests and work in progress by workspace or team.'],
        ['From your phone', 'With Adar on a Mac, the app for iPhone, iPad and Android lists your agents, shows what they changed, and commits and pushes. No Adar account. It sends no push notifications.', 'In Kepler, GitKraken’s separate app for agents, you answer them from the phone’s browser with your GitKraken account. It can notify you.'],
      ],
    },
    stepsTitle: 'Try Adar with your existing clone.',
    steps: [
      ['Open the folder', 'Choose <i>File → Open Project…</i> and select the folder you use with GitKraken. Your branches, stashes and remotes belong to the repository.', 'Open Project…'],
      ['Check your connection', 'Fetch to check access to the remote. Adar uses your system Git, SSH keys and credential helper. A sign-in saved only in GitKraken may need setting up in Git.', 'Fetch All'],
      ['Review a change', 'Select a commit and open a changed file. For a live pull request, enable the integration for GitHub, GitLab, Bitbucket or Azure DevOps.', 'Pull Requests'],
    ],
    related: ['worktrees', 'Try two branches side by side with Git worktrees'],
    questions: [
      ['Is there a free GitKraken alternative for private repositories?', 'Adar is MIT-licensed and has no per-seat fee for private repositories. It uses the permissions you already have on the Git host. Your hosting provider’s own fees still apply.'],
      ['Do I need to migrate my repositories?', 'You can keep both apps installed and open the same clone. Finish a merge or rebase in one client before changing the same working tree in the other. App preferences and workspace layouts stay with each client.'],
      ['Which client fits my team?', 'Adar is a good fit if you need private remotes for free and want to review changes locally before a pull request. If your team plans work around issues and shared workspaces, check GitKraken Launchpad before switching.'],
      ['Will Adar run on my computer?', 'Adar needs Git 2.26 or later. Downloads cover Apple Silicon Macs, x64 Windows 10 and 11, and x64 Linux. The Mac build does not support Intel processors.'],
      ['Does Adar include an AI subscription?', 'Bring your own installed agent and sign in with its provider. Adar can show its status and review its changes. Any usage fees come from the provider.'],
      ['Can I keep using GitKraken for public projects?', 'Yes. You can try Adar on a single private clone without changing the remote URL, moving the repository or uninstalling GitKraken.'],
    ],
    cta: 'Open your first repository.',
  },
  es: {
    title: 'Alternativa gratis a GitKraken para repositorios privados | Adar',
    description: 'Usa remotos privados gratis con Adar. Compara los planes de GitKraken Desktop, los worktrees, los agentes y las revisiones antes de cambiar de cliente.',
    heading: 'Una alternativa gratis a GitKraken.',
    intro: 'Adar es un cliente Git gratuito y de código abierto para repositorios privados. Abre tu clon actual con las claves SSH o las credenciales que ya usas en la terminal.',
    jump: 'Ver comparativa',
    alt: 'Grafo de commits de Adar con las ramas a la izquierda y el panel para preparar cambios a la derecha.',
    caption: 'Arrastra una rama sobre otra para elegir entre merge y rebase. Selecciona un archivo a la derecha para preparar líneas sueltas.',
    table: {
      client: 'comparison', title: 'Adar y GitKraken Desktop.',
      picks: [
        'Quieres revisar los cambios de un repositorio privado antes de subirlos, sin pagar por usuario ni crear una cuenta de Adar.',
        'Tu equipo organiza incidencias y pull requests en Launchpad o quieres que cada sesión de un agente cree su propio worktree.',
      ],
      rows: [
        ['Remotos privados', 'Gratis para uso personal y profesional con licencia MIT. El servidor Git controla el acceso.', 'Community cubre repositorios locales y remotos públicos. Para remotos privados necesitas Pro o superior tras los 14 días de prueba.'],
        ['Coste para dos personas', '0 € por los dos puestos. El alojamiento y los agentes se pagan aparte si corresponde.', 'Pro admite hasta dos usuarios. A 8 € por usuario al mes con pago anual, dos puestos cuestan 192 € al año antes de impuestos y descuentos.'],
        ['Versiones', 'Mac con Apple Silicon, Windows x64 y Linux x64 (DEB o AppImage).', 'Mac con Intel o Apple Silicon, Windows y Linux (DEB o RPM).'],
        ['Instalación de Git', 'Usa Git 2.26 o posterior del sistema y su gestor de credenciales.', 'Incluye Git. Puedes hacer las operaciones básicas sin instalarlo por separado.'],
        ['Worktrees', 'Abre cada rama en su pestaña. Compara los cambios pendientes de commit con la rama base.', 'Crea, cambia, bloquea y elimina worktrees desde el panel izquierdo.'],
        ['Agentes de IA', 'Lanza Claude Code o Codex en la terminal. Comenta líneas y copia todas las notas juntas al chat.', 'La vista Agents inicia cada sesión en un worktree propio. En Community, la vista de sesiones se limita a repositorios públicos.'],
        ['Pull requests', 'Revisa cambios, responde a comentarios y envía la revisión desde Adar en GitHub, GitLab, Bitbucket o Azure DevOps.', 'Gestiona pull requests en los mismos cuatro servicios. Para revisarlas, abre GitKraken Code Review en GitKraken.dev.'],
        ['Servidores propios', 'Conecta GitHub Enterprise Server, GitLab en tu servidor o Bitbucket Data Center con tus credenciales.', 'Las integraciones con servidores propios y la vista de equipo de Launchpad están disponibles a partir del plan Advanced.'],
        ['Varios proyectos', 'Una sola lista reúne las pull requests de los repositorios abiertos. Los grupos de pestañas son locales.', 'Launchpad agrupa incidencias, pull requests y trabajo en curso por espacio de trabajo o equipo.'],
        ['Desde el móvil', 'Con Adar en un Mac, la app para iPhone, iPad y Android lista tus agentes, enseña lo que han cambiado y hace commit y push. Sin cuenta de Adar. No envía notificaciones push.', 'En Kepler, otra aplicación de GitKraken para agentes, les contestas desde el navegador del móvil con tu cuenta de GitKraken. Puede enviarte avisos.'],
      ],
    },
    stepsTitle: 'Prueba Adar con tu clon actual.',
    steps: [
      ['Abre la carpeta', 'En <i>File → Open Project…</i>, elige la carpeta que usas con GitKraken. Las ramas, los stashes y los remotos ya están en el repositorio.', 'Open Project…'],
      ['Comprueba el acceso', 'Haz un fetch. Adar usa el Git de tu equipo, tus claves SSH y tu gestor de credenciales. Si solo iniciaste sesión en GitKraken, quizá tengas que configurar el acceso en Git.', 'Fetch All'],
      ['Revisa un cambio', 'Selecciona un commit y abre un archivo modificado. Para revisar un pull request, activa la integración con GitHub, GitLab, Bitbucket o Azure DevOps.', 'Pull Requests'],
    ],
    related: ['worktrees', 'Trabajar en dos ramas a la vez con worktrees de Git'],
    questions: [
      ['¿Hay una alternativa gratuita a GitKraken para repositorios privados?', 'Adar tiene licencia MIT y permite trabajar con repositorios privados sin pagar por usuario. Usa los permisos que ya tienes en el servidor Git. El proveedor de alojamiento mantiene sus propias tarifas.'],
      ['¿Tengo que migrar mis repositorios?', 'Puedes mantener los dos clientes instalados y abrir el mismo clon. Termina cualquier merge o rebase en un cliente antes de modificar esa carpeta desde el otro. Cada aplicación conserva sus preferencias y espacios de trabajo.'],
      ['¿Qué cliente encaja con mi equipo?', 'Adar encaja si quieres trabajar gratis con remotos privados y revisar cambios locales antes de abrir una pull request. Si organizáis el trabajo en torno a incidencias y espacios compartidos, consulta GitKraken Launchpad antes de cambiar.'],
      ['¿Funcionará Adar en mi equipo?', 'Necesitas Git 2.26 o posterior. Hay descargas para Mac con Apple Silicon, Windows 10 y 11 de 64 bits y Linux x64. La versión de Mac no es compatible con procesadores Intel.'],
      ['¿Incluye Adar una suscripción de IA?', 'Instala tu agente e inicia sesión con su proveedor. Adar muestra su estado y te permite revisar sus cambios. Los posibles costes de uso dependen del proveedor.'],
      ['¿Puedo seguir usando GitKraken para los proyectos públicos?', 'Sí. Prueba Adar con un solo clon privado sin cambiar la URL del remoto, mover el repositorio ni desinstalar GitKraken.'],
    ],
    cta: 'Abre tu primer repositorio.',
  },
  eu: {
    title: 'GitKrakenen doako alternatiba biltegi pribatuetarako | Adar',
    description: 'Erabili urruneko biltegi pribatuak doan Adarrekin. Alderatu GitKraken Desktopen planak, worktreeak, agenteak eta kode berrikuspenak.',
    heading: 'GitKrakenen doako alternatiba.',
    intro: 'Adar doako eta kode irekiko Git bezeroa da biltegi pribatuetarako. Ireki oraingo klona terminalean erabiltzen dituzun SSH gako edo kredentzial berberekin.',
    jump: 'Ikusi alderaketa',
    alt: 'Adarren commit-grafoa, adarren zerrenda ezkerrean eta aldaketak prestatzeko panela eskuinean.',
    caption: 'Arrastatu adar bat beste baten gainera merge edo rebase egiteko. Hautatu fitxategi bat eskuinean lerro solteak prestatzeko.',
    table: {
      client: 'comparison', title: 'Adar eta GitKraken Desktop.',
      picks: [
        'Adar pribatu bateko lana igo aurretik berrikusi nahi duzu, erabiltzaile bakoitzeko ordaindu edo Adarren konturik sortu gabe.',
        'Zure taldeak zereginak eta pull requestak Launchpaden antolatzen ditu, edo agentearen saio bakoitzerako worktree bat automatikoki sortu nahi duzu.',
      ],
      rows: [
        ['Urruneko biltegi pribatuak', 'Doan lanerako eta erabilera pertsonalerako, MIT lizentziarekin. Git zerbitzariak ezartzen ditu baimenak.', 'Community planak biltegi lokalak eta urruneko publikoak hartzen ditu. 14 eguneko probaldia amaituta, urruneko pribatuetarako Pro edo goragoko plan bat behar da.'],
        ['Bi lagunentzako kostua', '0 € bi erabiltzaileentzat. Ostalaritza eta agenteak aparte ordaintzen dira, hala badagokio.', 'Pro planak gehienez bi erabiltzaile onartzen ditu. Hilean 8 € erabiltzaileko eta urtean behin ordainduta, bi lagunentzat 192 € dira urtean, zergak eta deskontuak aplikatu aurretik.'],
        ['Bertsioak', 'Apple Silicon duen Maca, Windows x64 eta Linux x64 (DEB edo AppImage).', 'Intel edo Apple Silicon duen Maca, Windows eta Linux (DEB edo RPM).'],
        ['Giten instalazioa', 'Sistemako Git 2.26 edo berriagoa eta haren kredentzialen kudeatzailea erabiltzen ditu.', 'Git dakar. Oinarrizko lanetarako ez duzu aparte instalatu behar.'],
        ['Worktreeak', 'Ireki adar bakoitza bere fitxan. Alderatu commitik gabeko aldaketak oinarriko adarrarekin.', 'Sortu, aldatu, blokeatu eta kendu worktreeak ezkerreko paneletik.'],
        ['AAko agenteak', 'Abiarazi Claude Code edo Codex terminalean. Utzi oharrak lerroetan eta kopiatu denak batera txatera.', 'Agents ikuspegiak bere worktreean abiarazten du saio bakoitza. Community planean biltegi publikoen saioak bakarrik erakusten ditu.'],
        ['Pull requestak', 'Begiratu aldaketak, erantzun iruzkinei eta bidali berrikuspena Adarretik GitHub, GitLab, Bitbucket edo Azure DevOps zerbitzura.', 'Kudeatu pull requestak lau zerbitzu beretan. Berrikusteko, ireki GitKraken Code Review GitKraken.dev webgunean.'],
        ['Zerbitzari propioak', 'Konektatu GitHub Enterprise Server, zerbitzari propioko GitLab edo Bitbucket Data Center zure kredentzialekin.', 'Zerbitzari propioen integrazioak eta Launchpaden talde ikuspegia Advanced planetik aurrera daude erabilgarri.'],
        ['Hainbat proiektu', 'Zerrenda bakar batek irekitako biltegien pull requestak biltzen ditu. Fitxa taldeak lokalak dira.', 'Launchpadek zereginak, pull requestak eta abian diren lanak biltzen ditu lan eremuaren edo taldearen arabera.'],
        ['Mugikorretik', 'Adar Mac batean baduzu, iPhone, iPad eta Androiderako aplikazioak zure agenteak zerrendatzen ditu, zer aldatu duten erakusten du, eta commita eta pusha egiten ditu. Adarren konturik gabe. Ez du push jakinarazpenik bidaltzen.', 'Kepler agenteetarako GitKrakenen beste aplikazio bat da. Mugikorraren nabigatzailetik erantzuten diezu, GitKrakeneko kontuarekin. Abisuak bidal diezazkizuke.'],
      ],
    },
    stepsTitle: 'Probatu Adar zure klonarekin.',
    steps: [
      ['Ireki karpeta', 'Aukeratu <i>File → Open Project…</i> eta hautatu GitKrakenekin erabiltzen duzun karpeta. Adarrak, stashak eta urruneko biltegien helbideak bertan dituzu.', 'Open Project…'],
      ['Egiaztatu sarbidea', 'Egin fetch bat. Adarrek zure ordenagailuko Git, SSH gakoak eta kredentzialen kudeatzailea erabiltzen ditu. GitKrakenen soilik hasi baduzu saioa, baliteke sarbidea Giten konfiguratu behar izatea.', 'Fetch All'],
      ['Berrikusi aldaketa bat', 'Hautatu commit bat eta ireki aldatutako fitxategi bat. Pull request bat berrikusteko, gaitu GitHub, GitLab, Bitbucket edo Azure DevOps zerbitzuarekiko integrazioa.', 'Pull Requests'],
    ],
    related: ['worktrees', 'Bi adarretan aldi berean lan egin Git worktreeekin'],
    questions: [
      ['Ba al dago GitKrakenen doako alternatibarik biltegi pribatuetarako?', 'Adarrek MIT lizentzia du eta biltegi pribatuekin lan egin dezakezu erabiltzaile bakoitzeko ordaindu gabe. Git zerbitzarian dituzun baimenak erabiltzen ditu. Ostalaritza zerbitzuak bere tarifak ditu.'],
      ['Biltegiak migratu behar al ditut?', 'Bi aplikazioak instalatuta eduki eta klon bera ireki dezakezu bietan. Amaitu merge edo rebase eragiketa batean, bestean karpeta hori aldatu aurretik. Aplikazio bakoitzak bere hobespenak eta laneko eremuak gordetzen ditu.'],
      ['Zein da egokiena nire taldearentzat?', 'Adar aukera ona da urruneko biltegi pribatuak doan erabili eta tokiko aldaketak pull requesta ireki aurretik berrikusteko. Taldeak zereginak eta partekatutako laneko eremuak erabiltzen baditu lana antolatzeko, aztertu GitKraken Launchpad aldatu aurretik.'],
      ['Nire ordenagailuan ibiliko al da Adar?', 'Git 2.26 edo berriagoa behar duzu. Apple Silicon duten Macetarako, 64 biteko Windows 10 eta 11rako eta Linux x64rako bertsioak daude. Maceko bertsioak ez du Intel prozesadoreetan funtzionatzen.'],
      ['Adarrek AAko harpidetzarik badakar?', 'Instalatu zure agentea eta hasi saioa hornitzailearekin. Adarrek haren egoera erakusten du eta aldaketak berrikusteko aukera ematen dizu. Hornitzaileak ezartzen ditu erabilera tarifak.'],
      ['GitKraken erabiltzen jarrai dezaket proiektu publikoetarako?', 'Bai. Probatu Adar klon pribatu bakar batekin, urruneko URLa aldatu, biltegia mugitu edo GitKraken desinstalatu gabe.'],
    ],
    cta: 'Ireki zure lehen biltegia.',
  },
};

const worktrees: Record<Locale, Tutorial> = {
  en: {
    title: 'Git worktree GUI for parallel branches and AI agents | Adar',
    description: 'Create a Git worktree in Adar or the terminal. Fix a bug in a second folder, review an agent’s work and remove the worktree without deleting the branch.',
    heading: 'Two branches. One repository.',
    intro: 'A Git worktree gives another branch its own folder and staging area. Keep your unfinished changes where they are and open an urgent fix in a second Adar tab. Both folders share the same Git history.',
    jump: 'Create a worktree',
    alt: 'New worktree dialog in Adar with fix/checkout starting from main, a separate checkout-fix folder and the new tab option selected.',
    caption: 'The fix starts from main. The files you are editing in the first tab stay there.',
    stepsTitle: 'Create a Git worktree.',
    steps: [
      ['Choose a starting point', 'Right-click <i>Local</i> in the left panel and pick <i>New worktree…</i>. Choose <i>New branch</i>, enter <code>fix/checkout</code> and start from <code>main</code>. You can also pick an existing branch that is free.', 'New worktree'],
      ['Give the fix a folder', 'Pick a new path beside the project, such as <code>checkout-fix</code>. Leave the new tab option checked, click <i>Create worktree</i> and make the fix in that tab.', 'Create worktree'],
      ['Check the changes', 'If an agent is working on the fix, right-click the worktree and choose <i>Review its work</i>. Compare it with the base branch, including changes waiting for a commit.', 'Review its work'],
    ],
    related: ['agents', 'Review an AI agent’s code before a pull request'],
    terminal: {
      title: 'The same fix with Git.',
      text: 'Run these commands from the original repository as an alternative to the dialog. The first creates the branch and folder together. The second lists the paths and the branch checked out in each.',
      docs: 'Git worktree documentation',
    },
    questions: [
      ['Why is my branch missing from the list?', 'Git normally checks out a branch in one worktree at a time. Open the tab that already has it or create a different branch from the same commit.'],
      ['Can Claude Code and Codex work in parallel?', 'Yes. Start each agent in its own worktree tab. Each sees its own files. If both run a development server, choose different ports and check which local configuration files each folder needs.'],
      ['How do I remove a worktree and keep the branch?', 'Commit or back up anything you need, including ignored files. From the main tab, right-click the other worktree and choose <i>Remove worktree…</i>. This deletes its folder and keeps the branch. The separate option to remove both after a merge also deletes the branch.'],
    ],
    cta: 'Give each branch a tab.',
  },
  es: {
    title: 'Worktrees de Git en Adar | Trabaja en varias ramas a la vez',
    description: 'Crea un worktree de Git en Adar o en la terminal. Corrige un error en otra carpeta, revisa los cambios de un agente y elimina el worktree conservando la rama.',
    heading: 'Dos ramas. Un repositorio.',
    intro: 'Un worktree de Git le da a cada rama su propia carpeta y su propia área de preparación. Puedes atender una corrección urgente en otra pestaña de Adar sin tocar tus cambios pendientes. Ambas carpetas comparten el historial de Git.',
    jump: 'Crear un worktree',
    alt: 'Ventana New worktree de Adar con la rama fix/checkout a partir de main, la carpeta checkout-fix y la opción de abrir otra pestaña activada.',
    caption: 'La corrección parte de main. Los archivos que estás editando en la primera pestaña se quedan allí.',
    stepsTitle: 'Cómo crear un worktree de Git.',
    steps: [
      ['Elige el punto de partida', 'Haz clic derecho en <i>Local</i>, en el panel izquierdo, y elige <i>New worktree…</i>. Selecciona <i>New branch</i>, escribe <code>fix/checkout</code> y elige <code>main</code> como base. También puedes usar una rama existente que esté libre.', 'New worktree'],
      ['Dale una carpeta al arreglo', 'Elige una ruta nueva junto al proyecto, por ejemplo <code>checkout-fix</code>. Deja marcada la opción de abrir otra pestaña, pulsa <i>Create worktree</i> y trabaja en esa pestaña.', 'Create worktree'],
      ['Comprueba los cambios', 'Si un agente se encarga del arreglo, haz clic derecho en el worktree y elige <i>Review its work</i>. Verás las diferencias respecto a la rama base, incluidos los cambios todavía sin commit.', 'Review its work'],
    ],
    related: ['agents', 'Revisar el código de un agente de IA antes del pull request'],
    terminal: {
      title: 'El mismo arreglo con Git.',
      text: 'Si prefieres la terminal, ejecuta estos comandos desde el repositorio original en lugar de usar el diálogo. El primero crea la rama y la carpeta. El segundo muestra las rutas y la rama activa en cada una.',
      docs: 'Documentación de git worktree',
    },
    questions: [
      ['¿Por qué mi rama no aparece en la lista?', 'Git normalmente permite tener una rama activa en una sola carpeta de trabajo. Abre la pestaña que ya la tiene o crea una rama distinta a partir del mismo commit.'],
      ['¿Puedo usar Claude Code y Codex a la vez?', 'Sí. Arranca cada agente en la pestaña de su worktree. Cada uno verá sus archivos. Si ambos levantan un servidor de desarrollo, usa puertos distintos y comprueba qué archivos de configuración local necesita cada carpeta.'],
      ['¿Cómo elimino el worktree sin borrar la rama?', 'Haz commit o guarda una copia de lo que quieras conservar, incluidos los archivos ignorados. Desde la pestaña principal, haz clic derecho en el otro worktree y elige <i>Remove worktree…</i>. Se elimina la carpeta y se conserva la rama. La opción de limpiar ambas después del merge también borra la rama.'],
    ],
    cta: 'Una pestaña para cada rama.',
  },
  eu: {
    title: 'Git worktreeak Adarren | Hainbat adarretan aldi berean',
    description: 'Sortu Git worktree bat Adarren edo terminalean. Konpondu akats bat beste karpeta batean, berrikusi agente baten aldaketak eta kendu worktreea adarra gordeta.',
    heading: 'Bi adar. Biltegi bakarra.',
    intro: 'Git worktree batek bere karpeta eta aldaketak prestatzeko bere eremua ematen dizkio beste adar bati. Utzi erdizka dituzun aldaketak bere horretan eta konpondu premiazko akatsa Adarreko beste fitxa batean. Bi karpetek Git historia bera dute.',
    jump: 'Sortu worktree bat',
    alt: 'Adarren New worktree leihoa, fix/checkout adarra main adarretik sortzeko, checkout-fix karpetan eta beste fitxa batean.',
    caption: 'Konponketa main adarretik abiatzen da. Lehen fitxan editatzen ari zaren fitxategiak bertan geratuko dira.',
    stepsTitle: 'Nola sortu Git worktree bat.',
    steps: [
      ['Aukeratu abiapuntua', 'Egin klik eskuineko botoiarekin ezkerreko paneleko <i>Local</i> atalean eta aukeratu <i>New worktree…</i>. Hautatu <i>New branch</i>, idatzi <code>fix/checkout</code> eta aukeratu <code>main</code> abiapuntu gisa. Lehendik dagoen adar libre bat ere hauta dezakezu.', 'New worktree'],
      ['Eman karpeta bat konponketari', 'Aukeratu bide-izen berri bat proiektuaren ondoan, adibidez <code>checkout-fix</code>. Utzi beste fitxa batean irekitzeko aukera markatuta, sakatu <i>Create worktree</i> eta egin lana fitxa horretan.', 'Create worktree'],
      ['Egiaztatu aldaketak', 'Agente bat ari bada konponketa egiten, egin eskuineko klik worktreean eta aukeratu <i>Review its work</i>. Oinarriko adarrarekiko aldeak ikusiko dituzu, oraindik commitean sartu gabeko aldaketak barne.', 'Review its work'],
    ],
    related: ['agents', 'Berrikusi AAko agente baten kodea pull requesta ireki aurretik'],
    terminal: {
      title: 'Konponketa bera Gitekin.',
      text: 'Terminala nahiago baduzu, exekutatu komando hauek jatorrizko biltegian, elkarrizketa-koadroa erabili ordez. Lehenak adarra eta karpeta sortzen ditu. Bigarrenak karpeta bakoitzaren bide-izena eta adar aktiboa erakusten ditu.',
      docs: 'git worktreeren dokumentazioa',
    },
    questions: [
      ['Zergatik ez da nire adarra zerrendan ageri?', 'Gitek normalean laneko karpeta bakar batean uzten du adar bera aktibo egoten. Ireki adarra duen fitxa edo sortu beste adar bat commit beretik.'],
      ['Claude Code eta Codex aldi berean erabil ditzaket?', 'Bai. Abiarazi agente bakoitza bere worktreean, dagokion fitxan. Bakoitzak bere fitxategiak ikusiko ditu. Biek garapen-zerbitzari bat abiarazten badute, erabili ataka desberdinak eta egiaztatu zer konfigurazio-fitxategi behar dituen karpeta bakoitzak.'],
      ['Nola kendu worktreea adarra ezabatu gabe?', 'Egin commit bat edo gorde behar duzunaren kopia, baztertutako fitxategiak barne. Fitxa nagusitik, egin eskuineko klik beste worktreean eta aukeratu <i>Remove worktree…</i>. Karpeta ezabatu eta adarra gordeko da. Merge egin ondoren biak kentzeko aukerak adarra ere ezabatzen du.'],
    ],
    cta: 'Fitxa bana adar bakoitzeko.',
  },
};

const recovery: Record<Locale, Tutorial> = {
  en: {
    title: 'Recover lost commits and deleted branches in Git | Adar',
    description: 'Find commits after a Git reset, a deleted branch or a detached HEAD. Inspect the changes in Adar and create a recovery branch without moving your current one.',
    heading: 'Recover lost Git commits.',
    intro: 'A reset can move a branch past commits that Git still has on disk. The reflog records where your local branches and HEAD used to point. Find the commit, check its files and give it a new branch.',
    jump: 'Find a commit',
    alt: 'Adar groups seven lost commits by reset, branch deletion and detached HEAD. The selected commit 437a873 changed src/checkout.ts.',
    caption: 'A reset moved main back three commits. Creating a branch at 437a873 keeps all three together and leaves main in place.',
    stepsTitle: 'Find the commit before the reset.',
    steps: [
      ['Open the original clone', 'On the machine where the change happened, choose <i>Repository → Recover Lost Commits…</i>. In <i>Lost commits</i>, look for the branch and the time of the reset.', 'Recover Lost Commits…'],
      ['Check the files', 'Select a commit and inspect the message, author and diff. Here the last commit before the reset changed <code>src/checkout.ts</code> to require two nights at weekends.', 'Lost commits'],
      ['Give it a branch', 'Right-click that commit, choose <i>Create branch here…</i> and name it <code>recovered/checkout</code>. Check the recovered history in the graph before deciding what to merge.', 'Create branch here…'],
    ],
    related: ['worktrees', 'Inspect the recovered branch in a separate worktree'],
    terminal: {
      title: 'Read the Git reflog.',
      text: 'Find the entry immediately below the reset in the HEAD reflog. Replace <code>437a873</code> with your own commit ID, then check the diff. Only run the last command once you have the right commit. It creates a new branch and leaves your working files alone.',
      docs: 'Git reflog documentation',
    },
    questions: [
      ['Can I restore a deleted branch?', 'If Adar identifies the former tip, use <i>Restore</i> beside the branch name. For commits made on a detached HEAD, create a branch at the last commit you want to keep.'],
      ['What if the commit is missing?', 'Check <i>Every move</i> for the branch or HEAD. Try <i>Look deeper</i> to search for objects still on disk. Reflogs are local and entries expire. If Git has pruned the object, check another clone or a backup.'],
      ['Can the reflog bring back uncommitted edits?', 'The reflog records changes to references. It does not keep a copy of every edit. For work you never committed, check your stashes, your editor’s local history and backups.'],
    ],
    cta: 'Find your missing commit.',
  },
  es: {
    title: 'Recuperar commits perdidos y ramas borradas en Git | Adar',
    description: 'Localiza commits tras un reset, al borrar una rama o al salir de un HEAD separado. Revisa los archivos en Adar y recupera el trabajo sin mover tu rama actual.',
    heading: 'Recupera commits perdidos en Git.',
    intro: 'Un reset puede dejar fuera de una rama commits que Git aún conserva en el disco. El reflog registra a qué commits apuntaban tus ramas locales y HEAD. Localiza el que buscas, comprueba los archivos y crea una rama en ese punto.',
    jump: 'Buscar un commit',
    alt: 'Adar agrupa siete commits perdidos tras un reset, el borrado de una rama y un HEAD separado. El commit seleccionado, 437a873, cambió src/checkout.ts.',
    caption: 'Un reset hizo retroceder main tres commits. Al crear una rama en 437a873 recuperas los tres sin mover main.',
    stepsTitle: 'Encuentra el commit anterior al reset.',
    steps: [
      ['Abre el clon original', 'En el equipo donde hiciste el cambio, elige <i>Repository → Recover Lost Commits…</i>. En <i>Lost commits</i>, busca el nombre de la rama y la hora del reset.', 'Recover Lost Commits…'],
      ['Comprueba los archivos', 'Selecciona un commit y revisa el mensaje, el autor y las diferencias. Aquí, el último commit antes del reset cambió <code>src/checkout.ts</code> para exigir dos noches de estancia los fines de semana.', 'Lost commits'],
      ['Crea una rama', 'Haz clic derecho en ese commit, elige <i>Create branch here…</i> y dale el nombre <code>recovered/checkout</code>. Comprueba el historial recuperado en el grafo antes de decidir qué integrar.', 'Create branch here…'],
    ],
    related: ['worktrees', 'Revisar la rama recuperada en un worktree aparte'],
    terminal: {
      title: 'Cómo leer el reflog de Git.',
      text: 'Busca la entrada justo debajo del reset en el reflog de HEAD. Sustituye <code>437a873</code> por el identificador de tu commit y revisa las diferencias. Ejecuta el último comando solo cuando lo hayas confirmado. Crea una rama nueva y deja tus archivos intactos.',
      docs: 'Documentación de git reflog',
    },
    questions: [
      ['¿Puedo recuperar una rama borrada?', 'Si Adar identifica el último commit de la rama, usa <i>Restore</i> junto a su nombre. Si hiciste commits con HEAD separado de una rama, crea una en el último commit que quieras conservar.'],
      ['¿Y si el commit no aparece?', 'Consulta <i>Every move</i> para ver los movimientos de la rama o de HEAD. Prueba <i>Look deeper</i> para buscar objetos que aún estén en el disco. El reflog es local y sus entradas caducan. Si Git ya eliminó el objeto, busca en otro clon o en una copia de seguridad.'],
      ['¿Sirve para recuperar cambios sin commit?', 'El reflog registra movimientos de referencias y no guarda una copia de cada edición. Para cambios que nunca llegaron a un commit, revisa los stashes, el historial local del editor y las copias de seguridad.'],
    ],
    cta: 'Encuentra el commit que te falta.',
  },
  eu: {
    title: 'Berreskuratu galdutako commitak eta ezabatutako adarrak | Adar',
    description: 'Bilatu galdutako commitak reset egin edo adar bat ezabatu ondoren. Berrikusi fitxategiak Adarren eta berreskuratu lana uneko adarra mugitu gabe.',
    heading: 'Berreskuratu galdutako commitak.',
    intro: 'Reset egin ondoren, adarretik kanpo geratutako commitak diskoan egon daitezke oraindik. Git reflogak tokiko adarrek eta HEADek lehen zer commiti egiten zioten erreferentzia jasotzen du. Bilatu commita, egiaztatu fitxategiak eta sortu adar bat puntu horretan.',
    jump: 'Bilatu commita',
    alt: 'Adarrek zazpi commit multzokatu ditu, reset baten ondoren, adar bat ezabatzean eta HEAD adarretik askatuta geratzean galdutakoak. Hautatutako 437a873 commitak src/checkout.ts aldatu zuen.',
    caption: 'Reset batek hiru commit atzeratu du main adarra. 437a873 puntuan adar bat sortuta, hirurak berreskuratuko dituzu main mugitu gabe.',
    stepsTitle: 'Bilatu resetaren aurreko commita.',
    steps: [
      ['Ireki jatorrizko klona', 'Aldaketa egin zenuen ordenagailuan, aukeratu <i>Repository → Recover Lost Commits…</i>. Bilatu adarraren izena eta resetaren ordua <i>Lost commits</i> ikuspegian.', 'Recover Lost Commits…'],
      ['Egiaztatu fitxategiak', 'Hautatu commit bat eta begiratu mezua, egilea eta aldaketak. Adibidean, resetaren aurreko azken commitak <code>src/checkout.ts</code> aldatu zuen, asteburuetan gutxienez bi gau erreserbatu behar izateko.', 'Lost commits'],
      ['Sortu adarra', 'Egin eskuineko klik commit horretan, aukeratu <i>Create branch here…</i> eta eman <code>recovered/checkout</code> izena. Begiratu berreskuratutako historia grafoan zer bateratu erabaki aurretik.', 'Create branch here…'],
    ],
    related: ['worktrees', 'Berrikusi berreskuratutako adarra beste worktree batean'],
    terminal: {
      title: 'Nola irakurri Git refloga.',
      text: 'Bilatu resetaren azpiko lehen sarrera HEADen reflogean. Ordeztu <code>437a873</code> zure commitarekin bat datorren identifikatzaileaz eta aztertu aldaketak. Exekutatu azken komandoa commita egiaztatutakoan bakarrik. Adar berri bat sortuko du, fitxategiak ukitu gabe.',
      docs: 'git reflogen dokumentazioa',
    },
    questions: [
      ['Ezabatutako adar bat berreskura dezaket?', 'Adarrek azken commita aurkitzen badu, erabili izenaren ondoko <i>Restore</i> aukera. HEAD adarretik askatuta zegoela commitak egin bazenituen, sortu adar bat gorde nahi duzun azken commitean.'],
      ['Zer egin commita agertzen ez bada?', 'Ikusi adarraren edo HEADen mugimenduak <i>Every move</i> atalean. Probatu <i>Look deeper</i> diskoan oraindik dauden objektuak bilatzeko. Refloga lokala da eta sarrerak iraungi egiten dira. Gitek objektua ezabatu badu, begiratu beste klon batean edo babeskopia batean.'],
      ['Commitik gabeko aldaketak ere berreskura daitezke?', 'Reflogak erreferentzien mugimenduak erregistratzen ditu. Ez du aldaketa bakoitzaren kopiarik gordetzen. Commitik egin ez bazenuen, begiratu stashak, editorearen tokiko historia eta babeskopiak.'],
    ],
    cta: 'Bilatu falta zaizun commita.',
  },
};

export const guides = { alternatives, comparison, worktrees, recovery, githubDesktop, sourcetree, freeGit, linux, mac, win } satisfies Record<GuideKey, Record<Locale, Guide>>;

// Keep the commands in the visual terminal and in the text edition identical.
export const examples = {
  worktrees: { doc: 'git-worktree', commands: ['git worktree add -b fix/checkout ../checkout-fix main', 'git worktree list'] },
  recovery: { doc: 'git-reflog', commands: ['git reflog show HEAD', 'git show 437a873', 'git branch recovered/checkout 437a873'] },
};

export const plainText = (text: string) => text.replace(/<[^>]+>/g, '');
