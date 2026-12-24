import { useEffect } from 'react'
import { create } from 'zustand'
import { api, isElectron } from '@renderer/api/client'
import { isIconFile, type ProjectIcon } from '@shared/projectIcon'

/** What of a picture is redrawn in the project's colour: all that has one colour, even without a project colour when it is grey. */
export type Ink = 'many' | 'one' | 'grey'

export interface IconPicture {
  url: string
  ink: Ink
}

const useIconFiles = create<{ files: Record<string, IconPicture | null> }>(() => ({ files: {} }))
const asked = new Set<string>()

/** A picture with no transparency is a filled square: as a mask nothing of it would be left to see. */
export function inkOf(pixels: ArrayLike<number>): Ink {
  const low = [255, 255, 255]
  const high = [0, 0, 0]
  let clear = 0
  let solid = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3]
    if (alpha < 16) clear++
    if (alpha < 200) continue
    solid++
    for (let c = 0; c < 3; c++) {
      low[c] = Math.min(low[c], pixels[i + c])
      high[c] = Math.max(high[c], pixels[i + c])
    }
  }
  if (!solid || clear < pixels.length / 4 / 50) return 'many'
  if (high.some((v, c) => v - low[c] > 28)) return 'many'
  return Math.max(...high) - Math.min(...low) <= 40 ? 'grey' : 'one'
}

const SIDE = 48

export async function pictureOf(url: string): Promise<IconPicture> {
  const img = new Image()
  img.src = url
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return { url, ink: 'many' }
  const [w, h] = [img.naturalWidth || SIDE, img.naturalHeight || SIDE]
  const scale = SIDE / Math.max(w, h)
  ctx.drawImage(img, (SIDE - w * scale) / 2, (SIDE - h * scale) / 2, w * scale, h * scale)
  return { url, ink: inkOf(ctx.getImageData(0, 0, SIDE, SIDE).data) }
}

const keep = (name: string, picture: IconPicture | null) => useIconFiles.setState((s) => ({ files: { ...s.files, [name]: picture } }))

/** Read a picture again, whatever came of it before; rejects when it cannot be shown. */
export async function loadIcon(name: string): Promise<void> {
  asked.add(name)
  try {
    const url = await api.readProjectIcon(name)
    if (!url) throw new Error('The picture is gone')
    keep(name, await pictureOf(url))
  } catch {
    asked.delete(name)
    keep(name, null)
    throw new Error('That picture cannot be shown: it may be damaged')
  }
}

export const iconFile = (name: string): IconPicture | null | undefined => useIconFiles.getState().files[name]

/** Whether an icon keeps its own colours instead of being drawn in its project's, which then has to show elsewhere. */
export const keepsColours = (files: Record<string, IconPicture | null>, icon: ProjectIcon | undefined): boolean => !!icon && files[icon]?.ink === 'many'

export function useKeepsColours(): (icon: ProjectIcon | undefined) => boolean {
  const files = useIconFiles((s) => s.files)
  return (icon) => keepsColours(files, icon)
}

/** Undefined while it is read, null when it is gone. */
export function useIconFile(icon: ProjectIcon | undefined): IconPicture | null | undefined {
  const file = isIconFile(icon) ? icon : null
  const picture = useIconFiles((s) => (file ? s.files[file] : undefined))
  useEffect(() => {
    if (!file || asked.has(file)) return
    void loadIcon(file).catch(() => undefined)
  }, [file])
  return file && isElectron ? picture : null
}
