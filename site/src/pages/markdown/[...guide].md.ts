// Static, readable alternatives to the visual guides. Only the HTML URLs go into the sitemap.
import { productText } from '../../lib/product';
import { isProduct, absoluteUrl, downloadUrl, formatDateIn, EDITIONS, LOCALES, ROUTES, type Edition, type GuideKey, isTutorial, type Locale } from '../../i18n/config';
import { clients, products } from '../../i18n/alternatives';
import { checkedOn, comparisonPages, comparisonUI, names, sourcesFor, type Client } from '../../i18n/comparisons';
import { ui } from '../../i18n/ui';
import { examples, guides, guideUI, plainText } from '../../i18n/guides';
import { home } from '../../i18n/home';
import { field } from '../../i18n/tutorials/field';
import { commandText, extraText, tutorialText, libraryText, agentsText } from '../../lib/tutorial-text';
import { SITE_URL } from '../../lib/url';

interface Props { page: Edition; lang: Locale }

export function getStaticPaths() {
  return EDITIONS.flatMap((page) => LOCALES.map((lang) => ({
    params: { guide: ROUTES[page][lang] }, props: { page, lang },
  })));
}

// Guide copy contains only trusted inline emphasis, serif spans and code.
const inline = (s: string) => plainText(s.replace(/<\/?code>/g, '`').replace(/<\/?i>/g, '*'));

export function GET({ props: { page, lang } }: { props: Props }) {
  const parts = isProduct(page) ? productText(page, lang)
    : page === 'library' ? libraryText(lang)
    : page === 'agents' ? agentsText(lang)
    : isTutorial(page) ? tutorialText(page, lang) : guideText(page, lang);
  return new Response(parts.join('\n\n') + '\n', { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}

function guideText(page: GuideKey, lang: Locale) {
  const t = guides[page][lang];
  const parts = [`# [${plainText(t.heading)}](${absoluteUrl(page, lang)})`, t.intro];
  const copy = comparisonUI(lang);
  const links = sourcesFor(lang);
  const sources = (ids: Client[]) => {
    parts.push(`## ${copy.checked} ${formatDateIn(checkedOn, lang)}`);
    for (const id of ids) {
      parts.push(`**${names[id]}**\n` + links[id].map(([label, href]) => `- [${label}](${href})`).join('\n'));
    }
    parts.push(copy.notice);
  };

  if ('table' in t) {
    const { title, client, picks, rows } = t.table;
    const product = names[client];
    parts.push(`**${copy.choose('Adar')}**\n${picks[0]}`, `**${copy.choose(product)}**\n${picks[1]}`);
    parts.push('## ' + plainText(title));
    for (const [feature, adar, other] of rows) {
      parts.push(`### ${feature}`, `- Adar: ${adar}\n- ${product}: ${other}`);
    }
    parts.push(`[${copy.seeAll}](${absoluteUrl('alternatives', lang)})`);
    sources(['adar', client]);
  }
  if ('directory' in t) {
    const { method, headings, rows, more } = t.directory;
    for (const id of clients) {
      const [fit, ...details] = rows[id];
      parts.push(`## ${names[id]}`, `${fit} · ${products[id].systems.join(' · ')}`,
        details.map((text, i) => `- **${headings[i + 1]}** — ${text}`).join('\n'));
    }
    parts.push('## ' + more, comparisonPages.map((key) =>
      `- [${ui[lang].guides[key]}](${absoluteUrl(key, lang)})`).join('\n'), method);
    sources(clients);
  }

  parts.push(inline(t.caption));
  parts.push('## ' + plainText(t.stepsTitle),
    t.steps.map(([title, text], i) => `${i + 1}. **${title}** ${inline(text)}`).join('\n'));

  if (page === 'worktrees' || page === 'recovery') {
    const { terminal } = guides[page][lang];
    const { commands, doc } = examples[page];
    parts.push('## ' + plainText(terminal.title), inline(terminal.text),
      ...commandText(commands, lang), `[${terminal.docs}](https://git-scm.com/docs/${doc})`);
  }

  parts.push('## ' + guideUI[lang].questions);
  for (const [question, answer] of t.questions) parts.push('### ' + question, inline(answer));
  if (page === 'worktrees' || page === 'recovery') {
    for (const [question, answer] of field(page, lang).questions) parts.push('### ' + question, answer);
  }
  if ('table' in t || 'directory' in t || page === 'mac') parts.push(`[${home[lang].pocket.link}](${absoluteUrl('mobile', lang)})`);
  parts.push(`[${t.related[1]}](${absoluteUrl(t.related[0], lang)})`,
    `[${home[lang].hero.download}](${new URL(downloadUrl(page, lang), SITE_URL).href})`);

  if (page === 'worktrees' || page === 'recovery') parts.push(...extraText(page, lang));
  return parts;
}
