import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// The installed Adar holds the lock of its own data folder: sharing it, this one would quit at once.
const data = process.env.ADAR_USER_DATA || resolve(root, '.adar-dev')
mkdirSync(data, { recursive: true, mode: 0o700 })

const env = { ...process.env, ADAR_USER_DATA: data }
delete env.ELECTRON_RUN_AS_NODE
const app = process.platform === 'darwin' ? ['--', '--use-mock-keychain'] : []
const child = spawn(process.execPath, [resolve(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'dev', ...process.argv.slice(2), ...app], { cwd: root, env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 1))
