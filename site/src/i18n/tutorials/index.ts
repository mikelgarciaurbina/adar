import type { Locale, TutorialKey } from '../routes';
import { absoluteUrl, anchor, pageUrl } from '../config';
import { ui } from '../ui';
import { terminals } from './terminals';
import { notify } from './notify';
import { parallel } from './parallel';
import { aiReview } from './aiReview';
import { since } from './since';
import { inbox } from './inbox';
import { partial } from './partial';
import { undo } from './undo';
import { conflicts } from './conflicts';
import { history } from './history';
import { cleanup } from './cleanup';
import { extras } from './extras';
import type { Topic, Tutorial } from './types';

export const tutorials = { terminals, notify, parallel, aiReview, since, cleanup, inbox, partial, undo, conflicts, history } satisfies Record<TutorialKey, Tutorial>;
export const reviewed = '2026-12-22';

export const library = {
  en: {
    title: 'Guides for coding agents, Git branches and code review | Adar',
    description: 'Worked examples, commands and visual steps. Run Claude Code and Codex, know when they need you, review pull requests, split commits and recover lost branches.',
    heading: 'Guides for agents and Git.',
    intro: 'Pick the problem in front of you. Try a worked example, follow the steps and check the result in your own repository.',
    groups: ['Coding agents', 'Everyday Git', 'Code review', 'Cleanup and recovery'],
    example: 'Worked example', steps: 'Step by step', commands: 'In the terminal', search: 'GitHub search', faq: 'Common questions',
    refs: 'Documentation', related: 'Related guides', checked: 'Reviewed', check: 'Check the result', choices: 'Compare the options',
    all: 'All guides', links: 'Find a Git client', resources: 'Using Adar', contents: 'On this page', shot: 'Open full screenshot',
  },
  es: {
    title: 'Guías de agentes de IA, Git y revisión de código | Adar',
    description: 'Ejemplos, comandos y pasos visuales. Lanza Claude Code y Codex, entérate de cuándo te necesitan, revisa pull requests, divide commits y recupera ramas borradas.',
    heading: 'Guías de agentes y Git.',
    intro: 'Elige el problema que quieres resolver. Explora un ejemplo, sigue los pasos y comprueba el resultado en tu repositorio.',
    groups: ['Agentes de IA', 'Git en el día a día', 'Revisión de código', 'Limpieza y recuperación'],
    example: 'Ejemplo práctico', steps: 'Paso a paso', commands: 'En la terminal', search: 'Buscador de GitHub', faq: 'Preguntas frecuentes',
    refs: 'Documentación', related: 'Guías relacionadas', checked: 'Revisión', check: 'Comprueba el resultado', choices: 'Compara las opciones',
    all: 'Todas las guías', links: 'Elegir un cliente Git', resources: 'Usar Adar', contents: 'En esta página', shot: 'Abrir captura completa',
  },
  eu: {
    title: 'AA agenteen, Giten eta kode-berrikuspenaren gidak | Adar',
    description: 'Adibideak, komandoak eta urrats bisualak. Abiarazi Claude Code eta Codex, jakin noiz behar zaituzten, berrikusi pull requestak, banatu commitak eta berreskuratu adarrak.',
    heading: 'Agenteen eta Giten gidak.',
    intro: 'Aukeratu konpondu nahi duzun arazoa. Aztertu adibidea, jarraitu urratsak eta egiaztatu emaitza zure biltegian.',
    groups: ['AA agenteak', 'Git egunerokoan', 'Kode-berrikuspena', 'Garbiketa eta berreskurapena'],
    example: 'Adibide praktikoa', steps: 'Urratsez urrats', commands: 'Terminalean', search: 'GitHubeko bilatzailea', faq: 'Ohiko galderak',
    refs: 'Dokumentazioa', related: 'Lotutako gidak', checked: 'Berrikuspena', check: 'Egiaztatu emaitza', choices: 'Alderatu aukerak',
    all: 'Gida guztiak', links: 'Aukeratu Git bezeroa', resources: 'Adar erabiltzea', contents: 'Orri honetan', shot: 'Ireki pantaila-argazki osoa',
  },
};

export const groups: Topic[][] = [
  ['terminals', 'notify', 'parallel', 'aiReview', 'agents'],
  ['worktrees', 'partial', 'conflicts', 'history'],
  ['since', 'inbox'],
  ['cleanup', 'undo', 'recovery'],
];

export const resources = ['agents', 'worktrees', 'recovery'] as const;
export const clients = ['freeGit', 'alternatives', 'comparison', 'githubDesktop', 'sourcetree', 'linux', 'mac', 'win'] as const;

const topics = { ...tutorials, ...extras };

export function topicInfo(key: Topic, lang: Locale) {
  const part = key === 'agents' ? 'notifications' : key === 'worktrees' || key === 'recovery' ? 'example' : undefined;
  const { icon, copy: { [lang]: copy } } = topics[key];
  return {
    key, icon,
    question: 'question' in copy ? copy.question : copy.prompt,
    href: pageUrl(key, lang, part),
    url: absoluteUrl(key, lang) + (part ? '#' + anchor(part, lang) : ''),
  };
}

export function references(ids: string[], lang: Locale) {
  const external: Record<string, [string, string]> = {
    claude: [{ en: 'Claude Code workflows', es: 'Flujos de Claude Code', eu: 'Claude Code lan-fluxuak' }[lang], 'https://code.claude.com/docs/en/common-workflows'],
    claudeCli: ['Claude Code CLI', 'https://code.claude.com/docs/en/cli-reference'],
    gitlabAuth: ['GitLab · API', 'https://docs.gitlab.com/user/profile/personal_access_tokens/'],
    bitbucket: ['Bitbucket Cloud · API', 'https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/'],
    azure: ['Azure DevOps · API', 'https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate?view=azure-devops'],
    hooks: [{ en: 'Claude Code hooks', es: 'Hooks de Claude Code', eu: 'Claude Code hookak' }[lang], 'https://code.claude.com/docs/en/hooks'],
    terminalConfig: [{ en: 'Claude Code terminal setup', es: 'Terminal para Claude Code', eu: 'Claude Coderen terminala' }[lang], 'https://code.claude.com/docs/en/terminal-config'],
    iterm: ['iTerm2 · Claude Code', 'https://iterm2.com/claude-code-integration.html'],
    ghostty: ['Ghostty', 'https://ghostty.org/docs/features'],
    warp: ['Warp · Claude Code', 'https://docs.warp.dev/agents/cli-agents/claude-code/'],
    warpResume: ['Warp · claude --resume', 'https://docs.warp.dev/getting-started/migrate-to-warp/migrate-to-warp-from-claude-code/'],
    claudePhone: ['Claude Code · Remote Control', 'https://code.claude.com/docs/en/remote-control'],
    codexPhone: ['Codex · ChatGPT', 'https://learn.chatgpt.com/docs/remote-connections'],
    warpPhone: ['Warp · Remote Control', 'https://docs.warp.dev/agents/cli-agents/remote-control/'],
    vscode: ['VS Code · Agent sessions', 'https://code.visualstudio.com/docs/agents/run/sessions/manage-sessions'],
    github: [library[lang].search, 'https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests'],
    gitlab: [{ en: 'GitLab merge requests', es: 'Merge requests de GitLab', eu: 'GitLabeko merge requestak' }[lang], 'https://docs.gitlab.com/user/project/merge_requests/'],
  };
  return ids.map((id): [string, string] => external[id] ?? ['git ' + id, 'https://git-scm.com/docs/git-' + id]);
}
