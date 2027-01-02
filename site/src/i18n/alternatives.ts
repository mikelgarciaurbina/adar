import type { Locale } from './config';
import type { Guide } from './guides';
import type { Client } from './comparisons';

// Official desktop builds only. Free means ongoing professional work with private
// remotes, without a trial or special eligibility. The Git host bills separately.
const all = ['Linux', 'macOS', 'Windows'];
const desktop = ['macOS', 'Windows'];
export const products: Record<Client, { systems: string[]; free: boolean }> = {
  adar: { systems: all, free: true },
  fork: { systems: desktop, free: false },
  githubDesktop: { systems: desktop, free: true },
  comparison: { systems: all, free: false },
  smartgit: { systems: all, free: false },
  sourcetree: { systems: desktop, free: true },
  tower: { systems: desktop, free: false },
};
export const clients = Object.keys(products) as Client[];
export const systems = all;

interface Alternatives extends Guide {
  directory: {
    filters: [system: string, any: string, free: string, count: string];
    headings: [client: string, cost: string, branches: string, review: string];
    method: string;
    rows: Record<Client, [fit: string, cost: string, branches: string, review: string]>;
    more: string;
  };
}

export const alternatives: Record<Locale, Alternatives> = {
  en: {
    title: '7 Git clients compared for Linux, Mac and Windows | Adar',
    description: 'Compare Adar, Fork, GitHub Desktop, GitKraken, SmartGit, Sourcetree and Tower. Filter by OS and the cost of using private repositories at work.',
    heading: 'Which Git client fits your workflow?',
    intro: 'For a private repository at work, Adar, GitHub Desktop and Sourcetree are free. Of those three, Adar ships an official Linux build. On Mac and Windows, start with GitHub Desktop for multiple GitHub accounts or Sourcetree for Git-flow.',
    jump: 'Compare all 7',
    directory: {
      filters: ['Operating system', 'All', 'Free for private repos at work', 'Clients shown'],
      headings: ['Git client', 'License and private remotes', 'Branches and AI tools', 'Pull requests'],
      method: 'Adar publishes this comparison using product documentation, release notes and the Atlassian community’s worktree advice. Filters cover official builds and ongoing commercial use with private remotes. Prices are standard rates in the currencies shown, excluding trials, discounts and special programs. Hosting and AI services may cost extra.',
      rows: {
        adar: ['Review before a push', 'Free under MIT. Mac builds require Apple silicon. Linux and Windows builds are x64.', 'One tab per worktree. Run Claude Code or Codex and copy line notes back to the agent. With Adar on a Mac, answer it from your phone too.', 'Review in the app on GitHub, GitLab, Bitbucket and Azure DevOps. See what changed since your last review.'],
        fork: ['Visual interactive rebase', 'US$59.99 once for one user on up to three machines. Free evaluation.', 'Check out a branch as a worktree. On Mac, use Claude or Codex for code review.', 'Start a pull request from Fork. On Windows you can also use Quick Launch.'],
        githubDesktop: ['Multiple GitHub accounts', 'Free under MIT. A community fork maintains separate Linux builds.', 'Create and rename worktrees. Copilot in Desktop 4.0 can split selected edits into commits.', 'Check out a GitHub pull request, inspect the diff and rerun checks.'],
        comparison: ['Team planning in Launchpad', 'Community covers local and public repos. Private remotes need Pro or higher. Pro lists at €8 per seat per month, billed annually.', 'Each agent session gets a worktree. Session visibility on private repos requires a paid plan.', 'Track issues and pull requests together. Open reviews in GitKraken Code Review on GitKraken.dev.'],
        smartgit: ['Dedicated agent worktrees', 'Free for eligible non-commercial use. Commercial plans from US$5 per user per month or a perpetual license.', 'Run Claude or Codex in a dedicated worktree by default. Git Flow is built in.', 'Approve GitHub pull requests in the Standard window. Use the Log window for comments.'],
        sourcetree: ['Git-flow and Mercurial', 'Free. Choose the bundled Git or your system Git.', 'Use Git-flow for releases. The community suggests separate bookmarks for worktrees created with Git. We found no documented agent launcher.', 'Start a Bitbucket pull request on Mac or Windows.'],
        tower: ['Cloud and self-hosted services', 'Annual subscription. Basic costs US$69 per user per year. The Pro trial lasts 30 days.', 'Manage worktrees. On Mac, open an agent’s uncommitted changes with gittower working-copy.', 'Basic covers cloud services. For GitHub Enterprise or self-hosted GitLab integration, choose Pro or higher.'],
      },
      more: 'Compare two clients in detail',
    },
    stepsTitle: 'Try the same task in two clients.',
    alt: 'Adar’s Files view: the repository’s files on the left and src/card/charge.ts open in the middle, with marks on the lines that changed, and Claude Code’s terminal below.',
    caption: 'The terminal, the graph and the files share one window. In the client you use now, how many programs does the same task take?',
    steps: [
      ['Open a familiar clone', 'Check the current branch and uncommitted files. Fetch from your private remote to confirm access. Finish any merge or rebase in the client where you started it.', 'Fetch'],
      ['Interrupt your work', 'With edits still pending, open a second branch in its own worktree. Check whether you can find both folders and switch back without stashing.', 'Worktrees'],
      ['Return to a review', 'Pick a pull request that changed after your first review. Find the new lines, the author’s reply and the test results. Which steps required another window?', 'Since your review'],
    ],
    related: ['agents', 'Try a review before the first commit in Adar'],
    questions: [
      ['Which free Git GUI works with private repositories on Linux?', 'Adar offers an AppImage and a DEB for Linux x86-64, including for commercial work. GitHub Desktop also has a Linux community fork. GitKraken Community covers public remotes, and SmartGit limits free use to qualifying projects.'],
      ['Can I buy a desktop Git client without a subscription?', 'Fork sells a one-time license for Mac and Windows. SmartGit offers perpetual licenses and also runs on Linux. Check the update terms before buying.'],
      ['Which Git client should I use with Claude Code or Codex?', 'Choose Adar to review uncommitted changes and copy feedback into the chat. GitKraken creates a worktree for each session. SmartGit uses a dedicated worktree by default. If you already run your agent in a terminal, compare how each client displays the resulting diff.'],
      ['Do I need a different client for GitLab or Bitbucket?', 'Any client that can access your Git remote can handle commits and pushes. For a review inside the app, check your exact host and plan. Adar supports GitLab.com, self-managed GitLab, Bitbucket Cloud and Bitbucket Data Center.'],
      ['Will I have to migrate my repositories?', 'On the same machine, open the existing Git folder in the new app. Your branches, stashes and commits stay there. Check sign-in, SSH access and commit identity separately. Client preferences do not travel with the clone.'],
    ],
    cta: 'Try Adar with your own repository.',
  },
  es: {
    title: 'Comparativa de 7 clientes Git para Linux, Mac y Windows | Adar',
    description: 'Compara Adar, Fork, GitHub Desktop, GitKraken, SmartGit, Sourcetree y Tower. Filtra por sistema y por uso gratuito de repositorios privados en el trabajo.',
    heading: '¿Qué cliente Git te conviene?',
    intro: 'Adar, GitHub Desktop y Sourcetree son gratuitos para trabajar con repositorios privados. De los tres, Adar ofrece una versión oficial para Linux. En Mac y Windows, prueba GitHub Desktop si usas varias cuentas de GitHub o Sourcetree si sigues Git-flow.',
    jump: 'Ver los 7 clientes',
    directory: {
      filters: ['Sistema operativo', 'Todos', 'Repositorios privados gratis en el trabajo', 'Clientes visibles'],
      headings: ['Cliente Git', 'Licencia y remotos privados', 'Ramas y herramientas de IA', 'Pull requests'],
      method: 'Adar publica esta comparativa a partir de documentación oficial, notas de versión y una recomendación de la comunidad de Atlassian sobre worktrees. Los filtros cubren versiones oficiales y uso comercial continuado con remotos privados. Mostramos las tarifas habituales en la moneda indicada, sin pruebas, descuentos ni programas especiales. El alojamiento y los servicios de IA pueden tener costes aparte.',
      rows: {
        adar: ['Revisar antes del push', 'Gratis con licencia MIT. En Mac requiere Apple Silicon. En Linux y Windows, x64.', 'Una pestaña por worktree. Ejecuta Claude Code o Codex y copia los comentarios por línea al chat del agente. Con Adar en un Mac, contéstale también desde el móvil.', 'Revisa en la aplicación con GitHub, GitLab, Bitbucket y Azure DevOps. Consulta qué ha cambiado desde tu última revisión.'],
        fork: ['Rebase interactivo visual', 'Pago único de 59,99 US$ por usuario, hasta tres equipos. Prueba gratuita.', 'Abre una rama en un worktree. En Mac puedes revisar código con Claude o Codex.', 'Inicia una pull request desde Fork. En Windows también puedes usar Quick Launch.'],
        githubDesktop: ['Varias cuentas de GitHub', 'Gratis con licencia MIT. Un fork de la comunidad mantiene versiones para Linux.', 'Crea y renombra worktrees. Copilot en Desktop 4.0 puede repartir los cambios seleccionados en varios commits.', 'Abre una pull request de GitHub, inspecciona las diferencias y vuelve a ejecutar las comprobaciones.'],
        comparison: ['Planificar en Launchpad', 'Community cubre repositorios locales y públicos. Los remotos privados requieren Pro o superior. Pro cuesta 8 € al mes por usuario con pago anual.', 'Cada sesión de agente tiene su worktree. La vista de sesiones en repositorios privados requiere un plan de pago.', 'Agrupa incidencias y pull requests. Abre las revisiones en GitKraken Code Review, en GitKraken.dev.'],
        smartgit: ['Worktrees para agentes', 'Gratis para ciertos usos no comerciales. Uso profesional desde 5 US$ por usuario al mes o con licencia perpetua.', 'Claude y Codex usan un worktree propio de forma predeterminada. Incluye Git Flow.', 'Aprueba pull requests de GitHub en la ventana Standard. Escribe comentarios en la ventana Log.'],
        sourcetree: ['Git-flow y Mercurial', 'Gratis. Elige entre el Git incluido y el del sistema.', 'Usa Git-flow y añade como marcadores los worktrees que crees con Git, como propone la comunidad. No encontramos un lanzador de agentes documentado.', 'Inicia una pull request de Bitbucket en Mac o Windows.'],
        tower: ['Nube y servidores propios', 'Suscripción anual. Basic cuesta 69 US$ por usuario al año. La prueba de Pro dura 30 días.', 'Gestiona worktrees. En Mac, abre los cambios pendientes del agente con gittower working-copy.', 'Basic cubre servicios en la nube. La integración con GitHub Enterprise o GitLab en tu servidor requiere Pro o superior.'],
      },
      more: 'Compara dos clientes en detalle',
    },
    stepsTitle: 'Prueba la misma tarea en dos clientes.',
    alt: 'La vista Files de Adar: los archivos del repositorio a la izquierda y src/card/charge.ts abierto en el centro, con marcas en las líneas que han cambiado, y la terminal de Claude Code debajo.',
    caption: 'La terminal, el grafo y los archivos comparten ventana. En el cliente que usas ahora, ¿cuántos programas te hacen falta para la misma tarea?',
    steps: [
      ['Abre un clon conocido', 'Comprueba la rama actual y los archivos sin confirmar. Haz fetch del remoto privado para verificar el acceso. Termina cualquier merge o rebase en el cliente donde lo empezaste.', 'Fetch'],
      ['Interrumpe el trabajo', 'Con cambios pendientes, abre otra rama en su propio worktree. Comprueba si puedes localizar las dos carpetas y volver a la primera sin hacer stash.', 'Worktrees'],
      ['Retoma una revisión', 'Busca una pull request que haya cambiado desde tu primera revisión. Localiza las líneas nuevas, la respuesta del autor y el resultado de las pruebas. ¿En qué pasos necesitaste otra ventana?', 'Since your review'],
    ],
    related: ['agents', 'Probar una revisión en Adar antes del primer commit'],
    questions: [
      ['¿Qué cliente Git gratuito admite repositorios privados en Linux?', 'Adar ofrece AppImage y DEB para Linux x86-64, también para uso comercial. GitHub Desktop tiene un fork de la comunidad para Linux. GitKraken Community cubre remotos públicos y SmartGit limita el uso gratuito a determinados proyectos.'],
      ['¿Puedo comprar un cliente Git sin suscripción?', 'Fork ofrece una licencia de pago único para Mac y Windows. SmartGit tiene licencias perpetuas y también funciona en Linux. Revisa las condiciones de las actualizaciones antes de comprar.'],
      ['¿Qué cliente Git elijo para Claude Code o Codex?', 'Adar te permite revisar cambios antes del commit y copiar los comentarios al chat. GitKraken crea un worktree por sesión. SmartGit usa un worktree propio de forma predeterminada. Si ya ejecutas el agente en una terminal, compara cómo muestra cada cliente los cambios que produce.'],
      ['¿Necesito otro cliente para GitLab o Bitbucket?', 'Puedes hacer commits y push con cualquier cliente que tenga acceso al remoto. Para revisar código dentro de la aplicación, comprueba el servidor y el plan concretos. Adar admite GitLab.com, GitLab en tu servidor, Bitbucket Cloud y Bitbucket Data Center.'],
      ['¿Tengo que migrar mis repositorios?', 'En el mismo equipo, abre la carpeta de Git en el nuevo cliente. Las ramas, los stashes y los commits siguen ahí. Comprueba la sesión, el acceso SSH y la identidad de los commits por separado. Las preferencias de cada aplicación se guardan fuera del clon.'],
    ],
    cta: 'Prueba Adar con tu repositorio.',
  },
  eu: {
    title: '7 Git bezero alderatuta Linux, Mac eta Windowserako | Adar',
    description: 'Alderatu Adar, Fork, GitHub Desktop, GitKraken, SmartGit, Sourcetree eta Tower. Iragazi sistemaren arabera eta ikusi zein diren doakoak lanean biltegi pribatuak erabiltzeko.',
    heading: 'Zein Git bezero komeni zaizu?',
    intro: 'Adar, GitHub Desktop eta Sourcetree doakoak dira lanean biltegi pribatuak erabiltzeko. Hiruretatik Adarrek du Linuxerako bertsio ofiziala. Macen eta Windowsen, probatu GitHub Desktop GitHubeko hainbat kontu badituzu edo Sourcetree Git-flow erabiltzen baduzu.',
    jump: 'Alderatu 7 bezeroak',
    directory: {
      filters: ['Sistema eragilea', 'Denak', 'Doan lanean biltegi pribatuak erabiltzeko', 'Ikusgai dauden bezeroak'],
      headings: ['Git bezeroa', 'Lizentzia eta urruneko biltegi pribatuak', 'Adarrak eta AAko tresnak', 'Pull requestak'],
      method: 'Adarrek dokumentazio ofiziala, bertsioen oharrak eta Atlassianen komunitatearen worktreeei buruzko gomendioa erabili ditu alderaketa honetarako. Iragazkiak mahaigaineko bertsio ofizialak eta urruneko biltegi pribatuekin ohiko erabilera komertziala hartzen ditu kontuan. Prezioak ohiko tarifak dira, adierazitako monetan, probaldiak, deskontuak eta programa bereziak kontuan hartu gabe. Ostalaritzak eta AAko zerbitzuek aparteko kostuak izan ditzakete.',
      rows: {
        adar: ['Igo aurretik berrikusteko', 'Doan MIT lizentziarekin. Macen Apple Silicon behar duzu eta Linuxen eta Windowsen x64.', 'Fitxa bana worktree bakoitzeko. Exekutatu Claude Code edo Codex eta kopiatu lerroetako oharrak agentearen txatera. Adar Mac batean baduzu, erantzun mugikorretik ere.', 'Berrikusi aplikazioan bertan GitHub, GitLab, Bitbucket eta Azure DevOps zerbitzuetan. Ikusi azken berrikuspenetik zer aldatu den.'],
        fork: ['Rebase interaktibo bisuala', '59,99 US$ behin ordainduta erabiltzaile bakoitzeko, gehienez hiru ordenagailutan. Doako probaldia.', 'Ireki adarra worktree batean. Macen Claude edo Codex erabil ditzakezu kodea berrikusteko.', 'Hasi pull request bat Forketik. Windowsen Quick Launch ere erabil dezakezu.'],
        githubDesktop: ['GitHubeko hainbat kontu', 'Doan MIT lizentziarekin. Komunitatearen fork batek Linuxerako bertsioak mantentzen ditu.', 'Sortu eta berrizendatu worktreeak. Desktop 4.0n Copilotek hautatutako aldaketak hainbat commitetan bana ditzake.', 'Ireki GitHubeko pull request bat, aztertu aldaketak eta exekutatu egiaztapenak berriro.'],
        comparison: ['Talde lana Launchpaden', 'Community doakoa da biltegi lokaletarako eta publikoetarako. Urruneko pribatuetarako Pro edo goragoko plan bat behar da. Pro planak 8 € balio du hilean erabiltzaileko, urtean behin ordainduta.', 'Worktree bana agentearen saio bakoitzeko. Biltegi pribatuetako saioen ikuspegiak ordainpeko plana behar du.', 'Bildu zereginak eta pull requestak. Ireki berrikuspenak GitKraken Code Review tresnan, GitKraken.dev webgunean.'],
        smartgit: ['Agenteentzako worktreeak', 'Doan merkataritzaz kanpoko zenbait erabileratarako. Lanerako, hilean 5 US$-tik aurrera erabiltzaile bakoitzeko edo betiko lizentziarekin.', 'Claude eta Codex berezko worktree batean exekutatzen dira lehenespenez. Git Flow dakar.', 'Onartu GitHubeko pull requestak Standard leihoan. Idatzi iruzkinak Log leihoan.'],
        sourcetree: ['Git-flow eta Mercurial', 'Doan. Aukeratu aplikazioaren Git edo sistemakoa.', 'Erabili Git-flow eta gehitu Gitekin sortutako worktreeak laster-marka gisa, komunitateak proposatu bezala. Ez dugu agenteak abiarazteko aukerarik aurkitu dokumentazioan.', 'Hasi Bitbucketeko pull request bat Macen edo Windowsen.'],
        tower: ['Hodeia eta zerbitzari propioak', 'Urteko harpidetza. Basic planak 69 US$ balio du urtean erabiltzaileko. Pro probaldiak 30 egun irauten du.', 'Kudeatu worktreeak. Macen, ireki agentearen commitik gabeko aldaketak gittower working-copy komandoarekin.', 'Basic planak hodeiko zerbitzuak hartzen ditu. GitHub Enterprise edo zerbitzari propioko GitLab integratzeko Pro edo goragoko plan bat behar da.'],
      },
      more: 'Alderatu bi bezero xehetasunez',
    },
    stepsTitle: 'Probatu zeregin bera bi bezerotan.',
    alt: 'Adarren Files ikuspegia: biltegiko fitxategiak ezkerrean eta src/card/charge.ts irekita erdian, aldatutako lerroak markatuta, eta Claude Coderen terminala behean.',
    caption: 'Terminalak, grafoak eta fitxategiek leiho bera partekatzen dute. Orain erabiltzen duzun bezeroan, zenbat programa behar dituzu lan bererako?',
    steps: [
      ['Ireki ezagutzen duzun klona', 'Egiaztatu uneko adarra eta gordetzeko dituzun fitxategiak. Egin fetch urruneko biltegi pribatutik sarbidea egiaztatzeko. Amaitu mergea edo rebasea hasi zenuen bezeroan.', 'Fetch'],
      ['Utzi lana une batez', 'Aldaketak gorde aurretik, ireki beste adar bat bere worktreean. Begiratu bi karpetak aurkitu eta lehenengora itzul zaitezkeen stashik egin gabe.', 'Worktrees'],
      ['Ekin berriro berrikuspenari', 'Bilatu lehen berrikuspenetik aldatu den pull request bat. Aurkitu lerro berriak, egilearen erantzuna eta proben emaitzak. Zein urratsetan behar izan duzu beste leiho bat?', 'Since your review'],
    ],
    related: ['agents', 'Probatu berrikuspen bat Adarren lehen commita egin aurretik'],
    questions: [
      ['Zein doako Git bezerok onartzen ditu biltegi pribatuak Linuxen?', 'Adarrek AppImage eta DEB eskaintzen ditu x86-64 Linuxerako, erabilera komertzialerako ere bai. GitHub Desktopek komunitatearen fork bat dauka Linuxerako. GitKraken Communityk urruneko biltegi publikoak hartzen ditu eta SmartGit doakoa da proiektu jakin batzuetarako.'],
      ['Eros dezaket Git bezero bat harpidetzarik gabe?', 'Forkek behin ordaintzeko lizentzia eskaintzen du Mac eta Windowserako. SmartGitek betiko lizentziak ditu eta Linuxen ere badabil. Begiratu eguneratzeen baldintzak erosi aurretik.'],
      ['Zein Git bezero aukeratu Claude Code edo Codex erabiltzeko?', 'Adarren aldaketak commita egin aurretik berrikusi eta oharrak txatera kopia ditzakezu. GitKrakenek worktree bana sortzen du saio bakoitzeko. SmartGitek berezko worktree bat erabiltzen du lehenespenez. Agentea terminalean erabiltzen baduzu, alderatu nola erakusten dituen bezero bakoitzak aldaketak.'],
      ['Beste bezero bat behar dut GitLab edo Bitbucket erabiltzeko?', 'Urruneko biltegirako sarbidea duen edozein bezerorekin egin ditzakezu commitak eta igo. Kodea aplikazioan berrikusteko, egiaztatu zerbitzaria eta plana. Adarrek GitLab.com, zerbitzari propioko GitLab, Bitbucket Cloud eta Bitbucket Data Center onartzen ditu.'],
      ['Biltegiak migratu behar ditut?', 'Ordenagailu berean, ireki Git karpeta bezero berrian. Adarrak, stashak eta commitak bertan geratzen dira. Egiaztatu saioa, SSH sarbidea eta commiten egilearen datuak banaka. Aplikazioaren hobespenak klonetik kanpo gordetzen dira.'],
    ],
    cta: 'Probatu Adar zure biltegiarekin.',
  },
};
