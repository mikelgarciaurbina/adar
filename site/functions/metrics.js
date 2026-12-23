import { LOCALES, ROUTES, TUTORIAL_KEYS } from '../src/i18n/routes.ts';
import { installers, sources } from '../src/lib/metrics.js';

const guides = new Set([...TUTORIAL_KEYS, 'agents', 'worktrees', 'recovery']);
const exercises = new Set(['undo', 'parallel', 'aiReview', 'cleanup', 'partial', 'conflicts']);
const site = 'https://adargit.com';
const reply = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

// Only normalized dimensions reach Analytics Engine. No request logs, IPs, cookies or raw URLs.
export function onRequest({ request, env }) {
  if (request.method !== 'POST') return reply(405);
  const headers = request.headers;
  if (new URL(request.url).origin !== site || headers.get('Origin') !== site ||
      (headers.has('Sec-Fetch-Site') && headers.get('Sec-Fetch-Site') !== 'same-origin')) return reply(403);
  if (headers.get('DNT') === '1' || headers.get('Sec-GPC') === '1') return reply(204);
  const data = headers.get('X-Adar-Metric')?.split(',');
  if (data?.length !== 5) return reply(400);
  const [event, page, lang, source, file] = data;
  if (!Object.hasOwn(ROUTES, page) || !LOCALES.includes(lang) || !sources.has(source)) return reply(400);
  const allowed = event === 'view' || event === 'cta'
    || ((event === 'scroll75' || event === 'command_copy') && guides.has(page))
    || (event === 'demo' && TUTORIAL_KEYS.includes(page))
    || (event === 'exercise' && exercises.has(page));
  if (event === 'download' ? !installers.has(file) : !allowed || file !== '-') return reply(400);

  if (!env.SITE_METRICS) return reply(503);
  env.SITE_METRICS.writeDataPoint({
    indexes: [page],
    blobs: [event, page, lang, source, file, installers.get(file) ?? '-'],
  });
  return reply(204);
}
