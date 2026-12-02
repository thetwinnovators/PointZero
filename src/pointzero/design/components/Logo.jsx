// src/pointzero/design/components/Logo.jsx — the PointZero mark (".0") and
// the lockup with its wordmark.
//
// The point (a teal square on the baseline) and the zero (a squared counter
// with the PRD's 4 px maximum corner, its lower-left corner cut toward the
// point). The wordmark is Oxanium 400 (Google Fonts, SIL Open Font License
// 1.1), outlined into paths so the app loads no font and calls no one.
// Colours come from the tokens. Source artwork: docs/pointzero/brand/.

const ZERO = 'M24 8H56A4 4 0 0 1 60 12V52A4 4 0 0 1 56 56H26L20 50V12A4 4 0 0 1 24 8ZM30 16A2 2 0 0 0 28 18V46A2 2 0 0 0 30 48H50A2 2 0 0 0 52 46V18A2 2 0 0 0 50 16Z'

const WORDMARK = [
  'M77.65 46L77.65 18L90.92 18Q97.13 18 97.13 24.21L97.13 29.48Q97.13 35.69 90.92 35.69L81.06 35.69L81.06 46L77.65 46ZM81.06 32.61L90.96 32.61Q93.72 32.61 93.72 29.85L93.72 23.84Q93.72 21.08 90.96 21.08L81.06 21.08L81.06 32.61Z',
  'M103.09 39.91L103.09 30.99Q103.09 24.9 109.17 24.9L114.86 24.9Q120.94 24.9 120.94 30.99L120.94 39.91Q120.94 46 114.86 46L109.17 46Q103.09 46 103.09 39.91ZM106.33 40.32Q106.33 43.16 109.17 43.16L114.86 43.16Q117.7 43.16 117.7 40.32L117.7 30.58Q117.7 27.74 114.86 27.74L109.17 27.74Q106.33 27.74 106.33 30.58L106.33 40.32Z',
  'M127.55 20.96L127.55 17.15L131.12 17.15L131.12 20.96L127.55 20.96ZM127.71 46L127.71 24.9L130.96 24.9L130.96 46L127.71 46Z',
  'M138.05 46L138.05 24.9L149.41 24.9Q155.5 24.9 155.5 30.99L155.5 46L152.25 46L152.25 30.58Q152.25 27.74 149.41 27.74L141.3 27.74L141.3 46L138.05 46Z',
  'M162.27 39.91L162.27 18L165.51 18L165.51 24.9L173.22 24.9L173.22 27.74L165.51 27.74L165.51 40.32Q165.51 43.16 168.35 43.16L173.63 43.16L173.63 44.78L172.01 46L168.35 46Q162.27 46 162.27 39.91Z',
  'M177.72 46L177.72 43.28L193.38 21.08L178.12 21.08L178.12 18L197.6 18L197.6 20.72L181.94 42.92L198.01 42.92L198.01 46L177.72 46Z',
  'M203.56 39.91L203.56 30.99Q203.56 24.9 209.65 24.9L214.92 24.9Q221.01 24.9 221.01 30.99L221.01 36.71L206.81 36.71L206.81 40.32Q206.81 43.16 209.65 43.16L220.2 43.16L220.2 44.78L218.57 46L209.65 46Q203.56 46 203.56 39.91ZM206.81 34.07L217.76 34.07L217.76 30.58Q217.76 27.74 214.92 27.74L209.65 27.74Q206.81 27.74 206.81 30.58L206.81 34.07Z',
  'M227.61 46L227.61 27.33Q229.03 24.9 232.89 24.9L236.95 24.9L238.57 26.12L238.57 27.74L233.34 27.74Q231.63 27.74 230.86 28.67L230.86 46L227.61 46Z',
  'M243.15 39.91L243.15 30.99Q243.15 24.9 249.23 24.9L254.92 24.9Q261 24.9 261 30.99L261 39.91Q261 46 254.92 46L249.23 46Q243.15 46 243.15 39.91ZM246.39 40.32Q246.39 43.16 249.23 43.16L254.92 43.16Q257.76 43.16 257.76 40.32L257.76 30.58Q257.76 27.74 254.92 27.74L249.23 27.74Q246.39 27.74 246.39 30.58L246.39 40.32Z',
]
const LOCKUP_WIDTH = 268

/** `tone="light"` is for the dark navigation bar: a white zero and wordmark, the dot in the brighter teal. */
function Mark({ tone = 'dark' }) {
  return (
    <>
      <rect x="4" y="46" width="10" height="10" rx="1" className={tone === 'light' ? 'fill-focus' : 'fill-primary'} />
      <path d={ZERO} fillRule="evenodd" className={tone === 'light' ? 'fill-page' : 'fill-ink'} />
    </>
  )
}

export function LogoMark({ size = 24, className = '', tone = 'dark' }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" className={className}>
      <Mark tone={tone} />
    </svg>
  )
}

/** The mark and the wordmark. Decorative: give the link or heading around it its name. */
export function LogoLockup({ height = 24, className = '', tone = 'dark' }) {
  return (
    <svg viewBox={`0 0 ${LOCKUP_WIDTH} 64`} height={height} width={Math.round((height * LOCKUP_WIDTH) / 64)} aria-hidden="true" focusable="false" className={className}>
      <Mark tone={tone} />
      <g className={tone === 'light' ? 'fill-page' : 'fill-ink'}>
        {WORDMARK.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  )
}
