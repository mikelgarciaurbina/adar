// Interface strings shared by every page: navigation, footer, buttons and the few strings scripts need.
// Strings may contain trusted inline HTML (rendered with set:html).
import type { Locale } from './config';

export const ui = {
  en: {
    skip: 'Skip to content',
    lost: { title: 'Page not found', text: 'Check the address or return to the Adar homepage to find downloads and guides.' },
    home: 'Adar home',
    socialImage: '“A terminal for your AI agents. Git inside.” beside Adar’s list of agents: who needs you, who is working and who has finished.',
    navAria: 'Main',
    menu: 'Menu',
    github: 'Adar on GitHub',
    download: 'Download',
    language: 'Language',
    chapters: 'Chapters',
    guides: { title: 'Guides', linux: 'Git GUI for Linux', mac: 'Git client for Mac', win: 'Git GUI for Windows', freeGit: 'Free Git client', alternatives: 'Compare Git clients', githubDesktop: 'Adar vs GitHub Desktop', sourcetree: 'Adar vs Sourcetree', comparison: 'Adar vs GitKraken', worktrees: 'Git worktrees', recovery: 'Recover lost commits' },
    nav: { name: 'The name', features: 'Features', agents: 'AI agents', download: 'Download', roadmap: 'Roadmap', changelog: 'Changelog', design: 'Design' },
    footer: {
      metrics: 'This website counts page views and download clicks without cookies.',
      product: 'Product', project: 'Project', openSource: 'Open source',
      github: 'GitHub', contributing: 'Contributing', license: 'MIT license', mobile: 'iPhone, iPad & Android',
      legal: 'Mikel García · MIT · Made in Euskal Herria',
      free: 'Free, and it stays free.',
    },
    client: {
      copy: 'Copy', copied: 'Copied', copiedAnnounce: 'Copied to clipboard', copyFailed: 'Couldn’t copy to the clipboard.',
      pause: 'Pause animations', play: 'Play animations',
    },
  },
  es: {
    skip: 'Saltar al contenido',
    lost: { title: 'Página no encontrada', text: 'Comprueba la dirección o vuelve al inicio de Adar para encontrar las descargas y las guías.' },
    home: 'Inicio de Adar',
    socialImage: '«A terminal for your AI agents. Git inside.» junto a la lista de agentes de Adar: quién te necesita, quién trabaja y quién ha terminado.',
    navAria: 'Principal',
    menu: 'Menú',
    github: 'Adar en GitHub',
    download: 'Descargar',
    language: 'Idioma',
    chapters: 'Capítulos',
    guides: { title: 'Guías', linux: 'Git para Linux', mac: 'Git para Mac', win: 'Git para Windows', freeGit: 'Cliente Git gratis', alternatives: 'Comparar clientes Git', githubDesktop: 'Adar y GitHub Desktop', sourcetree: 'Adar y Sourcetree', comparison: 'Adar y GitKraken', worktrees: 'Worktrees de Git', recovery: 'Recuperar commits perdidos' },
    nav: { name: 'El nombre', features: 'Funciones', agents: 'Agentes de IA', download: 'Descarga', roadmap: 'Hoja de ruta', changelog: 'Novedades', design: 'Diseño' },
    footer: {
      metrics: 'Esta web cuenta páginas vistas y clics de descarga sin cookies.',
      product: 'Producto', project: 'Proyecto', openSource: 'Código abierto',
      github: 'GitHub', contributing: 'Contribuir', license: 'Licencia MIT', mobile: 'iPhone, iPad y Android',
      legal: 'Mikel García · MIT · Hecho en Euskal Herria',
      free: 'Gratis, y seguirá siéndolo.',
    },
    client: {
      copy: 'Copiar', copied: 'Copiado', copiedAnnounce: 'Copiado al portapapeles', copyFailed: 'No se ha podido copiar al portapapeles.',
      pause: 'Pausar animaciones', play: 'Reanudar animaciones',
    },
  },
  eu: {
    skip: 'Joan edukira',
    lost: { title: 'Orria ez da aurkitu', text: 'Egiaztatu helbidea edo itzuli Adarren hasierako orrira deskargak eta gidak aurkitzeko.' },
    home: 'Adarren hasiera',
    socialImage: '«A terminal for your AI agents. Git inside.» leloa Adarren agenteen zerrendaren ondoan: nork behar zaituen, nor ari den lanean eta nork amaitu duen.',
    navAria: 'Nagusia',
    menu: 'Menua',
    github: 'Adar GitHub-en',
    download: 'Deskargatu',
    language: 'Hizkuntza',
    chapters: 'Kapituluak',
    guides: { title: 'Gidak', linux: 'Git Linuxerako', mac: 'Git Macerako', win: 'Git Windowserako', freeGit: 'Doako Git bezeroa', alternatives: 'Git bezeroak alderatu', githubDesktop: 'Adar eta GitHub Desktop', sourcetree: 'Adar eta Sourcetree', comparison: 'Adar eta GitKraken', worktrees: 'Git worktreeak', recovery: 'Galdutako commitak berreskuratu' },
    nav: { name: 'Izena', features: 'Ezaugarriak', agents: 'AA agenteak', download: 'Deskarga', roadmap: 'Bide-orria', changelog: 'Berritasunak', design: 'Diseinua' },
    footer: {
      metrics: 'Webgune honek orri ikustaldiak eta deskarga klikak zenbatzen ditu cookierik gabe.',
      product: 'Produktua', project: 'Proiektua', openSource: 'Kode irekia',
      github: 'GitHub', contributing: 'Laguntzea', license: 'MIT lizentzia', mobile: 'iPhone, iPad eta Android',
      legal: 'Mikel García · MIT · Euskal Herrian egina',
      free: 'Ez dizugu adarrik jotzen: doakoa da, benetan.',
    },
    client: {
      copy: 'Kopiatu', copied: 'Kopiatuta', copiedAnnounce: 'Arbelean kopiatuta', copyFailed: 'Ezin izan da arbelean kopiatu.',
      pause: 'Gelditu animazioak', play: 'Abiarazi animazioak',
    },
  },
} satisfies Record<Locale, unknown>;

export type UI = (typeof ui)['en'];
