// The desktop app's own tokens, read from its stylesheet so this page cannot drift from it.
import source from '../../../src/renderer/src/styles/theme.css?raw';

const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
  selector: selector.trim(),
  values: Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])),
}));
const pick = (test: (selector: string) => boolean) => Object.assign({}, ...blocks.filter((b) => test(b.selector)).map((b) => b.values)) as Record<string, string>;

const shared = pick((s) => s === ':root');
const night = pick((s) => s.includes("[data-theme='dark']"));
const day = { ...night, ...pick((s) => s === "[data-theme='light']") };

export function appToken(name: string): string {
  const value = shared[name] ?? night[name];
  if (!value) throw new Error(`Missing app token ${name}`);
  return value;
}

const resolve = (value: string, theme: Record<string, string>): string => value.replace(/var\((--[\w-]+)\)/g, (_, name) => resolve(theme[name] ?? appToken(name), theme));

const USED = ['--chrome', '--bg-0', '--bg-1', '--bg-2', '--bg-3', '--bg-4', '--bg-input', '--border', '--border-strong', '--text-0', '--text-1', '--text-2', '--text-3',
  '--accent', '--accent-fill', '--accent-text', '--accent-edge', '--accent-soft', '--accent-line', '--focus', '--danger', '--shadow-2', '--lane-3', '--lane-3-ink', '--lane-4', '--lane-4-ink', '--lane-5', '--lane-5-ink'];
const METRICS = ['--radius-xs', '--radius-sm', '--radius', '--radius-lg', '--radius-full', '--fs-xs', '--fs-sm', '--fs-md', '--fs-lg', '--tabbar-h', '--tab-h', '--toolbar-h', '--bar-gutter',
  '--control-h-row', '--count-h', '--wash', '--edge'];

/** Inline custom properties (`--app-…`) that dress a preview in one theme of the app. */
export const appThemes = [night, day].map((theme) =>
  [...USED.map((n) => [n, theme[n] && resolve(theme[n], theme)]), ...METRICS.map((n) => [n, appToken(n)])]
    .map(([name, value]) => {
      if (!value) throw new Error(`Missing app token ${name}`);
      return `--app-${name.slice(2)}:${value}`;
    })
    .join(';'));
