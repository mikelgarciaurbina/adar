import { createHash, randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { AdarApi } from '@shared/api'
import { AdarError } from '@shared/errors'
import { IMAGE_TYPES } from '@shared/files'
import { isIconFile, MAX_ICON_BYTES } from '@shared/projectIcon'
import { fileAt, locate, readBytes } from './files'
import type { GitContext } from './git/context'

const invalid = (message: string) => new AdarError({ message, code: 'INVALID_ARGUMENT' })

const FOLDERS = ['', 'public', 'static', 'assets', 'src/assets', 'src/app', 'app', 'design', 'build', 'resources', 'docs', '.github', 'site/public', 'web/public']
const NAMES = ['logo', 'favicon', 'icon-small', 'icon', 'app-icon', 'apple-touch-icon']
const PLACES = ['svg', 'png'].flatMap((type) => FOLDERS.flatMap((folder) => NAMES.map((name) => path.join(folder, `${name}.${type}`))))

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

interface Picture {
  data: Buffer
  type: 'svg' | 'png'
}

/** Only the start is looked at: a hostile file must not keep the main process busy. */
function isSvg(data: Buffer): boolean {
  const start = data.subarray(0, 16 * 1024).toString('utf8').replace(/<!--[\s\S]*?-->/g, '')
  return /<([a-z][^\s/>]*)/i.exec(start)?.[1] === 'svg' && start.includes('http://www.w3.org/2000/svg')
}

const urlOf = ({ data, type }: Picture): string => `data:${IMAGE_TYPES[type]};base64,${data.toString('base64')}`

async function readIcon(p: string, root?: string): Promise<Picture> {
  const real = await locate(p, root)
  const name = path.basename(real)
  const stat = await fileAt(real)
  if (!stat) throw new AdarError({ message: `There is no file at ${real}`, code: 'NOT_FOUND' })
  if (stat.size > MAX_ICON_BYTES) throw invalid(`${name} is too large for an icon: 1 MB at most`)
  const { data } = await readBytes(real)
  if (data.length > MAX_ICON_BYTES) throw invalid(`${name} is too large for an icon: 1 MB at most`)
  if (data.subarray(0, PNG.length).equals(PNG)) return { data, type: 'png' }
  if (/\.svg$/i.test(name) && isSvg(data)) return { data, type: 'svg' }
  throw invalid(`${name} is not an SVG or PNG picture`)
}

export async function findLogo(repo: unknown): Promise<Picture | null> {
  if (typeof repo !== 'string' || !path.isAbsolute(repo)) throw invalid('A project is named by its full path')
  for (const place of PLACES) {
    const file = path.join(repo, place)
    if (!(await fs.lstat(file).catch(() => null))?.isFile()) continue
    const found = await readIcon(file, repo).catch(() => null)
    if (found) return found
  }
  return null
}

const iconsFolder = (userData: string): string => path.join(userData, 'icons')

async function keep(userData: string, picture: Picture): Promise<string> {
  const folder = iconsFolder(userData)
  const name = `${createHash('sha256').update(picture.data).digest('hex').slice(0, 32)}.${picture.type}`
  const file = path.join(folder, name)
  await fs.mkdir(folder, { recursive: true, mode: 0o700 })
  if (await fs.lstat(file).catch(() => null)) return name
  const tmp = path.join(folder, `${randomBytes(6).toString('hex')}.tmp`)
  try {
    await fs.writeFile(tmp, picture.data, { mode: 0o600, flag: 'wx' })
    await fs.rename(tmp, file)
  } finally {
    await fs.rm(tmp, { force: true })
  }
  return name
}

type IconOps = Pick<AdarApi, 'findProjectLogo' | 'keepProjectLogo' | 'pickProjectIcon' | 'readProjectIcon'>

export function createProjectIconOps(ctx: GitContext): IconOps {
  const { platform } = ctx
  const desktop = (): void => {
    if (!platform.isElectron) throw invalid('Pictures for projects are only kept in the desktop app')
  }
  return {
    async findProjectLogo(repo) {
      desktop()
      const found = await findLogo(repo)
      return found && urlOf(found)
    },
    async keepProjectLogo(repo) {
      desktop()
      const found = await findLogo(repo)
      return found && keep(platform.userDataDir, found)
    },
    async pickProjectIcon(opts) {
      desktop()
      const defaultPath = typeof opts?.defaultPath === 'string' && path.isAbsolute(opts.defaultPath) ? opts.defaultPath : undefined
      const file = await platform.pickFile?.({ title: 'Choose an icon', defaultPath, filters: [{ name: 'SVG or PNG', extensions: ['svg', 'png'] }] })
      return file ? keep(platform.userDataDir, await readIcon(await fs.realpath(file))) : null
    },
    async readProjectIcon(name) {
      desktop()
      if (!isIconFile(name)) throw invalid('That is not an icon Adar keeps')
      const picture = await readIcon(path.join(iconsFolder(platform.userDataDir), name)).catch(() => null)
      return picture && urlOf(picture)
    }
  }
}
