// The page of Adar for phones and tablets. Only what the published app does; its own words stay English.
// Steps and permissions follow Settings → Mobile in the desktop app. Strings may contain trusted inline HTML (set:html).
import type { Locale } from './config';

const tailscale = 'https://tailscale.com/download';

const en = {
  meta: {
    title: 'Adar for iPhone, iPad and Android | Claude Code and Codex from your phone',
    description: 'See which agent on your Mac needs you, allow or reject what Claude Code asks, read every changed line and commit it from your phone or tablet. Free.',
  },
  stores: { aria: 'Get the app', apple: 'Download on the App Store', google: 'Get it on Google Play' },
  hero: {
    title: 'Your agents, in your pocket.',
    lede: 'They keep running on your Mac. From your phone you see who needs you, answer, read what changed and commit it.',
    needs: 'Free for iPhone, iPad and Android. Needs a Mac with Adar, and Tailscale on both devices.',
    how: 'How to link it',
    alts: [
      'Adar on an iPhone: two agents need an answer, one is working and one has finished, each with its project and branch.',
      'Claude Code asks for permission to run npm test. The card shows the exact command, with Reject and Allow once.',
      'The diff of payments.ts on an iPhone, with the added and removed lines in colour and a button to stage the file.',
    ],
  },
  work: {
    title: 'From the question to the commit.',
    text: 'The same terminals and the same repositories you left open on the Mac.',
    items: [
      ['Answer the one that waits', 'One list with every agent, the ones that need you first. When Claude Code asks for permission, read the exact command and allow it once or reject it. For anything else, write in its own terminal and press <i>Send</i>. You can attach a picture too.', 'The terminal of Claude Code on an iPhone, finished and ready for the next message, with the Write and Send buttons.'],
      ['Read it, then commit', 'See which files changed since you last asked for something. Stage a file or only the part you want, write the message and commit. The button beside it also pushes.', 'A new commit on an iPhone with its message, its two files and the buttons Commit and push and Commit.'],
      ['Find your place', 'The commit graph, with its branches, merges and worktrees. Pull, push, merge, rebase, solve a conflict, or open a file and fix one line.', 'The commit graph of a project on an iPhone, with six branches in their colours and two files without a commit.'],
      ['Finish the review', 'Pull requests from GitHub, GitLab, Bitbucket and Azure DevOps, with the accounts already set up on your Mac. Read the checks and the threads, reply, approve or merge.', 'A pull request on an iPhone: three checks passed, one open thread and the buttons Merge and Review.'],
    ],
  },
  tablet: {
    title: 'On a tablet, side by side.',
    text: 'Up to three panels: your agents, the terminal and what changed. On a foldable, each side of the fold has its own.',
    alt: 'Adar on an iPad: the list of agents on the left, Claude Code asking for permission in the middle and the files it changed on the right.',
  },
  connect: {
    title: 'Link it once.',
    text: 'Each phone or tablet is approved on your Mac, and connects by itself from then on.',
    steps: [
      ['Install Tailscale on both', `It joins your Mac and your phone in a private network of your own. Sign in with the same account on each. <a class="link" href="${tailscale}">Get Tailscale</a>`],
      ['Turn it on in Adar', 'On the Mac, open <i>Settings → Mobile</i>, press <i>Allow and enable</i> and then <i>Show QR code</i>.'],
      ['Scan the code', 'Check that both screens show the same six digits. No camera? Type the address, the fingerprint and the code.'],
      ['Choose what it may do', 'All your projects or only some, and in each one <i>Read</i>, <i>Edit</i> and <i>Run &amp; publish</i>. Answering agents and committing need the last one. Change it on the Mac whenever you want.'],
    ],
  },
  own: {
    title: 'Straight to your Mac.',
    text: 'There is no Adar account and no Adar server in between. Your files, your terminals and Git stay on the Mac. The app shows them over your own Tailscale network, encrypted.',
    privacy: 'Read the privacy policy',
    ticks: [
      'Off until you turn it on in the Mac’s settings',
      'Every device needs your approval, and you can revoke it',
      'Whoever is at the Mac has priority over the keyboard',
      'No ads and no tracking',
    ],
  },
  questions: [
    ['Does it work without a Mac?', 'No. The app shows and controls the Adar that runs on your Mac. Adar on Windows or Linux cannot be linked.'],
    ['What if the Mac goes to sleep?', 'The connection stops until it wakes up. In Settings → Mobile you can keep it awake while you share it, always or only on power. You can close Adar’s window and lock the screen. Closing the lid may disconnect your phone, and quitting Adar does.'],
    ['Will my phone notify me when an agent needs me?', 'Only while the app is open: it does not send push notifications. When you open it, the agents that wait for you come first.'],
    ['Which agents can I use?', 'The ones Adar runs on your Mac: Claude Code, Codex, Gemini CLI and Grok, and your own shell. The card to allow or reject a request is for Claude Code sessions started with Adar’s button, once you turn on Answer live requests in Settings → Mobile. You answer the others in their terminal.'],
    ['Can the phone run any command on my Mac?', 'Only if you give it Run & publish, which is also what it needs to answer agents, commit and push. That permission runs commands as your Mac’s user, even outside the folders you share, so give it only to devices you trust. Without it, the phone can read, or read and edit files.'],
    ['What does it cost?', 'The app is free, and so is Adar. Tailscale is a separate service, with its own account and plans.'],
  ],
  cta: {
    title: 'It starts on your Mac.',
    text: 'Install Adar there first, then the app on your phone.',
    download: 'Download Adar for Mac',
  },
  legal: 'Apple, the Apple logo, iPhone, iPad and Mac are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC. Claude Code, Codex, Gemini CLI, Grok and Tailscale belong to their owners. Adar is an independent project and is not affiliated with them.',
};

export type MobileContent = typeof en;

const es: MobileContent = {
  meta: {
    title: 'Adar para iPhone, iPad y Android | Claude Code y Codex desde el móvil',
    description: 'Mira qué agente de tu Mac te necesita, acepta o rechaza lo que pide Claude Code, lee cada línea cambiada y haz commit desde el móvil o la tableta. Gratis.',
  },
  stores: { aria: 'Consigue la app', apple: 'Consíguelo en el App Store', google: 'Disponible en Google Play' },
  hero: {
    title: 'Tus agentes, en el bolsillo.',
    lede: 'Siguen trabajando en tu Mac. Desde el móvil ves quién te necesita, le contestas, lees qué ha cambiado y haces commit.',
    needs: 'Gratis para iPhone, iPad y Android. Necesita un Mac con Adar, y Tailscale en los dos dispositivos.',
    how: 'Cómo vincularla',
    alts: [
      'Adar en un iPhone: dos agentes necesitan una respuesta, uno trabaja y otro ha terminado, cada uno con su proyecto y su rama.',
      'Claude Code pide permiso para ejecutar npm test. La tarjeta muestra el comando exacto, con Reject y Allow once.',
      'El diff de payments.ts en un iPhone, con las líneas añadidas y quitadas en color y un botón para preparar el archivo.',
    ],
  },
  work: {
    title: 'De la pregunta al commit.',
    text: 'Las mismas terminales y los mismos repositorios que dejaste abiertos en el Mac.',
    items: [
      ['Contesta al que espera', 'Una lista con todos los agentes, primero los que te necesitan. Cuando Claude Code pide permiso, lees el comando exacto y lo permites una vez o lo rechazas. Para lo demás, escribes en su propia terminal y pulsas <i>Send</i>. También puedes adjuntar una imagen.', 'La terminal de Claude Code en un iPhone, que ha terminado y espera el siguiente mensaje, con los botones Write y Send.'],
      ['Léelo y haz commit', 'Mira qué archivos han cambiado desde lo último que le pediste. Prepara un archivo o solo la parte que quieras, escribe el mensaje y haz commit. El botón de al lado también hace push.', 'Un commit nuevo en un iPhone con su mensaje, sus dos archivos y los botones Commit and push y Commit.'],
      ['Sitúate', 'El grafo de commits, con sus ramas, merges y worktrees. Haz pull, push, merge o rebase, resuelve un conflicto, o abre un archivo y corrige una línea.', 'El grafo de commits de un proyecto en un iPhone, con seis ramas de colores y dos archivos sin commit.'],
      ['Termina la revisión', 'Pull requests de GitHub, GitLab, Bitbucket y Azure DevOps, con las cuentas que ya tienes en el Mac. Lee los checks y los hilos, responde, aprueba o haz merge.', 'Un pull request en un iPhone: tres checks correctos, un hilo abierto y los botones Merge y Review.'],
    ],
  },
  tablet: {
    title: 'En una tableta, todo a la vista.',
    text: 'Hasta tres paneles: tus agentes, la terminal y lo que ha cambiado. En un plegable, cada lado del pliegue tiene el suyo.',
    alt: 'Adar en un iPad: la lista de agentes a la izquierda, Claude Code pidiendo permiso en el centro y los archivos que ha cambiado a la derecha.',
  },
  connect: {
    title: 'Vincúlala una vez.',
    text: 'Cada móvil o tableta se aprueba en tu Mac, y a partir de ahí se conecta solo.',
    steps: [
      ['Instala Tailscale en los dos', `Une tu Mac y tu móvil en una red privada tuya. Inicia sesión con la misma cuenta en ambos. <a class="link" href="${tailscale}">Consigue Tailscale</a>`],
      ['Actívalo en Adar', 'En el Mac, abre <i>Settings → Mobile</i>, pulsa <i>Allow and enable</i> y después <i>Show QR code</i>.'],
      ['Escanea el código', 'Comprueba que las dos pantallas muestran las mismas seis cifras. ¿Sin cámara? Escribe la dirección, la huella y el código.'],
      ['Elige qué puede hacer', 'Todos tus proyectos o solo algunos, y en cada uno <i>Read</i>, <i>Edit</i> y <i>Run &amp; publish</i>. Contestar a los agentes y hacer commit necesitan el último. Cámbialo en el Mac cuando quieras.'],
    ],
  },
  own: {
    title: 'Directa a tu Mac.',
    text: 'No hay cuenta de Adar ni servidor de Adar por medio. Tus archivos, tus terminales y Git siguen en el Mac. La app te los enseña por tu propia red de Tailscale, con cifrado.',
    privacy: 'Lee la política de privacidad',
    ticks: [
      'Apagado hasta que lo actives en los ajustes del Mac',
      'Cada dispositivo necesita tu aprobación, y puedes retirársela',
      'Quien está en el Mac tiene prioridad sobre el teclado',
      'Sin anuncios y sin rastreo',
    ],
  },
  questions: [
    ['¿Funciona sin un Mac?', 'No. La app muestra y controla el Adar que se ejecuta en tu Mac. Adar en Windows o Linux no se puede vincular.'],
    ['¿Y si el Mac entra en reposo?', 'La conexión se corta hasta que despierte. En Settings → Mobile puedes mantenerlo despierto mientras lo compartes, siempre o solo con el cargador. Puedes cerrar la ventana de Adar y bloquear la pantalla. Cerrar la tapa puede desconectar el móvil, y salir de Adar lo desconecta.'],
    ['¿Me avisará el móvil cuando un agente me necesite?', 'Solo con la app abierta: no envía notificaciones push. Al abrirla, los agentes que te esperan salen los primeros.'],
    ['¿Qué agentes puedo usar?', 'Los que Adar ejecuta en tu Mac: Claude Code, Codex, Gemini CLI y Grok, y tu propio shell. La tarjeta para permitir o rechazar es para las sesiones de Claude Code lanzadas con el botón de Adar, cuando activas Answer live requests en Settings → Mobile. A los demás les contestas en su terminal.'],
    ['¿Puede el móvil ejecutar cualquier comando en mi Mac?', 'Solo si le das Run & publish, que es también lo que necesita para contestar a los agentes y hacer commit y push. Ese permiso ejecuta comandos con tu usuario del Mac, incluso fuera de las carpetas que compartes, así que dáselo solo a dispositivos de confianza. Sin él, el móvil puede leer, o leer y editar archivos.'],
    ['¿Cuánto cuesta?', 'La app es gratis, y Adar también. Tailscale es un servicio aparte, con su propia cuenta y sus planes.'],
  ],
  cta: {
    title: 'Empieza en tu Mac.',
    text: 'Instala Adar ahí primero, y después la app en el móvil.',
    download: 'Descargar Adar para Mac',
  },
  legal: 'Apple, el logotipo de Apple, iPhone, iPad y Mac son marcas de Apple Inc., registradas en EE. UU. y en otros países. App Store es una marca de servicio de Apple Inc. Google Play y el logotipo de Google Play son marcas de Google LLC. Claude Code, Codex, Gemini CLI, Grok y Tailscale pertenecen a sus dueños. Adar es un proyecto independiente y no está afiliado a ellos.',
};

const eu: MobileContent = {
  meta: {
    title: 'Adar iPhone, iPad eta Androiderako | Claude Code eta Codex mugikorretik',
    description: 'Ikusi zure Maceko zein agentek behar zaituen, onartu edo baztertu Claude Codek eskatzen duena, irakurri aldatutako lerroak eta egin commita mugikorretik. Doan.',
  },
  stores: { aria: 'Eskuratu aplikazioa', apple: 'Deskargatu App Storetik', google: 'Deskargatu Google Playtik' },
  hero: {
    title: 'Zure agenteak, poltsikoan.',
    lede: 'Zure Macen jarraitzen dute lanean. Mugikorretik ikusten duzu nork behar zaituen, erantzun, zer aldatu den irakurri eta commita egiten duzu.',
    needs: 'Doan iPhone, iPad eta Androiderako. Adar duen Mac bat behar du, eta Tailscale bi gailuetan.',
    how: 'Nola lotu',
    alts: [
      'Adar iPhone batean: bi agentek erantzuna behar dute, bat lanean ari da eta beste batek amaitu du, bakoitza bere proiektu eta adarrarekin.',
      'Claude Codek npm test exekutatzeko baimena eskatzen du. Txartelak komando zehatza erakusten du, Reject eta Allow once botoiekin.',
      'payments.ts fitxategiaren diffa iPhone batean, gehitutako eta kendutako lerroak kolorez eta fitxategia prestatzeko botoia.',
    ],
  },
  work: {
    title: 'Galderatik commitera.',
    text: 'Macen irekita utzi zenituen terminal eta biltegi berberak.',
    items: [
      ['Erantzun zain dagoenari', 'Agente guztiak zerrenda batean, behar zaituztenak lehenengo. Claude Codek baimena eskatzen duenean, komando zehatza irakurri eta behin baimendu edo baztertu egiten duzu. Gainerakorako, idatzi haren terminalean eta sakatu <i>Send</i>. Irudi bat ere erantsi dezakezu.', 'Claude Coderen terminala iPhone batean, amaituta eta hurrengo mezuaren zain, Write eta Send botoiekin.'],
      ['Irakurri eta egin commita', 'Ikusi zein fitxategi aldatu diren azken eskaeratik. Prestatu fitxategi bat edo nahi duzun zatia bakarrik, idatzi mezua eta egin commita. Ondoko botoiak push ere egiten du.', 'Commit berri bat iPhone batean, bere mezuarekin, bi fitxategiekin eta Commit and push eta Commit botoiekin.'],
      ['Kokatu zaitez', 'Commit grafoa, adar, merge eta worktreeekin. Egin pull, push, merge edo rebase, konpondu gatazka bat, edo ireki fitxategi bat eta zuzendu lerro bat.', 'Proiektu baten commit grafoa iPhone batean, sei adar koloretan eta commitik gabeko bi fitxategi.'],
      ['Amaitu berrikuspena', 'GitHub, GitLab, Bitbucket eta Azure DevOpseko pull requestak, Macen dagoeneko dituzun kontuekin. Irakurri egiaztapenak eta hariak, erantzun, onartu edo egin merge.', 'Pull request bat iPhone batean: hiru egiaztapen gaindituta, hari bat irekita eta Merge eta Review botoiak.'],
    ],
  },
  tablet: {
    title: 'Tabletan, dena begi-bistan.',
    text: 'Hiru panel gehienez: zure agenteak, terminala eta aldatu dena. Gailu tolesgarrietan, tolesduraren alde bakoitzak berea du.',
    alt: 'Adar iPad batean: agenteen zerrenda ezkerrean, Claude Code baimena eskatzen erdian eta aldatu dituen fitxategiak eskuinean.',
  },
  connect: {
    title: 'Lotu behin.',
    text: 'Mugikor edo tableta bakoitza zure Macen onartzen da, eta handik aurrera bere kabuz konektatzen da.',
    steps: [
      ['Instalatu Tailscale bietan', `Zure Maca eta mugikorra zeure sare pribatu batean elkartzen ditu. Hasi saioa kontu berarekin bietan. <a class="link" href="${tailscale}">Eskuratu Tailscale</a>`],
      ['Aktibatu Adarren', 'Macen, ireki <i>Settings → Mobile</i>, sakatu <i>Allow and enable</i> eta gero <i>Show QR code</i>.'],
      ['Eskaneatu kodea', 'Egiaztatu bi pantailek sei zifra berberak erakusten dituztela. Kamerarik ez? Idatzi helbidea, hatz-marka eta kodea.'],
      ['Aukeratu zer egin dezakeen', 'Proiektu guztiak edo batzuk bakarrik, eta bakoitzean <i>Read</i>, <i>Edit</i> eta <i>Run &amp; publish</i>. Agenteei erantzuteko eta commita egiteko azkena behar da. Aldatu Macen nahi duzunean.'],
    ],
  },
  own: {
    title: 'Zuzenean zure Macera.',
    text: 'Ez dago Adarren konturik, ezta Adarren zerbitzaririk ere tartean. Zure fitxategiak, terminalak eta Git Macen daude. Aplikazioak zure Tailscale sarearen bidez erakusten dizkizu, zifratuta.',
    privacy: 'Irakurri pribatutasun-politika',
    ticks: [
      'Itzalita dago Maceko ezarpenetan aktibatu arte',
      'Gailu bakoitzak zure onespena behar du, eta kendu diezaiokezu',
      'Macen dagoenak lehentasuna du teklatuan',
      'Iragarkirik eta jarraipenik gabe',
    ],
  },
  questions: [
    ['Macik gabe badabil?', 'Ez. Aplikazioak zure Macen dabilen Adar erakusten eta kontrolatzen du. Windows edo Linuxeko Adar ezin da lotu.'],
    ['Eta Maca lokartzen bada?', 'Konexioa eten egiten da esnatu arte. Settings → Mobile atalean esna eduki dezakezu partekatzen duzun bitartean, beti edo kargagailuarekin bakarrik. Adarren leihoa itxi eta pantaila blokea dezakezu. Tapa ixteak mugikorra deskonekta dezake, eta Adarretik irteteak deskonektatu egiten du.'],
    ['Mugikorrak abisatuko dit agente batek behar nauenean?', 'Aplikazioa irekita dagoenean bakarrik: ez du push jakinarazpenik bidaltzen. Irekitzean, zure zain dauden agenteak agertzen dira lehenengo.'],
    ['Zein agente erabil ditzaket?', 'Adarrek zure Macen exekutatzen dituenak: Claude Code, Codex, Gemini CLI eta Grok, eta zure shella. Baimentzeko edo baztertzeko txartela Adarren botoiarekin abiarazitako Claude Code saioetarako da, Settings → Mobile atalean Answer live requests aktibatzen duzunean. Besteei haien terminalean erantzuten diezu.'],
    ['Mugikorrak edozein komando exekuta dezake nire Macen?', 'Run & publish ematen badiozu bakarrik. Hori bera behar du agenteei erantzuteko eta commita eta push egiteko ere. Baimen horrek zure Maceko erabiltzailearekin exekutatzen ditu komandoak, partekatutako karpetetatik kanpo ere, beraz eman konfiantzazko gailuei bakarrik. Hori gabe, mugikorrak fitxategiak irakurri, edo irakurri eta editatu ditzake.'],
    ['Zenbat balio du?', 'Aplikazioa doakoa da, eta Adar ere bai. Tailscale aparteko zerbitzu bat da, bere kontu eta planekin.'],
  ],
  cta: {
    title: 'Zure Macen hasten da.',
    text: 'Instalatu Adar han lehenengo, eta gero aplikazioa mugikorrean.',
    download: 'Deskargatu Adar Macerako',
  },
  legal: 'Apple, Appleren logotipoa, iPhone, iPad eta Mac Apple Inc.-en markak dira, AEBetan eta beste herrialde batzuetan erregistratuak. App Store Apple Inc.-en zerbitzu-marka da. Google Play eta Google Playren logotipoa Google LLC-ren markak dira. Claude Code, Codex, Gemini CLI, Grok eta Tailscale beren jabeenak dira. Adar proiektu independentea da eta ez dago haiekin lotuta.',
};

export const mobile: Record<Locale, MobileContent> = { en, es, eu };
