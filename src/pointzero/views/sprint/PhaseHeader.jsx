// src/pointzero/views/sprint/PhaseHeader.jsx — the top of every project phase
// page (user, 2026-12-08): the title and a short description on the left, up
// to 120 characters wide, and everything the page offers on the right: the download for
// the open section first, then the page's own buttons. One band, then the
// section tabs, then the content: no row of its own for the download or the
// buttons, so the content starts higher ("so much wasted space before the
// actual content").

// level 3: a sub-tab's own header inside a tab (user, 2026-12-08), under the tab's h2.
export default function PhaseHeader({ title, description, download = null, actions = null, note = null, level = 2 }) {
  const H = level === 3 ? 'h3' : 'h2'
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-3">
        {/* Wider than a reading column (user, 2026-12-08: "make this wider for all of the pages"). */}
        <div className="flex min-w-0 max-w-[120ch] flex-1 basis-[40rem] flex-col gap-1.5">
          <H className={level === 3 ? 'text-h3 text-heading' : 'text-h2 text-heading'}>{title}</H>
          {description && <p className="text-body text-ink">{description}</p>}
        </div>
        {(download || actions) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 lg:justify-end">
            {/* The same place on every page (user, 2026-12-08: "not consistently placed"). */}
            {download}
            {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          </div>
        )}
      </div>
      {note && <div className="text-caption font-normal text-ink-soft">{note}</div>}
    </header>
  )
}
