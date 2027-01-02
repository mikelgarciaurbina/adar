import { field, version, gitVersion } from '../i18n/tutorials/field';
import { words } from '../i18n/tutorials/labels';
import { lab, outcomes, providers } from '../i18n/tutorials/lab';
import { describeCommand, undoCommands } from '../i18n/tutorials/commands';
import { examples, guides } from '../i18n/guides';
import { isTutorial, anchor } from '../i18n/config';
import type { Topic } from '../i18n/tutorials/types';
// The same questions, choices, commands and checks as the static HTML.
import { absoluteUrl, downloadUrl, formatDateIn, type Locale, type PageKey, type TutorialKey } from '../i18n/config';
import { SITE_URL } from './url';
import { library, groups, tutorials, topicInfo, references, reviewed, resources, clients } from '../i18n/tutorials';
import { practice } from '../i18n/tutorials/practice';
import { extras } from '../i18n/tutorials/extras';
import { home } from '../i18n/home';
import { ui } from '../i18n/ui';
import { agents } from '../i18n/agents';
import { plainText } from '../i18n/guides';

const link = (label: string, url: string) => `[${plainText(label)}](${url})`;
const heading = (page: PageKey, lang: Locale, label: string) => '# ' + link(label, absoluteUrl(page, lang));
const list = (pairs: string[][]) => pairs.map(([label, url]) => '- ' + link(label, url)).join('\n');
const answers = (rows: string[][]) => rows.map(([q, a]) => '### ' + q + '\n\n' + a);
const steps = (rows: string[][]) => rows.map(([name, text], i) => `${i + 1}. **${name}** ${plainText(text)}`).join('\n');
const download = (page: PageKey, lang: Locale) => link(home[lang].hero.download, new URL(downloadUrl(page, lang), SITE_URL).href);
const questionLinks = (pages: Topic[], lang: Locale) => list(pages.map(page => {
  const { question, url } = topicInfo(page, lang);
  return [question, url];
}));

function further(lang: Locale, docs: string[], related: Topic[]) {
  const l = library[lang];
  return ['## ' + l.refs, list(references(docs, lang)), '## ' + l.related, questionLinks(related, lang),
    link(l.all, absoluteUrl('library', lang))];
}

export function libraryText(lang: Locale) {
  const l = library[lang];
  const text = ui[lang];
  return [
    heading('library', lang, l.heading), l.intro,
    ...groups.flatMap((group, i) => ['## ' + l.groups[i], questionLinks(group, lang)]),
    '## ' + l.resources, list(resources.map(k => [k === 'agents' ? text.nav.agents : text.guides[k], absoluteUrl(k, lang)])),
    '## ' + l.links, list(clients.map(k => [text.guides[k], absoluteUrl(k, lang)])),
  ];
}

const block = (body: string, syntax = 'text') => ['```' + syntax, body, '```'].join('\n');

export function commandText(commands: string[], lang: Locale) {
  const w = words(lang);
  return commands.flatMap(cmd => {
    const { detail, effect } = describeCommand(cmd, lang);
    return [block(cmd, effect === 'search' ? 'text' : 'sh'), '**' + w(effect) + '** · ' + detail];
  });
}

function fieldText(page: Topic, lang: Locale) {
  const info = field(page, lang);
  const w = words(lang);
  const { commands, scenario, sample } = lab(page, lang);
  const undo = page === 'undo' ? [
    w('safety'),
    ...outcomes(lang).flatMap(([name, files, staged, history], i) => [
      '### ' + name, w('files') + ' · ' + files + ' / ' + w('staged') + ' · ' + staged + ' / ' + w('history') + ' · ' + history,
      ...commandText([undoCommands[i]], lang),
    ]),
  ] : [];
  return [
    'Adar · ' + library[lang].checked + ' ' + formatDateIn(reviewed, lang) + ' · ' + info.level,
    link(w('source') + ' · Adar ' + version, info.source) + ' · Git ' + gitVersion,
    '## ' + info.title, info.lead, ...undo,
    ...(page === 'inbox' ? answers(providers(lang)) : [w('shell')]),
    ...(sample ? [block(sample)] : []),
    ...(scenario ? [link(w('fixture'), SITE_URL + 'adar-lab.bundle'), w('how')] : []),
    ...commandText(commands, lang),
    ...(scenario ? [w('result'), block(scenario.output)] : []),
    link(w('report'), info.report),
  ];
}

function faqText(page: Topic, lang: Locale, questions: string[][]) {
  const base = absoluteUrl(page, lang) + '#' + anchor('questions', lang);
  return questions.flatMap(([q, a], i) => ['### ' + q, a, link('↗', base + '-' + (i + 1))]);
}

export function readingMinutes(page: Topic, lang: Locale) {
  const parts = isTutorial(page) ? tutorialText(page, lang)
    : page === 'agents' ? agentsText(lang)
    : [guides[page][lang].intro, ...guides[page][lang].steps.flat(), ...guides[page][lang].questions.flat(),
       ...commandText(examples[page].commands, lang), ...extraText(page, lang)];
  return Math.max(1, Math.ceil(parts.join(' ').replace(/\]\([^)]+\)/g, '').split(/\s+/).length / 200));
}

export function tutorialText(page: TutorialKey, lang: Locale) {
  const { copy, commands, docs, related } = tutorials[page];
  const t = copy[lang];
  const l = library[lang];
  const task = page === 'cleanup' || page === 'aiReview' ? practice[page][lang] : null;
  const checklist = task ? [
    '## ' + task.title, task.hint,
    task.items.map((item, i) => '- [' + (task.solution?.includes(i) ? 'x' : ' ') + '] ' + item).join('\n'),
    ...(task.result ? [task.result[1]] : []),
  ] : [];
  return [
    heading(page, lang, t.question), t.answer, '## ' + t.prompt, ...answers(t.rows),
    '## ' + l.steps, steps(t.steps),
    '## ' + (page === 'inbox' ? l.search : l.commands), t.before,
    ...commandText(commands, lang),
    '### ' + l.check, t.after, ...fieldText(page, lang), ...checklist, '## ' + l.faq,
    ...faqText(page, lang, [...t.faq, ...field(page, lang).questions]),
    ...(page === 'terminals' ? [`[${home[lang].pocket.link}](${absoluteUrl('mobile', lang)})`] : []),
    ...further(lang, docs, related), download(page, lang),
  ];
}

export function extraText(page: keyof typeof extras, lang: Locale) {
  const { copy, docs, related } = extras[page];
  const t = copy[lang];
  return ['## ' + t.prompt, t.before, ...answers(t.rows), t.after, ...fieldText(page, lang),
    ...(page === 'agents' ? ['## ' + library[lang].faq, ...faqText(page, lang, field(page, lang).questions)] : []),
    ...further(lang, docs, related)];
}

export function agentsText(lang: Locale) {
  const t = agents[lang];
  const part = (p: { title: string; text: string; items: string[][] }) => ['## ' + p.title, p.text,
    p.items.map(([name, text]) => `- **${name}** ${plainText(text)}`).join('\n')];
  return [
    heading('agents', lang, t.hero.title), t.hero.lede, ...part(t.run),
    '## ' + t.reminders.title, t.reminders.text, t.reminders.ticks.map(s => '- ' + plainText(s)).join('\n'), plainText(t.reminders.note),
    ...part(t.read), ...part(t.editor), ...part(t.ship),
    '## ' + t.yours.title, t.yours.text, t.yours.ticks.map(s => '- ' + s).join('\n'),
    ...extraText('agents', lang), download('agents', lang), t.legal,
  ];
}
