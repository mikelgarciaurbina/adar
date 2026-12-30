// The privacy policy of Adar for phones and tablets. The App Store and Google Play ask for its address, and
// the app links to it. If the app starts handling data in another way, change it here before that release.
import type { Locale } from './config';

/** The day the text last changed. */
export const updated = '2026-12-30';

const issues = 'https://github.com/mikelgarciaurbina/adar/issues';
const advisory = 'https://github.com/mikelgarciaurbina/adar/security/advisories/new';
const mlkit = 'https://developers.google.com/ml-kit/android-data-disclosure';

interface Policy {
  meta: { title: string; description: string };
  heading: string; updated: string; intro: string;
  /** In a few lines, before the detail. */
  short: { title: string; items: string[] };
  /** Title and paragraphs. The paragraphs may carry links. */
  sections: [string, string[]][];
}

export const privacy: Record<Locale, Policy> = {
  en: {
    meta: {
      title: 'Adar Mobile privacy policy',
      description: 'What the Adar app for phones and tablets handles, where it goes and what it never sends: no account, no ads, no tracking and no server of ours.',
    },
    heading: 'Adar Mobile privacy policy',
    updated: 'Last updated',
    intro: 'This policy covers the Adar app for phones and tablets. It is published by Mikel García, the author of Adar.',
    short: {
      title: 'In short',
      items: [
        'We do not receive your code, your terminals, your messages or any other content. There is no server of ours that the app talks to.',
        'The app connects to your own Mac, over your own private network, after you approve it there.',
        'There is no Adar account, no advertising and no tracking.',
      ],
    },
    sections: [
      ['Your work', ['The app shows and changes things that are on your Mac: terminals, files, Git repositories and pull requests. They travel between the app and your Mac over an encrypted connection on your Tailscale network. We cannot see them. The app keeps them in memory while you use it.']],
      ['What stays on your device', ['The app saves the address and identity of each Mac you link, the credential of that link, your settings, and receipts of recent actions, so that it can tell you how they ended. They are kept in the system’s secure storage. Forgetting a Mac in the app deletes its link.']],
      ['Camera, photos and biometrics', [
        'The camera is used only to read the QR code shown by Adar on your Mac. Pictures are not saved or sent.',
        'The app receives only the photo you choose. It sends it to your Mac, for the agent you are writing to.',
        'If you turn on the local lock, your device checks who you are and tells the app yes or no. The app never receives your face, your fingerprint or your passcode.',
      ]],
      ['Diagnostics on Android', [`On Android the app reads QR codes with Google ML Kit, a library from Google that runs in the app. ML Kit sends Google technical data about its own use: device model and system version, the app’s name and version, an identifier of the installation, performance figures and error codes. Google uses it for diagnostics and usage analytics, encrypts it in transit and states that it does not transfer it to third parties. We do not receive it. See <a href="${mlkit}">ML Kit’s data disclosure</a>.`]],
      ['Services you use with Adar', [
        'Adar on your Mac can talk to services you have set up there, such as GitHub, GitLab, Bitbucket or Azure DevOps, and to the coding agents you run. Tailscale carries the private connection. If you open a link, the site you visit receives your request as it would in a browser. Each of them has its own privacy policy.',
        'The app stores may give us totals, such as the number of downloads, and crash reports if you agreed to share them with developers in your device’s settings.',
      ]],
      ['Keeping and deleting data', ['We keep no data about you from the app, so there is nothing for us to delete. To remove what is on your device, forget the Mac in the app or uninstall it. To end a device’s access, open Settings → Mobile in Adar on your Mac and revoke it.']],
      ['Children', ['Adar is a tool for software developers. It is not directed to children.']],
      ['Your rights', ['If you live in the European Union you have the right to ask for access to your personal data, its correction or its deletion, and to complain to your data protection authority. Because we hold no data from the app, we will normally only be able to confirm that.']],
      ['Questions and changes', [
        `For any question about privacy, <a href="${issues}">open an issue on GitHub</a>. If it should not be public, use <a href="${advisory}">the project’s private report form</a>.`,
        'If the app starts handling data in another way, we will update this page and its date before that version is released.',
      ]],
    ],
  },
  es: {
    meta: {
      title: 'Política de privacidad de Adar Mobile',
      description: 'Qué maneja la app de Adar para teléfonos y tabletas, adónde va y qué no envía nunca: sin cuenta, sin anuncios, sin seguimiento y sin servidor nuestro.',
    },
    heading: 'Política de privacidad de Adar Mobile',
    updated: 'Última actualización',
    intro: 'Esta política se aplica a la app de Adar para teléfonos y tabletas. La publica Mikel García, autor de Adar.',
    short: {
      title: 'En pocas palabras',
      items: [
        'No recibimos tu código, tus terminales, tus mensajes ni ningún otro contenido. La app no habla con ningún servidor nuestro.',
        'La app se conecta a tu propio Mac, por tu propia red privada, después de que lo apruebes allí.',
        'No hay cuenta de Adar, ni publicidad, ni seguimiento.',
      ],
    },
    sections: [
      ['Tu trabajo', ['La app muestra y cambia cosas que están en tu Mac: terminales, archivos, repositorios Git y pull requests. Viajan entre la app y tu Mac por una conexión cifrada dentro de tu red de Tailscale. Nosotros no podemos verlas. La app las tiene en memoria mientras la usas.']],
      ['Qué se queda en tu dispositivo', ['La app guarda la dirección y la identidad de cada Mac que vinculas, la credencial de ese vínculo, tus ajustes y un registro de las acciones recientes, para poder decirte cómo acabaron. Todo queda en el almacenamiento seguro del sistema. Al olvidar un Mac en la app se borra su vínculo.']],
      ['Cámara, fotos y biometría', [
        'La cámara se usa solo para leer el código QR que muestra Adar en tu Mac. Las imágenes no se guardan ni se envían.',
        'La app recibe solo la foto que eliges. La envía a tu Mac, para el agente al que estás escribiendo.',
        'Si activas el bloqueo local, es tu dispositivo quien comprueba quién eres y le dice a la app sí o no. La app nunca recibe tu cara, tu huella ni tu código.',
      ]],
      ['Diagnóstico en Android', [`En Android la app lee los códigos QR con ML Kit, una biblioteca de Google que funciona dentro de la app. ML Kit envía a Google datos técnicos sobre su propio uso: modelo del dispositivo y versión del sistema, nombre y versión de la app, un identificador de la instalación, medidas de rendimiento y códigos de error. Google los usa para diagnóstico y análisis de uso, los cifra en tránsito y declara que no los cede a terceros. Nosotros no los recibimos. Consulta <a href="${mlkit}">qué datos recoge ML Kit</a>.`]],
      ['Servicios que usas con Adar', [
        'Adar en tu Mac puede hablar con los servicios que hayas configurado allí, como GitHub, GitLab, Bitbucket o Azure DevOps, y con los agentes que ejecutes. Tailscale lleva la conexión privada. Si abres un enlace, el sitio recibe tu petición como en un navegador. Cada uno tiene su propia política de privacidad.',
        'Las tiendas de apps pueden darnos totales, como el número de descargas, e informes de fallos si aceptaste compartirlos con los desarrolladores en los ajustes de tu dispositivo.',
      ]],
      ['Conservar y borrar datos', ['No guardamos datos tuyos de la app, así que no tenemos nada que borrar. Para quitar lo que hay en tu dispositivo, olvida el Mac en la app o desinstálala. Para retirar el acceso de un dispositivo, abre Settings → Mobile en Adar en tu Mac y revócalo.']],
      ['Menores', ['Adar es una herramienta para quienes desarrollan software. No está dirigida a menores.']],
      ['Tus derechos', ['Si vives en la Unión Europea tienes derecho a pedir el acceso a tus datos personales, su corrección o su borrado, y a reclamar ante tu autoridad de protección de datos. Como no tenemos datos de la app, normalmente solo podremos confirmarte eso.']],
      ['Preguntas y cambios', [
        `Para cualquier pregunta sobre privacidad, <a href="${issues}">abre una incidencia en GitHub</a>. Si no debe ser pública, usa <a href="${advisory}">el formulario privado del proyecto</a>.`,
        'Si la app empieza a manejar datos de otra forma, actualizaremos esta página y su fecha antes de publicar esa versión.',
      ]],
    ],
  },
  eu: {
    meta: {
      title: 'Adar Mobileren pribatutasun-politika',
      description: 'Zer erabiltzen duen telefono eta tabletetarako Adar aplikazioak, nora doan eta zer ez duen inoiz bidaltzen: konturik, iragarkirik, jarraipenik eta gure zerbitzaririk gabe.',
    },
    heading: 'Adar Mobileren pribatutasun-politika',
    updated: 'Azken eguneratzea',
    intro: 'Politika hau telefono eta tabletetarako Adar aplikazioari dagokio. Mikel Garcíak argitaratzen du, Adarren egileak.',
    short: {
      title: 'Labur esanda',
      items: [
        'Ez dugu jasotzen zure kodea, zure terminalak, zure mezuak edo beste edukirik. Aplikazioak ez du gure zerbitzariekin hitz egiten.',
        'Aplikazioa zure Mac-era konektatzen da, zure sare pribatutik, bertan onartu ondoren.',
        'Ez dago Adar konturik, publizitaterik edo jarraipenik.',
      ],
    },
    sections: [
      ['Zure lana', ['Aplikazioak zure Mac-ean dauden gauzak erakusten eta aldatzen ditu: terminalak, fitxategiak, Git biltegiak eta pull requestak. Aplikazioaren eta Mac-aren artean konexio zifratu batetik doaz, zure Tailscale sarearen barruan. Guk ezin ditugu ikusi. Aplikazioak memorian edukitzen ditu erabiltzen duzun bitartean.']],
      ['Zer geratzen den zure gailuan', ['Aplikazioak hauek gordetzen ditu: lotzen duzun Mac bakoitzaren helbidea eta identitatea, lotura horren kredentziala, zure ezarpenak eta azken ekintzen erregistroa, nola amaitu ziren esan ahal izateko. Sistemaren biltegiratze seguruan gordetzen dira. Aplikazioan Mac bat ahaztean, haren lotura ezabatzen da.']],
      ['Kamera, argazkiak eta biometria', [
        'Kamera Adarrek zure Mac-ean erakusten duen QR kodea irakurtzeko bakarrik erabiltzen da. Irudiak ez dira gordetzen, ezta bidaltzen ere.',
        'Aplikazioak zuk aukeratutako argazkia bakarrik jasotzen du. Zure Mac-era bidaltzen du, idazten ari zaren agentearentzat.',
        'Tokiko blokeoa aktibatzen baduzu, zure gailuak egiaztatzen du nor zaren, eta aplikazioari bai edo ez esaten dio. Aplikazioak ez du inoiz jasotzen zure aurpegia, hatz-marka edo kodea.',
      ]],
      ['Diagnostikoa Androiden', [`Androiden, aplikazioak Googleren ML Kit liburutegiarekin irakurtzen ditu QR kodeak, aplikazioaren barruan. ML Kitek bere erabilerari buruzko datu teknikoak bidaltzen dizkio Googleri: gailuaren modeloa eta sistemaren bertsioa, aplikazioaren izena eta bertsioa, instalazioaren identifikatzaile bat, errendimendu-neurriak eta errore-kodeak. Googlek diagnostikorako eta erabileraren analisirako erabiltzen ditu, bidean zifratzen ditu eta hirugarrenei ematen ez dizkiela adierazten du. Guk ez ditugu jasotzen. Ikusi <a href="${mlkit}">zer datu biltzen dituen ML Kitek</a>.`]],
      ['Adarrekin erabiltzen dituzun zerbitzuak', [
        'Zure Mac-eko Adarrek bertan konfiguratu dituzun zerbitzuekin hitz egin dezake, hala nola GitHub, GitLab, Bitbucket edo Azure DevOpsekin, baita exekutatzen dituzun agenteekin ere. Tailscalek garraiatzen du konexio pribatua. Esteka bat irekitzen baduzu, webguneak nabigatzaile batean bezala jasotzen du zure eskaera. Bakoitzak bere pribatutasun-politika du.',
        'Aplikazio-dendek guztizkoak eman diezazkigukete, deskarga kopurua adibidez, eta hutsegite-txostenak, zure gailuaren ezarpenetan garatzaileekin partekatzea onartu baduzu.',
      ]],
      ['Datuak gordetzea eta ezabatzea', ['Ez dugu aplikazioko zure daturik gordetzen; beraz, ez dugu ezer ezabatzeko. Zure gailuan dagoena kentzeko, ahaztu Mac-a aplikazioan edo desinstalatu. Gailu baten sarbidea kentzeko, ireki Settings → Mobile zure Mac-eko Adarren eta baliogabetu.']],
      ['Adingabeak', ['Adar softwarea garatzen dutenentzako tresna da. Ez dago adingabeei zuzenduta.']],
      ['Zure eskubideak', ['Europar Batasunean bizi bazara, zure datu pertsonalak ikusteko, zuzentzeko edo ezabatzeko eskatzeko eskubidea duzu, baita datuak babesteko agintaritzari erreklamazioa egiteko ere. Aplikazioko daturik ez dugunez, normalean hori bakarrik baieztatu ahal izango dizugu.']],
      ['Galderak eta aldaketak', [
        `Pribatutasunari buruzko edozein galderatarako, <a href="${issues}">ireki gai bat GitHuben</a>. Publikoa izan behar ez badu, erabili <a href="${advisory}">proiektuaren formulario pribatua</a>.`,
        'Aplikazioak datuak beste modu batera erabiltzen baditu, orri hau eta bere data eguneratuko ditugu bertsio hori argitaratu aurretik.',
      ]],
    ],
  },
};
