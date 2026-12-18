// src/pointzero/design/components/TrayPanel.jsx — the container the pages share
// (user, 2026-12-06: "reuse this container component", from the Solutions
// panel): a white panel, its title with pills and actions on the header, then
// a grey tray holding the white cards.

/**
 * @param {object} p
 * @param {import('react').ReactNode} p.title     the panel's title
 * @param {import('react').ReactNode} [p.actions] pills and buttons, right of the title
 * @param {'h2'|'h3'|'h4'} [p.as]                     the title's heading level
 * @param {string} [p.trayClassName]              the tray's layout (a column by default)
 * @param {import('react').Ref<HTMLDivElement>} [p.trayRef]
 */
export default function TrayPanel({ title, icon: Icon, count, actions, as: Heading = 'h2', id, className = '', trayClassName = 'flex flex-col gap-3', trayRef, children, ...rest }) {
  const headingId = id ? `${id}-h` : undefined
  return (
    <section id={id} aria-labelledby={headingId} className={`flex flex-col gap-4 rounded-xs bg-page p-5 shadow-card ${className}`} {...rest}>
      {(title || actions) && (
        <header className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
          {/* Larger, with the panel's icon (user, 2026-12-09: "make these headers larger. Add iconography"). */}
          <Heading id={headingId} className="flex items-baseline gap-2.5 text-h3 font-semibold text-title">
            {Icon && <Icon size={20} strokeWidth={1.5} className="self-center text-primary" aria-hidden="true" />}
            {title}
            {count > 0 && <span className="font-data font-normal text-ink">{count}</span>}
          </Heading>
          {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div ref={trayRef} className={`rounded-xs bg-tray p-3 ${trayClassName}`}>{children}</div>
    </section>
  )
}

/** One white card on a TrayPanel's tray. */
export function TrayCard({ children, className = '', ...rest }) {
  // A very light outline; on hover, the same lift as the solution cards (user, 2026-12-06).
  return <div className={`flex flex-col gap-5 rounded-xs border border-line bg-page px-5 py-5 pg-md:px-8 pg-md:py-7 transition-[border-color,box-shadow] duration-200 ease-out-soft hover:border-primary-soft hover:shadow-raised in-[aside]:px-4 in-[aside]:py-5 ${className}`} {...rest}>{children}</div>
}
