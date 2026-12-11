// src/pointzero/design/components/Frame.jsx — the technical surface for the
// home page and the reference pages (Help, Review): the user's Sketch
// and Supernova references, 2026-12-01, kept in light mode and in the palette.
//
// TechFrame: a hairline frame with "+" marks on its corners, over a faint
// graph-paper grid, on the app's neutral background. DataChip: a real value
// (a model name, an id, a count) in the monospace face. Decoration only: no
// clicks, nothing read aloud.

import { ClassicContext } from './classic.js'

const CORNER = {
  'top-left': '-left-1.5 -top-1.5',
  'top-right': '-right-1.5 -top-1.5',
  'bottom-left': '-bottom-1.5 -left-1.5',
  'bottom-right': '-bottom-1.5 -right-1.5',
}

function CornerMark({ corner }) {
  return (
    <span aria-hidden="true" className={`pointer-events-none absolute hidden h-3 w-3 md:block ${CORNER[corner]}`}>
      <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-ink-muted" />
      <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-ink-muted" />
    </span>
  )
}

/** backdrop: what fills the window behind the page (the landing page's waves, full width and height, user 2026-12-02); the faint grid otherwise. */
/** wide: the page spans the window with no frame or corner marks (Review, user 2026-12-04: full width). */
/** grid: a wide page that still shows the honeycomb at its top (project pages, Projects, Settings; user 2026-12-11). */
export function TechFrame({ children, className = '', backdrop = null, wide = false, grid = false, classic = false }) {
  // overflow-clip, not hidden: it still clips the waves, and sticky bars
  // inside keep working (user, 2026-12-03). `classic` keeps the landing look
  // on home and sign-in (see classic.js).
  return (
    <ClassicContext.Provider value={classic}>
    <div className={`relative isolate overflow-clip${classic ? ' pz-classic' : ''}`}>
      {/* Full-width pages (projects, Ideas, Settings) sit on the plain canvas, no
          graph-paper grid (user, 2026-12-05: "it shouldn't feel like a wireframe");
          project pages, Projects and Settings take the honeycomb back with `grid` (user, 2026-12-11).
          The pattern is fixed: the page scrolls over it (user, 2026-12-11). */}
      {(backdrop || !wide || grid) && (
        <div aria-hidden="true" className={backdrop ? 'fixed inset-0 -z-10 pz-fade-bottom' : 'fixed inset-x-0 top-0 -z-10 h-[640px]'}>
          {backdrop ?? <div className="pz-grid absolute inset-0" />}
        </div>
      )}
      {wide ? <div className={`relative w-full ${className}`}>{children}</div> : (
        <div className={`relative mx-auto max-w-[1280px] md:my-4 md:border md:border-page ${className}`}>
          <CornerMark corner="top-left" />
          <CornerMark corner="top-right" />
          <CornerMark corner="bottom-left" />
          <CornerMark corner="bottom-right" />
          {children}
        </div>
      )}
    </div>
    </ClassicContext.Provider>
  )
}

/** A data value (Hanken Grotesk, like all data), with an optional plain label before it. */
export function DataChip({ label, children, title }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-pill border border-line bg-page px-2 text-caption font-normal text-ink-soft" title={title}>
      {label && <span>{label}</span>}
      <span className="font-data">{children}</span>
    </span>
  )
}
