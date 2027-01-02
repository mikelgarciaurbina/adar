// An experimental index of public documentation, built from the same localized copy as the site.
import { identity, product } from '../i18n/product';
import { isProduct, absoluteUrl, EDITIONS, isTutorial, LOCALES, LOCALE_INFO, markdownUrl } from '../i18n/config';
import { guides } from '../i18n/guides';
import { home } from '../i18n/home';
import { agents } from '../i18n/agents';
import { library, tutorials } from '../i18n/tutorials';
import { roadmap } from '../i18n/roadmap';
import { design } from '../i18n/design';
import { privacy } from '../i18n/privacy';
import { mobile } from '../i18n/mobile';
import { REPO_URL } from '../lib/url';

const pages = { home, mobile, roadmap, design, privacy };
const link = (name: string, href: string, note: string) => `- [${name}](${href}): ${note}`;

export function GET() {
  const sections = LOCALES.map((lang) => {
    const links = (Object.keys(pages) as (keyof typeof pages)[]).map((page) => {
      const { title, description } = pages[page][lang].meta;
      return link(title, absoluteUrl(page, lang), description);
    });
    for (const key of EDITIONS) {
      const { title, description } = isProduct(key) ? product[key][lang]
        : key === 'agents' ? agents[lang].meta
        : key === 'library' ? library[lang]
        : isTutorial(key) ? tutorials[key].copy[lang]
        : guides[key][lang];
      links.push(link(title, markdownUrl(key, lang), description));
    }
    return `## ${LOCALE_INFO[lang].name}\n\n${links.join('\n')}`;
  });

  const text = [
    '# Adar', '> ' + identity.en.summary,
    'Adar is an MIT-licensed desktop terminal with a Git client and a file editor, for macOS (Apple silicon), Windows x64 and Linux x86-64. Adar Mobile, for iPhone, iPad and Android, shows and answers the agents that run in Adar on a Mac. The app interface is in English. Its website is available in English, Spanish and Basque.',
    ...sections,
    '## Optional',
    [link('GitHub', REPO_URL, 'Source code and build instructions.'),
     link('Releases', REPO_URL + '/releases/latest', 'Latest stable version and installers.'),
     link('License', REPO_URL + '/blob/main/LICENSE', 'MIT license terms.')].join('\n'),
  ].join('\n\n');
  return new Response(text + '\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
