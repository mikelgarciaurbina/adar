import { useEffect, useRef, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { EmptyState } from '@renderer/components/common/Button'
import { formatBytes } from '@renderer/components/diff/targets'

export function Picture({ url, size, name, autoFocus }: { url: string; size?: number; name: string; autoFocus?: boolean }) {
  const [seen, setSeen] = useState<{ url: string; w: number; h: number } | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (autoFocus) root.current?.focus()
  }, [])
  const facts = size === undefined ? '' : [seen?.url === url && `${seen.w} × ${seen.h}`, formatBytes(size)].filter(Boolean).join(' · ')
  if (broken === url) {
    return (
      <div className="ed-failed">
        <EmptyState icon={<ImageOff size={28} />} title="Adar cannot show this picture">
          <p className="ed-failed-why">What is in {name} cannot be read as a picture.</p>
        </EmptyState>
      </div>
    )
  }
  return (
    <div ref={root} className="ed-picture" tabIndex={-1}>
      <div className="ed-picture-stage">
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(e) => setSeen({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={() => setBroken(url)}
        />
      </div>
      {facts && <div className="ed-status">{facts}</div>}
    </div>
  )
}
