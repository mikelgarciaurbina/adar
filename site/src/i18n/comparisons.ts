// Both the head-to-head guides and the directory cite the same product documentation.
// Only advance this date after reviewing the sources, never on a routine rebuild.
import type { Locale } from './config';
import { REPO_URL } from '../lib/url';

export const checkedOn = '2026-12-15';
export const comparisonPages = ['githubDesktop', 'comparison', 'sourcetree'] as const;
export type ComparisonPage = (typeof comparisonPages)[number];
export const names = {
  adar: 'Adar', fork: 'Fork', githubDesktop: 'GitHub Desktop', comparison: 'GitKraken Desktop',
  smartgit: 'SmartGit', sourcetree: 'Sourcetree', tower: 'Tower',
};
export type Client = keyof typeof names;

const labels = {
  en: {
    notice: 'Adar is an independent project, not affiliated with or endorsed by the makers of the other products on this page. Their names and trademarks belong to their owners.',
    checked: 'Sources checked', commercial: 'Commercial use', community: 'Worktrees (community)', choose: (client: string) => `Choose ${client} if…`, feature: 'Workflow', seeAll: 'Compare all seven Git clients',
    plans: 'Pricing', features: 'Features', platforms: 'Installation', repo: 'Source code', clone: 'Local clones',
    agents: 'Agents', accounts: 'Accounts', version: 'Git versions', mac: 'Mac releases', win: 'Windows releases',
    review: 'Code review', lines: 'Partial commits', history: 'History',
  },
  es: {
    notice: 'Adar es un proyecto independiente, sin relación con quienes hacen los demás productos de esta página ni respaldo suyo. Sus nombres y marcas pertenecen a sus propietarios.',
    checked: 'Fuentes consultadas el', commercial: 'Uso comercial', community: 'Worktrees (comunidad)', choose: (client: string) => `Elige ${client} si…`, feature: 'Uso', seeAll: 'Comparar los siete clientes Git',
    plans: 'Precios', features: 'Funciones', platforms: 'Instalación', repo: 'Código fuente', clone: 'Clones locales',
    agents: 'Agentes', accounts: 'Cuentas', version: 'Versiones de Git', mac: 'Versiones para Mac', win: 'Versiones para Windows',
    review: 'Revisión de código', lines: 'Commits parciales', history: 'Historial',
  },
  eu: {
    notice: 'Adar proiektu independentea da, orri honetako beste produktuen egileekin loturarik eta haien babesik gabea. Haien izenak eta markak jabeenak dira.',
    checked: 'Iturriak egiaztatuta', commercial: 'Erabilera komertziala', community: 'Worktreeak (komunitatea)', choose: (client: string) => `Noiz aukeratu ${client}?`, feature: 'Zeregina', seeAll: 'Alderatu zazpi Git bezeroak',
    plans: 'Prezioak', features: 'Ezaugarriak', platforms: 'Instalazioa', repo: 'Iturburu kodea', clone: 'Tokiko klonak',
    agents: 'Agenteak', accounts: 'Kontuak', version: 'Git bertsioak', mac: 'Macerako bertsioak', win: 'Windowserako bertsioak',
    review: 'Kode berrikuspena', lines: 'Commit partzialak', history: 'Historia',
  },
};

export const comparisonUI = (lang: Locale) => labels[lang];

const desktop = 'https://docs.github.com/en/desktop/';
const kraken = 'https://help.gitkraken.com/gitkraken-desktop/';
const atlassian = 'https://support.atlassian.com/sourcetree/kb/';
const notes = 'https://product-downloads.atlassian.com/software/sourcetree/';
const smart = 'https://docs.smartgit.dev/latest/manual/';

export function sourcesFor(lang: Locale): Record<Client, [label: string, href: string][]> {
  const t = labels[lang];
  return {
    adar: [[t.repo, REPO_URL], [t.platforms, REPO_URL + '/releases/latest']],
    fork: [[t.plans, 'https://git-fork.com/buy'], [t.features, 'https://git-fork.com/'],
      [t.mac, 'https://git-fork.com/releasenotes'], [t.win, 'https://git-fork.com/releasenoteswin']],
    githubDesktop: [
      [t.repo, 'https://github.com/desktop/desktop'],
      [t.features, desktop + 'overview/about-github-desktop'],
      [t.accounts, 'https://github.com/desktop/desktop/releases/tag/release-3.7.0'],
      ['Copilot', 'https://github.com/desktop/desktop/releases/tag/release-4.0.0'],
      ['Worktrees', desktop + 'making-changes-in-a-branch/managing-worktrees-in-github-desktop'],
      [t.review, desktop + 'working-with-your-remote-repository-on-github-or-github-enterprise/viewing-a-pull-request-in-github-desktop'],
      [t.clone, desktop + 'adding-and-cloning-repositories/adding-a-repository-from-your-local-computer-to-github-desktop'],
      [t.lines, desktop + 'making-changes-in-a-branch/committing-and-reviewing-changes-to-your-project-in-github-desktop#creating-a-partial-commit'],
      [t.history, desktop + 'making-changes-in-a-branch/viewing-the-branch-history-in-github-desktop'],
      ['GitHub Mobile', 'https://docs.github.com/en/get-started/using-github/github-mobile'],
    ],
    comparison: [
      [t.plans, 'https://www.gitkraken.com/pricing'], [t.platforms, kraken + 'how-to-install/'],
      ['Worktrees', kraken + 'worktrees/'], ['Launchpad', kraken + 'gitkraken-launchpad/'],
      [t.review, kraken + 'pull-requests/'], [t.agents, kraken + 'agents/'],
      ['Kepler', 'https://help.gitkraken.com/kepler/kepler-approve-agent-requests-from-your-phone/'],
    ],
    smartgit: [
      [t.plans, 'https://www.smartgit.dev/pricing/'], [t.features, 'https://www.smartgit.dev/'],
      [t.agents, smart + 'integrations/ai/agents'], [t.review, smart + 'gui/reviews/pull-requests'],
    ],
    sourcetree: [
      [t.features, 'https://www.sourcetreeapp.com/'],
      [t.commercial, 'https://community.atlassian.com/forums/discussion/1790335/sourcetree-license-commercial-use'],
      [t.community, 'https://community.atlassian.com/forums/discussion/3233538/worktree-branch-in-the-sourcetree'],
      [t.version, atlassian + 'using-embedded-git-or-system-git-in-sourcetree/'],
      [t.clone, atlassian + 'add-an-existing-repository-into-sourcetree/'],
      [t.mac, notes + 'ReleaseNotes/Sourcetree_4.2.21.html'], [t.win, notes + 'windows/ga/ReleaseNotes_3.4.33.html'],
      ['SRCTREE-7285', 'https://jira.atlassian.com/browse/SRCTREE-7285'],
    ],
    tower: [[t.plans, 'https://www.git-tower.com/pricing'], [t.features, 'https://www.git-tower.com/features/all-features'],
      ['gittower', 'https://www.git-tower.com/release-notes']],
  };
}
