import {
  BookOpen,
  Bot,
  Camera,
  ChartLine,
  Cloud,
  Coffee,
  Database,
  Flag,
  Flame,
  Folder,
  FolderGit2,
  Gamepad2,
  Globe,
  Heart,
  Leaf,
  Package,
  Palette,
  Rocket,
  Server,
  Shield,
  ShoppingCart,
  Smartphone,
  Star,
  Swords,
  Terminal,
  Zap,
  type LucideIcon
} from 'lucide-react'
import { groupInk } from '@renderer/lib/groupColors'
import { useIconFile, type IconPicture } from '@renderer/lib/iconFiles'
import { projectColor } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import { isIconName, type ProjectIcon as Icon, type ProjectIconName } from '@shared/projectIcon'
import type { GroupColor } from '@shared/types'
import './projectIcon.css'

const DRAWN: Record<ProjectIconName, LucideIcon> = {
  flag: Flag,
  globe: Globe,
  swords: Swords,
  bot: Bot,
  terminal: Terminal,
  rocket: Rocket,
  server: Server,
  database: Database,
  smartphone: Smartphone,
  'shopping-cart': ShoppingCart,
  'book-open': BookOpen,
  'chart-line': ChartLine,
  palette: Palette,
  coffee: Coffee,
  camera: Camera,
  'gamepad-2': Gamepad2,
  leaf: Leaf,
  zap: Zap,
  flame: Flame,
  heart: Heart,
  star: Star,
  shield: Shield,
  cloud: Cloud,
  package: Package
}

export function PictureMark({ picture, color, size }: { picture: IconPicture; color: GroupColor | null; size: number }) {
  const box = { width: size, height: size, color: color ? groupInk(color) : undefined }
  if (picture.ink === 'many' || (picture.ink === 'one' && !color)) return <img className="ui-mark-img" src={picture.url} alt="" draggable={false} style={box} />
  return <span className="ui-mark-ink" style={{ ...box, maskImage: `url("${picture.url}")` }} />
}

/** A chosen icon in its colour, or `Fallback` when its picture is gone. */
export function IconMark({ icon, color, size = 14, Fallback = Folder }: { icon: Icon; color: GroupColor | null; size?: number; Fallback?: LucideIcon }) {
  const picture = useIconFile(icon)
  const Drawn = isIconName(icon) ? DRAWN[icon] : Fallback
  return (
    <span className="ui-mark" style={{ width: size, height: size, color: color ? groupInk(color) : undefined }} aria-hidden="true">
      {picture ? <PictureMark picture={picture} color={color} size={size} /> : picture === null && <Drawn size={size} />}
    </span>
  )
}

export function ProjectIcon({ path, plain, size = 14 }: { path: string; plain?: boolean; size?: number }) {
  const icon = useApp((s) => s.settings.tabIcons[path])
  const color = useApp((s) => projectColor(s.settings, path))
  const Fallback = plain ? Folder : FolderGit2
  return icon ? <IconMark icon={icon} color={color} size={size} Fallback={Fallback} /> : <Fallback size={size} color={color ? groupInk(color) : undefined} />
}
