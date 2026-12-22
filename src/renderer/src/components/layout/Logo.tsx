/** The same artwork as build/icon.svg, resources/tray and site/public/assets: change them together. */
export function AdarLogo({ size = 48, className, bare = false }: { size?: number; className?: string; bare?: boolean }) {
  const Mark = size <= 32 ? SmallMark : FullMark
  return (
    <svg className={className} width={size} height={size} viewBox={bare ? '1 2 62 62' : '0 0 64 64'} aria-hidden="true" focusable="false">
      {bare ? (
        <Mark color="var(--logo-mark)" />
      ) : (
        <>
          <rect width="64" height="64" rx="14.4" fill="var(--logo-tile)" />
          <g transform="translate(8.22 8.00) scale(0.743)">
            <Mark color="var(--logo-tile-mark)" />
          </g>
        </>
      )}
    </svg>
  )
}

function FullMark({ color }: { color: string }) {
  return (
    <>
      <g fill="none" stroke={color} strokeWidth="6.2" strokeLinecap="round">
        <path d="M32 59.5V50.5" />
        <path d="M32 50.5C32 44.5 27 43 22.5 40.7C14.5 36.7 11.4 31 11 23C10.7 17 10 13.5 8.4 10" />
        <path d="M32 50.5C32 44.5 37 43 41.5 40.7C49.5 36.7 52.6 31 53 23C53.3 17 54 13.5 55.6 10" />
        <path d="M23.2 41C20 37.5 20.4 31 21.8 23" />
        <path d="M40.8 41C44 37.5 43.6 31 42.2 23" />
      </g>
      <g fill={color}>
        <circle cx="8.2" cy="9.3" r="5.8" />
        <circle cx="55.8" cy="9.3" r="5.8" />
        <circle cx="22" cy="22.2" r="5.8" />
        <circle cx="42" cy="22.2" r="5.8" />
      </g>
    </>
  )
}

/** Heavier, with the tines further apart: at 32 px and below the full mark fills in. */
function SmallMark({ color }: { color: string }) {
  return (
    <>
      <g fill="none" stroke={color} strokeWidth="7" strokeLinecap="round">
        <path d="M32 59V50" />
        <path d="M32 50C32 44 26 42.5 22 40.5C14 36.5 10 31 9.5 11" />
        <path d="M32 50C32 44 38 42.5 42 40.5C50 36.5 54 31 54.5 11" />
        <path d="M24.5 41.8C21.5 38 21.4 33 21.6 26" />
        <path d="M39.5 41.8C42.5 38 42.6 33 42.4 26" />
      </g>
      <g fill={color}>
        <circle cx="9.5" cy="9.5" r="6" />
        <circle cx="54.5" cy="9.5" r="6" />
        <circle cx="21.6" cy="24.5" r="5.6" />
        <circle cx="42.4" cy="24.5" r="5.6" />
      </g>
    </>
  )
}

/** The mark as thin lanes with open commits and a trunk running off the bottom, for large decorative use. */
export function AdarAntlerLines({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="0.4" strokeLinecap="round">
        <path d="M32 72V50.5" />
        <path d="M32 50.5C32 44.5 27 43 22.5 40.7C14.5 36.7 11.4 31 11 23C10.7 17 10 13.5 8.4 10" />
        <path d="M32 50.5C32 44.5 37 43 41.5 40.7C49.5 36.7 52.6 31 53 23C53.3 17 54 13.5 55.6 10" />
        <path d="M23.2 41C20 37.5 20.4 31 21.8 23" />
        <path d="M40.8 41C44 37.5 43.6 31 42.2 23" />
      </g>
      <g fill="var(--bg-0)" stroke="currentColor" strokeWidth="0.4">
        <circle cx="8.2" cy="9.3" r="1.6" />
        <circle cx="55.8" cy="9.3" r="1.6" />
        <circle cx="22" cy="22.2" r="1.6" />
        <circle cx="42" cy="22.2" r="1.6" />
      </g>
    </svg>
  )
}
