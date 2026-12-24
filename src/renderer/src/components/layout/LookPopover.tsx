import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Image } from 'lucide-react'
import { api, isElectron } from '@renderer/api/client'
import { IconMark, PictureMark } from '@renderer/components/common/ProjectIcon'
import { toast } from '@renderer/components/common/toast'
import { GROUP_COLOR_LABELS, groupLine } from '@renderer/lib/groupColors'
import { loadIcon, pictureOf, type IconPicture } from '@renderer/lib/iconFiles'
import { isCustomGroupColor } from '@shared/groupColor'
import { isIconFile, PROJECT_ICONS, type ProjectIcon } from '@shared/projectIcon'
import { TAB_GROUP_COLORS, type GroupColor, type TabGroup } from '@shared/types'
import { onClickOutside } from './hooks'

export interface LookProps {
  name: string
  /** The project whose own logo is offered; a group has none. */
  repo?: string
  color: GroupColor | null
  icon: ProjectIcon | null
  /** What can be chosen of its colour: a tab in a group has the group's. */
  colours: 'any' | 'required' | 'none'
  others: readonly TabGroup[]
  onColor(color: GroupColor | null): void
  onCustom(): void
  onIcon(icon: ProjectIcon | null): void
}

const iconLabel = (name: string): string => {
  const words = name.replace(/-2$/, '').replace(/-/g, ' ')
  return words[0].toUpperCase() + words.slice(1)
}

export function LookPanel({ name, color, icon, colours, others, logo, onColor, onCustom, onIcon, onLogo, onFile }: LookProps & { logo: IconPicture | null; onLogo(): void; onFile(): void }) {
  const ownPicture = isIconFile(icon)
  const custom = !!color && isCustomGroupColor(color)
  return (
    <>
      {colours !== 'none' && (
        <section>
          <h3>Colour</h3>
          <div className="tb-look-colours">
            {colours === 'any' && (
              <button aria-label="No colour" data-tip="No colour" aria-pressed={!color} onClick={() => onColor(null)}>
                <Ban size={16} />
              </button>
            )}
            {TAB_GROUP_COLORS.map((c) => {
              const user = others.find((g) => g.color === c)
              const label = user ? `${GROUP_COLOR_LABELS[c]}\nUsed by ${user.name || 'Unnamed group'}` : GROUP_COLOR_LABELS[c]
              return (
                <button key={c} aria-label={label.replace('\n', ', ')} data-tip={label} aria-pressed={c === color} onClick={() => onColor(c)}>
                  <span className="tb-look-dot" style={{ background: groupLine(c) }} />
                </button>
              )
            })}
            <button aria-label="Custom colour…" data-tip="Custom colour…" aria-pressed={custom} onClick={onCustom}>
              <span className={`tb-look-dot${custom ? '' : ' tb-group-dot-custom'}`} style={custom ? { background: groupLine(color) } : undefined} />
            </button>
          </div>
        </section>
      )}
      <section>
        <h3>Icon</h3>
        {logo && (
          <button className="tb-look-row" onClick={onLogo}>
            <PictureMark picture={logo} color={color} size={16} />
            Use its logo
            <small>found in the project</small>
          </button>
        )}
        <div className="tb-look-icons">
          <button aria-label="No icon" data-tip="No icon" aria-pressed={!icon} onClick={() => onIcon(null)}>
            <Ban size={16} />
          </button>
          {PROJECT_ICONS.map((i) => (
            <button key={i} aria-label={iconLabel(i)} data-tip={iconLabel(i)} aria-pressed={i === icon} onClick={() => onIcon(i)}>
              <IconMark icon={i} color={color} size={16} />
            </button>
          ))}
        </div>
        {isElectron && (
          <button className="tb-look-row" aria-pressed={ownPicture} aria-label={`Choose a file for ${name}`} onClick={onFile}>
            {ownPicture ? <IconMark icon={icon} color={color} size={16} /> : <Image size={16} />}
            Choose a file…
            <small>SVG or PNG</small>
          </button>
        )}
      </section>
    </>
  )
}

export function LookPopover({ anchor, onClose, ...look }: LookProps & { anchor: DOMRect; onClose(): void }) {
  const { name, repo, colours, onIcon } = look
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: anchor.left, top: anchor.bottom + 6 })
  const [logo, setLogo] = useState<IconPicture | null>(null)
  const title = colours === 'none' ? `Icon of ${name}` : `Colour and icon of ${name}`

  useEffect(() => {
    if (!repo || !isElectron) return
    let here = true
    void api
      .findProjectLogo(repo)
      .then((url) => (url ? pictureOf(url) : null))
      .then((p) => here && setLogo(p))
      .catch(() => undefined)
    return () => {
      here = false
    }
  }, [repo])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setPos({
      left: Math.max(8, Math.min(anchor.left, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - el.offsetHeight - 8))
    })
  }, [anchor, logo])

  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('keydown', onKey, true)
    const stop = onClickOutside((t) => !!ref.current?.contains(t), () => close.current())
    return () => {
      window.removeEventListener('keydown', onKey, true)
      stop()
      // Once the custom colour's picker, when this gave way to it, has the keyboard: a page given it back would close it.
      setTimeout(() => {
        if (before instanceof HTMLElement && (document.activeElement === document.body || !document.activeElement)) before.focus()
      })
    }
  }, [])

  const take = async (kept: Promise<string | null>) => {
    try {
      const icon = await kept
      if (!icon) return
      await loadIcon(icon)
      onIcon(icon)
    } catch (err) {
      toast.error(err)
    }
  }

  return createPortal(
    <div ref={ref} className="tb-look" role="dialog" aria-label={title} tabIndex={-1} style={pos}>
      <LookPanel
        {...look}
        logo={logo}
        onLogo={() => repo && void take(api.keepProjectLogo(repo))}
        onFile={() => void take(api.pickProjectIcon({ defaultPath: repo }))}
      />
    </div>,
    document.body
  )
}
