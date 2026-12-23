// Languages, localized routes and localized in-page anchors. English is the default and lives at the root;
// Spanish and Basque live under /es and /eu, with page slugs and anchors in their own language.
import { url, SITE_URL } from '../lib/url';
import { PLATFORMS, ROUTES, type Edition, type Locale, type PageKey } from './routes';
export { PRODUCT_KEYS, type ProductKey, isProduct, isTutorial, EDITIONS, TUTORIAL_KEYS, type TutorialKey, type Edition, GUIDE_KEYS, LOCALES, ROUTES, type GuideKey, type Locale, type PageKey } from './routes';
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_INFO: Record<Locale, { name: string; short: string; og: string; intl: string }> = {
  en: { name: 'English', short: 'EN', og: 'en_US', intl: 'en' },
  es: { name: 'Español', short: 'ES', og: 'es_ES', intl: 'es' },
  eu: { name: 'Euskara', short: 'EU', og: 'eu_ES', intl: 'eu' },
};

// Section ids that are linked to from other pages (or from the navigation).
export const ANCHORS = {
  name: { en: 'name', es: 'nombre', eu: 'izena' },
  features: { en: 'features', es: 'funciones', eu: 'ezaugarriak' },
  download: { en: 'download', es: 'descarga', eu: 'deskarga' },
  changelog: { en: 'changelog', es: 'novedades', eu: 'berritasunak' },
  contribute: { en: 'contribute', es: 'contribuir', eu: 'lagundu' },
  next: { en: 'next', es: 'proximo', eu: 'hurrengoa' },
  later: { en: 'later', es: 'mas-adelante', eu: 'geroago' },
  shipped: { en: 'shipped', es: 'publicado', eu: 'argitaratua' },
  loop: { en: 'loop', es: 'ciclo', eu: 'zikloa' },
  merge: { en: 'merge', es: 'fusion', eu: 'bateratzea' },
  how: { en: 'how-it-works', es: 'como-funciona', eu: 'nola-dabilen' },
  compare: { en: 'comparison', es: 'comparativa', eu: 'alderaketa' },
  example: { en: 'example', es: 'ejemplo', eu: 'adibidea' },
  practice: { en: 'practice', es: 'practica', eu: 'praktika' },
  steps: { en: 'steps', es: 'pasos', eu: 'urratsak' },
  commands: { en: 'commands', es: 'comandos', eu: 'komandoak' },
  details: { en: 'details', es: 'detalles', eu: 'xehetasunak' },
  questions: { en: 'questions', es: 'preguntas', eu: 'galderak' },
  notifications: { en: 'notifications', es: 'notificaciones', eu: 'jakinarazpenak' },
  reminders: { en: 'reminders', es: 'recordatorios', eu: 'gogorarazleak' },
  editor: { en: 'editor', es: 'editor', eu: 'editorea' },
  logo: { en: 'logo', es: 'logo', eu: 'logoa' },
  color: { en: 'color', es: 'color', eu: 'kolorea' },
} satisfies Record<string, Record<Locale, string>>;
export type AnchorKey = keyof typeof ANCHORS;

export const anchor = (key: AnchorKey, lang: Locale) => ANCHORS[key][lang];

/** Site-relative URL of a page (and optional section) in a language. */
export function pageUrl(page: PageKey, lang: Locale, section?: AnchorKey) {
  return url(ROUTES[page][lang]) + (section ? `#${ANCHORS[section][lang]}` : '');
}

/** Absolute URL of a page in a language (canonical, hreflang, sitemap). */
export const absoluteUrl = (page: PageKey, lang: Locale) => SITE_URL + ROUTES[page][lang];
export const markdownUrl = (page: Edition, lang: Locale) => SITE_URL + 'markdown/' + ROUTES[page][lang] + '.md';

/** A platform guide can be read on a different device from the one being set up. */
export function downloadUrl(page: PageKey, lang: Locale) {
  const platform = PLATFORMS.find((key) => key === page);
  return pageUrl('home', lang) + (platform ? '?os=' + platform : '') + '#' + anchor('download', lang);
}

// Basque short dates in CLDR read "2026 urr. 21(a)"; the numeric form is the clearer convention there.
export const formatDateIn = (iso: string, lang: Locale) => (lang === 'eu'
  ? iso.slice(0, 10).replaceAll('-', '/')
  : new Date(iso).toLocaleDateString(LOCALE_INFO[lang].intl, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }));
