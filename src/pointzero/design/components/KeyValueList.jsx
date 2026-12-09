// src/pointzero/design/components/KeyValueList.jsx — Data list and Key-value
// list (component library, 2026-12-09).
//
// KeyValueList: pairs of a label and a value, as a real <dl>, so screen
// readers announce "term" and "definition". 'columns' puts the label on the
// left and the value on the right, with a hairline between rows, and folds
// to 'stacked' (label above value) on a narrow screen.
//
// DataList: a list of records, each a title with a few key-value facts and an
// optional action at the end of its row. For many records compared on the
// same columns, use Table instead.

/**
 * @param {object} p
 * @param {{ key?: string, label: string, value: any }[]} p.items
 * @param {'columns'|'stacked'} [p.layout]
 * @param {string} [p.empty]  what to show for a missing value
 */
export function KeyValueList({ items, layout = 'columns', empty = 'Not known yet', className = '' }) {
  const cols = layout === 'columns'
  return (
    <dl className={`flex flex-col ${cols ? 'border-t border-line' : 'gap-4'} ${className}`}>
      {items.map((it) => {
        const missing = it.value == null || it.value === ''
        return (
          <div key={it.key ?? it.label} className={cols ? 'grid gap-1 border-b border-line py-3 md:grid-cols-[minmax(8rem,14rem)_1fr] md:gap-6' : 'flex flex-col gap-0.5'}>
            <dt className={cols ? 'text-label text-heading' : 'text-overline text-ink-soft'}>{it.label}</dt>
            <dd className={`text-body ${missing ? 'text-ink-soft' : 'text-ink'}`}>{missing ? empty : it.value}</dd>
          </div>
        )
      })}
    </dl>
  )
}

/**
 * @param {object} p
 * @param {string} p.label  names the list for screen readers
 * @param {{ id: string, title: any, facts?: { label: string, value: any }[], aside?: any, action?: any }[]} p.items
 */
export function DataList({ label, items, className = '' }) {
  return (
    <ul aria-label={label} className={`flex flex-col border-t border-line ${className}`}>
      {items.map((it) => (
        <li key={it.id} className="flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-line py-4">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5">
            <p className="flex flex-wrap items-center gap-2 text-body font-semibold text-heading">{it.title}{it.aside}</p>
            {it.facts?.length > 0 && (
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-caption font-normal">
                {it.facts.map((f) => (
                  <div key={f.label} className="flex gap-1.5">
                    <dt className="text-ink-soft">{f.label}</dt>
                    <dd className="tabular-nums text-ink">{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          {it.action && <div className="flex shrink-0 items-center gap-2">{it.action}</div>}
        </li>
      ))}
    </ul>
  )
}
