import { PRODUCT_KEYS, absoluteUrl, anchor, downloadUrl, formatDateIn, pageUrl, type Locale, type ProductKey } from '../i18n/config';
import { identity, product, reviewed } from '../i18n/product';
import { everything } from '../i18n/product/features';
import type { Destination } from '../i18n/product/types';
import { library, topicInfo } from '../i18n/tutorials';
import { ui } from '../i18n/ui';
import { home } from '../i18n/home';
import { privacy } from '../i18n/privacy';
import { REPO_URL, SITE_URL } from './url';

export const advisory = REPO_URL + '/security/advisories/new';
export const creator = 'https://github.com/mikelgarciaurbina';
export const license = REPO_URL + '/blob/main/LICENSE';
export const latestReleaseUrl = REPO_URL + '/releases/latest';
export const contributing = REPO_URL + '/blob/main/CONTRIBUTING.md';

// The homepage and product pages describe one application with the same identifier.
export const application = {
  '@type': 'SoftwareApplication', '@id': SITE_URL + '#adar', name: 'Adar',
  applicationCategory: 'DeveloperApplication', applicationSubCategory: 'Terminal and Git client',
  featureList: ['Terminal for Claude Code, Codex, Gemini CLI and Grok', 'Every running agent in one view', 'What each agent has left to commit', 'Commit graph', 'Line staging', 'Pull request review', 'Git worktrees', 'File editor'],
  operatingSystem: ['macOS (Apple Silicon)', 'Windows (x64)', 'Linux (x64)'],
  isAccessibleForFree: true, license, sameAs: [REPO_URL],
};
export const author = { '@type': 'Person', name: 'Mikel García', url: creator };
export const offer = (lang: Locale) => ({
  '@type': 'Offer', price: '0', priceCurrency: 'EUR', url: absoluteUrl('pricing', lang),
});

// Link the timeline to immutable objects. The short hash is what readers see.
const commits = [
  '71e9cdb7528129d8258205891e5eec761dcdb397', '2f120c72996415e0cac1f784e151cf067b866b69',
  '6c06687ded54da36d0873a549368f7567354eb87', '5f5ed642da55dbf8195c1b1d3f1a9b6ee16b68d9',
  '4948e13c3fde3bfa334321386a41809998923d09',
];

export function commitLink(short: string) {
  const sha = commits.find(id => id.startsWith(short));
  if (!sha) throw new Error('Unknown Adar milestone ' + short);
  return REPO_URL + '/commit/' + sha;
}

function destination(key: Destination, lang: Locale) {
  if (key === 'design' || key === 'roadmap') return { label: ui[lang].nav[key], href: pageUrl(key, lang) };
  if (key === 'features' || key === 'pricing' || key === 'about' || key === 'security') {
    return { label: identity[lang][key], href: pageUrl(key, lang) };
  }
  const { question, href } = topicInfo(key, lang);
  return { label: question, href };
}

export function productData(page: ProductKey, lang: Locale) {
  const t = product[page][lang];
  const l = identity[lang];
  const source = REPO_URL + '/blob/main/';
  const sources: Record<ProductKey, [string, string][]> = {
    pricing: [[l.terms, license], ['Open Source Initiative · MIT', 'https://opensource.org/license/mit'], [l.code, REPO_URL]],
    features: [[l.support, REPO_URL + '#download'], [l.version, latestReleaseUrl], [ui[lang].nav.roadmap, pageUrl('roadmap', lang)]],
    security: [[privacy[lang].heading, pageUrl('privacy', lang)], [l.policy, source + 'SECURITY.md'], [l.settings, source + 'src/shared/types.ts'],
      [l.safety, source + 'src/main/hosting/auth.ts'], ['Electron · safeStorage', 'https://www.electronjs.org/docs/latest/api/safe-storage'],
      ['Git · gitcredentials', 'https://git-scm.com/docs/gitcredentials'], [l.website, source + 'site/README.md#what-the-website-counts']],
    about: [[l.author + ' · ' + author.name, creator], [l.code, REPO_URL], [l.terms, license], [l.contribute, contributing]],
  };
  return {
    t, l, sources: sources[page], canonical: absoluteUrl(page, lang),
    sections: t.sections.map(([title, body, key]) => ({ title, body, ...destination(key, lang) })),
    download: downloadUrl(page, lang), questionId: anchor('questions', lang),
  };
}

// The text edition is built from the same material as the visible page.
export function productText(page: ProductKey, lang: Locale) {
  const { t, l, sources, canonical, sections, download, questionId } = productData(page, lang);
  const all = everything[lang];
  const link = (name: string, href: string) => '[' + name + '](' + new URL(href, SITE_URL).href + ')';
  const row = (cells: string[]) => '| ' + cells.join(' | ') + ' |';
  return [
    '# ' + link(t.heading, canonical), t.answer, l.updated + ' · ' + formatDateIn(reviewed, lang),
    ...(page === 'pricing' ? ['**' + l.price + '** · ' + l.cost] : []),
    t.highlights.map(([name, value]) => '- **' + name + '** · ' + value).join('\n'), t.caption,
    '## ' + t.tableTitle,
    [row(t.columns), row(['---','---','---']), ...t.rows.map(([a,b,c]) =>
      row([a, page === 'about' ? link(b, commitLink(b)) : b, c]))].join('\n'),
    '## ' + t.detailTitle,
    ...sections.flatMap(s => ['### ' + s.title, s.body, link(s.label, s.href)]),
    ...(page === 'features' ? ['## ' + all.title, ...all.items.flatMap(([name, body]) => ['### ' + name, body]),
      all.more.map(name => '- ' + name).join('\n')] : []),
    ...(page === 'security' ? ['## ' + l.report, l.reportBody, link(l.advisory, advisory)] : []),
    '## ' + library[lang].faq,
    ...t.faq.flatMap(([q, a], i) => ['### ' + q, a, link('↗', canonical + '#' + questionId + '-' + (i + 1))]),
    '## ' + l.source, sources.map(([label, href]) => '- ' + link(label, href)).join('\n'),
    '## ' + l.more, PRODUCT_KEYS.filter(key => key !== page).map(key => '- ' + link(l[key], pageUrl(key, lang))).join('\n'),
    link(home[lang].hero.download, download),
  ];
}
