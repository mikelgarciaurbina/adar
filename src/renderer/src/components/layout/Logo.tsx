/** The same artwork as build/icon.svg, resources/tray and site/public/assets: change them together. */
export function AdarLogo({ size = 48, className, bare = false }: { size?: number; className?: string; bare?: boolean }) {
  const Mark = size <= 32 ? SmallMark : FullMark
  return (
    <svg className={className} width={size} height={size} viewBox={bare ? '2.6 3.6 58.8 58.8' : '0 0 64 64'} aria-hidden="true" focusable="false">
      {bare ? (
        <Mark color="var(--logo-mark)" />
      ) : (
        <>
          <rect width="64" height="64" rx="14.4" fill="var(--logo-tile)" />
          <g transform="translate(9.92 9.06) scale(0.69)">
            <Mark color="var(--logo-tile-mark)" />
          </g>
        </>
      )}
    </svg>
  )
}

function FullMark({ color }: { color: string }) {
  return (
    <g fill="none" stroke={color} strokeWidth="7.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 8C9 20 12 26 18 31L32 44L46 31C52 26 55 20 55 8" />
      <path d="M17 44.6L32 58.5L47 44.6" />
      <path d="M18 31C18 24 20 19 22.5 14" />
      <path d="M46 31C46 24 44 19 41.5 14" />
    </g>
  )
}

/** Heavier, with a wider gap: at 32 px and below the full mark fills in. */
function SmallMark({ color }: { color: string }) {
  return (
    <g fill="none" stroke={color} strokeWidth="8.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 8C8.5 19 12 23 18 27L32 39L46 27C52 23 55.5 19 55.5 8" />
      <path d="M17 44L32 58L47 44" />
      <path d="M21 26L23.5 13" />
      <path d="M43 26L40.5 13" />
    </g>
  )
}

/** The name in Outfit, drawn: the app does not bundle that typeface. */
export function AdarWord({ height, className }: { height: number; className?: string }) {
  return (
    <svg className={className} height={height} viewBox="0 0 299.3 101.4" fill="currentColor" role="img" aria-label="adar">
      <path d="M32.1 101.4Q23 101.4 15.6 96.8Q8.3 92.3 4.1 84.4Q0 76.5 0 66.7Q0 56.7 4.1 48.8Q8.3 40.9 15.6 36.4Q23 31.8 32.1 31.8Q39.3 31.8 45 34.7Q50.6 37.6 54 42.8Q57.4 48 57.7 54.5V78.6Q57.4 85.2 54 90.3Q50.6 95.4 45 98.4Q39.3 101.4 32.1 101.4ZM35.4 84.6Q43 84.6 47.7 79.6Q52.4 74.6 52.4 66.5Q52.4 61.3 50.3 57.2Q48.1 53.1 44.3 50.8Q40.5 48.5 35.4 48.5Q30.4 48.5 26.6 50.8Q22.8 53.1 20.7 57.2Q18.5 61.3 18.5 66.5Q18.5 71.9 20.7 76Q22.8 80.1 26.6 82.4Q30.4 84.6 35.4 84.6ZM51.5 100V82L54.4 65.7L51.5 49.7V33.2H69.4V100ZM113.7 101.4Q104.4 101.4 97.1 96.8Q89.8 92.3 85.5 84.4Q81.3 76.5 81.3 66.7Q81.3 56.7 85.5 48.8Q89.8 40.9 97 36.4Q104.3 31.8 113.7 31.8Q120.9 31.8 126.6 34.7Q132.4 37.6 135.9 42.8Q139.4 48 139.7 54.5V78.3Q139.4 84.8 136 90Q132.5 95.3 126.7 98.3Q120.9 101.4 113.7 101.4ZM116.7 84.6Q121.9 84.6 125.7 82.4Q129.5 80.1 131.6 76Q133.7 71.9 133.7 66.5Q133.7 61.3 131.6 57.2Q129.5 53.1 125.7 50.8Q121.9 48.5 116.9 48.5Q111.8 48.5 108 50.9Q104.1 53.3 102 57.3Q99.9 61.3 99.9 66.5Q99.9 71.9 102 76Q104.1 80.1 108 82.4Q111.9 84.6 116.7 84.6ZM150.8 100H132.8V82L135.7 65.7L132.6 49.7V0H150.8ZM194.7 101.4Q185.6 101.4 178.3 96.8Q171 92.3 166.8 84.4Q162.7 76.5 162.7 66.7Q162.7 56.7 166.8 48.8Q171 40.9 178.3 36.4Q185.6 31.8 194.7 31.8Q201.9 31.8 207.6 34.7Q213.3 37.6 216.7 42.8Q220.1 48 220.3 54.5V78.6Q220.1 85.2 216.7 90.3Q213.3 95.4 207.6 98.4Q201.9 101.4 194.7 101.4ZM198.1 84.6Q205.7 84.6 210.4 79.6Q215.1 74.6 215.1 66.5Q215.1 61.3 212.9 57.2Q210.8 53.1 207 50.8Q203.2 48.5 198.1 48.5Q193.1 48.5 189.3 50.8Q185.5 53.1 183.3 57.2Q181.2 61.3 181.2 66.5Q181.2 71.9 183.3 76Q185.5 80.1 189.3 82.4Q193.1 84.6 198.1 84.6ZM214.1 100V82L217 65.7L214.1 49.7V33.2H232.1V100ZM248.1 100V33.2H266.3V100ZM266.3 63.1 259.2 58.4Q260.4 46.1 266.4 38.9Q272.3 31.8 283.5 31.8Q288.4 31.8 292.3 33.4Q296.1 35 299.3 38.6L288 51.6Q286.4 49.9 284.3 49.1Q282.2 48.3 279.4 48.3Q273.6 48.3 269.9 51.9Q266.3 55.6 266.3 63.1Z" />
    </svg>
  )
}
