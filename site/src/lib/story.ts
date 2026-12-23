import type { Locale } from '../i18n/config';

type L = Record<Locale, string>;
interface Source { id: L; label: L; image: L; product: L }
export interface StoryChapter { id: string; label: string; image: string; product: string }

const SOURCE: Source[] = [
  { id: { en: 'night', es: 'noche', eu: 'gaua' },
    label: { en: 'Start', es: 'Inicio', eu: 'Hasiera' },
    image: { en: 'Antlers grow out of the dark', es: 'La cornamenta crece en la oscuridad', eu: 'Adarrak iluntasunetik hazten dira' },
    product: { en: 'What Adar is, download', es: 'Qué es Adar, descarga', eu: 'Zer den Adar, deskarga' } },
  { id: { en: 'showcase', es: 'tronco', eu: 'enborra' },
    label: { en: 'The app', es: 'La app', eu: 'Aplikazioa' },
    image: { en: 'Every forest starts with a trunk', es: 'Todo bosque empieza con un tronco', eu: 'Baso guztiak enbor batetik hasten dira' },
    product: { en: 'The app: terminal, graph and files', es: 'La app: terminal, grafo y archivos', eu: 'Aplikazioa: terminala, grafoa eta fitxategiak' } },
  { id: { en: 'agents', es: 'agentes', eu: 'agenteak' },
    label: { en: 'Agents', es: 'Agentes', eu: 'Agenteak' },
    image: { en: 'Every leaf works for the same tree', es: 'Cada hoja trabaja para el mismo árbol', eu: 'Hosto bakoitzak zuhaitz berarentzat egiten du lan' },
    product: { en: 'Claude Code, Codex and the rest, at work', es: 'Claude Code, Codex y los demás, trabajando', eu: 'Claude Code, Codex eta besteak, lanean' } },
  { id: { en: 'name', es: 'nombre', eu: 'izena' },
    label: { en: 'The name', es: 'El nombre', eu: 'Izena' },
    image: { en: 'Antler → tree branch → git branch', es: 'Cuerna → rama de árbol → rama de git', eu: 'Oreinaren adarra → zuhaitzaren adarra → git adarra' },
    product: { en: 'Why it is called Adar', es: 'Por qué se llama Adar', eu: 'Zergatik du Adar izena' } },
  { id: { en: 'features', es: 'funciones', eu: 'ezaugarriak' },
    label: { en: 'All of Git', es: 'Todo Git', eu: 'Git osoa' },
    image: { en: 'Branches split and grow back together', es: 'Las ramas se separan y vuelven a unirse', eu: 'Adarrak bereizi eta berriro elkartzen dira' },
    product: { en: 'Branching, merging, rebasing, staging', es: 'Ramas, merge, rebase, staging', eu: 'Adarrak, merge, rebase, staging' } },
  { id: { en: 'rings', es: 'anillos', eu: 'eraztunak' },
    label: { en: 'History', es: 'Historial', eu: 'Historia' },
    image: { en: 'A tree adds a ring a year and keeps them all', es: 'Un árbol suma un anillo al año y los guarda todos', eu: 'Zuhaitzak eraztun bat gehitzen du urtero eta denak gordetzen ditu' },
    product: { en: 'History, blame, undo; Adar’s releases as rings', es: 'Historial, blame, deshacer; las versiones de Adar como anillos', eu: 'Historia, blame, desegin; Adarren bertsioak eraztun gisa' } },
  { id: { en: 'yours', es: 'raices', eu: 'sustraiak' },
    label: { en: 'Yours', es: 'Lo tuyo', eu: 'Zurea' },
    image: { en: 'Roots drink from what is already in the ground', es: 'Las raíces beben de lo que ya hay en la tierra', eu: 'Sustraiek lurrean dagoena edaten dute' },
    product: { en: 'Your git, your keys, your terminal', es: 'Tu git, tus claves, tu terminal', eu: 'Zure git-a, zure gakoak, zure terminala' } },
  { id: { en: 'download', es: 'descarga', eu: 'deskarga' },
    label: { en: 'Download', es: 'Descarga', eu: 'Deskarga' },
    image: { en: 'Deer shed their antlers and grow a bigger set', es: 'El ciervo muda la cornamenta y le crece otra mayor', eu: 'Oreinak adarrak botatzen ditu eta handiagoak hazten zaizkio' },
    product: { en: 'Releases and download', es: 'Versiones y descarga', eu: 'Bertsioak eta deskarga' } },
  { id: { en: 'open-source', es: 'codigo-abierto', eu: 'auzolana' },
    label: { en: 'Open source', es: 'Código abierto', eu: 'Kode irekia' },
    image: { en: 'Neighbours working on what belongs to everyone', es: 'Vecinos trabajando en lo que es de todos', eu: 'Auzokideak denona denaren alde lanean' },
    product: { en: 'Open source, roadmap, contributing', es: 'Código abierto, hoja de ruta, contribuir', eu: 'Kode irekia, bide-orria, laguntzea' } },
];

export const chaptersFor = (lang: Locale): StoryChapter[] =>
  SOURCE.map((c) => ({ id: c.id[lang], label: c.label[lang], image: c.image[lang], product: c.product[lang] }));
