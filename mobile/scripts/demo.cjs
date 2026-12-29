// Start the real Desktop app with a disposable project and its own profile.
// No changes to the installed Adar, no Metro, no automatic remote access.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')

if (process.platform !== 'darwin') {
  console.error('La conexión de Adar Mobile requiere Adar Desktop en un Mac.')
  process.exit(1)
}
const check = process.argv.includes('--check')
const root = path.resolve(__dirname, '../..')
const electron = require('electron')
process.umask(0o077)
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-mobile-demo-')))
const data = path.join(temp, 'profile')
const repo = path.join(temp, 'Demo-Adar')
const home = path.join(temp, 'home')
const out = path.join(temp, 'out')
const env = {
  HOME: home, TMPDIR: temp, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', SHELL: '/bin/sh',
  LANG: 'en_US.UTF-8', USER: 'adar-demo', LOGNAME: 'adar-demo',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
  ADAR_USER_DATA: data
}

function prepare() {
  for (const dir of [data, repo, home]) fs.mkdirSync(dir)
  const git = (...args) => execFileSync('/usr/bin/git', args, { cwd: repo, env, stdio: 'pipe' })
  const commit = (file, contents, subject, description) => {
    fs.writeFileSync(path.join(repo, file), contents + '\n')
    git('add', '--', file)
    git('commit', '-qm', subject, '-m', description)
  }
  git('init', '-q', '--template=', '-b', 'main')
  git('config', 'user.name', 'Demo Adar')
  git('config', 'user.email', 'demo@example.invalid')
  commit('README.md', '# Demo de Adar\n\nProyecto temporal de prueba.', 'Start the sample store',
    'Introduce the disposable project used for mobile pairing.')
  git('checkout', '-qb', 'tienda/cesta')
  commit('cesta.ts', 'export const total = (precio: number, unidades: number) => precio * unidades', 'Calculate the cart total',
    'Multiply the unit price by the number of items in the cart.')
  git('checkout', '-q', 'main')
  commit('catalogo.ts', 'export const frutas = ["Pera", "Manzana"]', 'Add seasonal fruit to the catalog',
    'List pears and apples as the first products in the store.')
  git('merge', '--no-ff', 'tienda/cesta', '-m', 'Merge the shopping cart into the store\n\nCombine the total calculation with the product catalog.')
  const remote = path.join(temp, 'demo.git')
  git('init', '-q', '--bare', '--template=', '-b', 'main', remote)
  git('remote', 'add', 'origin', remote)
  git('push', '-qu', 'origin', 'main')
  commit('README.md', '# Demo de Adar\n\nPrueba el grafo, las ramas y los cambios.', 'Document the mobile demo',
    'Invite readers to explore the graph, branches and working tree.')
  fs.appendFileSync(path.join(repo, 'catalogo.ts'), 'export const destacados = ["Pera"]\n')
  if (check) {
    const read = (...args) => git(...args).toString().trim()
    if (read('remote', 'get-url', '--push', '--all', 'origin') !== remote ||
        read('rev-list', '--count', 'origin/main..HEAD') !== '1' ||
        read('rev-list', '--count', '--merges', 'HEAD') !== '1' ||
        read('diff', '--name-only') !== 'catalogo.ts') {
      throw new Error('La demo debe tener un origen local, un merge, un commit pendiente y un cambio sin preparar.')
    }
  }
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({
    openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, globalShortcut: false,
    checkForUpdates: false, menuBarIcon: false, terminalReopen: false, terminalShellIntegration: false
  }))
}

async function desktop(args) {
  const child = spawn(electron, args, { cwd: root, env,
    stdio: ['ignore', check ? 'pipe' : 'ignore', 'ignore'], timeout: check ? 60_000 : 0 })
  let verified = false
  let interrupted = false
  let output = ''
  child.stdout?.setEncoding('utf8').on('data', chunk => {
    output = (output + chunk).slice(-4096)
    if (output.includes('[capture] js → true')) verified = true
  })
  const stop = () => {
    interrupted = true
    if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM')
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    const [status] = await once(child, 'close')
    if (check && (!verified || status !== 0)) throw new Error('No se pudo comprobar el proyecto temporal o el acceso inicial.')
    if (!interrupted && status !== 0) throw new Error('La ventana de prueba se cerró con un error.')
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}

async function launch() {
  console.log('Preparando una copia temporal de Adar Desktop…')
  execFileSync(process.execPath, [path.join(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'build', '--outDir', out],
    { cwd: root, env: { ...env, PATH: path.dirname(process.execPath) + ':' + env.PATH }, stdio: 'pipe' })
  const args = [path.join(out, 'main/index.js'), '--use-mock-keychain']
  if (check) {
    // Test only the initial state. Never click Enable or create a pairing code.
    const steps = path.join(temp, 'steps.json')
    env.ADAR_CAPTURE_STEPS = steps
    const inspect = `(async () => {
      for (let i=0;i<60;i++) {
        const {value:s} = await window.adarBridge.invoke('mobileAdmin', [{action:'inspect'}])
        if (s?.projects.length === 1) return s.projects[0].path === ${JSON.stringify(repo)} &&
          !s.enabled && !s.running && !s.pending && !s.invitation && !s.devices.length
        await new Promise(resolve => setTimeout(resolve, 200))
      }
      return false
    })()`
    fs.writeFileSync(steps, JSON.stringify([{ js: inspect }]))
    await desktop(args)
    console.log('Demo-Adar abierto. Acceso móvil desactivado y sin dispositivos.')
    return
  }
  console.log([
    'Esta sesión y su repositorio se borran al salir. No abras proyectos reales ni introduzcas credenciales.',
    'En Settings → Mobile activa Remote access, revisa la IP y pulsa Show QR code.',
    'Compara las seis cifras. Elige Demo-Adar y deja solo Status and history para probar el grafo.',
    'Las terminales pueden ejecutar órdenes con tu cuenta del Mac. La carpeta temporal no limita una shell.',
    'Al terminar, revoca el dispositivo y sal de esta ventana de Adar con ⌘Q.'
  ].join('\n'))
  // Wait for this Electron process before removing its profile, including
  // if the user interrupts the command in the terminal.
  await desktop(args)
}

async function main() {
  prepare()
  await launch()
}

main().finally(() => {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
}).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
