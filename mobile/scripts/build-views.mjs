// Bundle Desktop's editor/terminal locally. Never interpolate a project path,
// buffer or credential into this HTML. Neither view has network access.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const font = await readFile('node_modules/@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf', 'base64')
// The signs that iOS draws as emoji or Android does not have: see make-symbols.py.
const symbols = await readFile('assets/AdarSymbols.ttf', 'base64')
const base = `@font-face{font-family:Geist;src:url(data:font/ttf;base64,${font})}
@font-face{font-family:Symbols;src:url(data:font/ttf;base64,${symbols})}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body,#root{width:100%;height:100%;margin:0;padding:0;overscroll-behavior:none;-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{background:transparent;color:inherit;font:14px Geist,Symbols,monospace}
#root{overflow:auto}
input,button{font-size:16px}
:focus{outline:none}`
await mkdir('src/generated', { recursive: true })
for (const name of ['terminal', 'editor']) {
  const bundle = await build({
    entryPoints: ['views/' + name + '.ts'], bundle: true, minify: true,
    write: false, platform: 'browser', target: ['safari16', 'chrome100'], legalComments: 'inline'
  })
  const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const hash = createHash('sha256').update(js).digest('base64')
  const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'`
  const css = name === 'terminal' ? await readFile('../node_modules/@xterm/xterm/css/xterm.css', 'utf8') : ''
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"><style>${base}\n${css}</style></head><body><main id="root"></main><script>${js}</script></body></html>`
  await writeFile('src/generated/' + name + '.js', 'module.exports = ' + JSON.stringify(html) + '\n')
  await writeFile('src/generated/' + name + '.d.ts', 'declare const html: string\nexport default html\n')
}

// The native reader needs parser offsets, without CodeMirror's browser UI.
// Resolve the existing Desktop dependencies here to keep Metro isolated.
const syntax = await build({
  entryPoints: ['views/lex.ts'], bundle: true, minify: true, write: false,
  format: 'cjs', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2020', legalComments: 'inline'
})
await writeFile('src/generated/lex.js', syntax.outputFiles[0].contents)
await writeFile('src/generated/lex.d.ts', "export { lex } from '../../views/lex'\n")
