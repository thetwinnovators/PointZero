// src/pointzero/views/SprintPrint.jsx
// Print-only render targets for the daemon PDF exporter (§6.3).
//
// The daemon spawns a headless Playwright browser, navigates to
// /sprints/:id/print/:type, and waits for `window.__VF_REPORT_READY === true`
// before printing to PDF. This view loads the item from storage, renders a
// clean white print layout, and flips that flag once the data is in.
//
// This is intentionally minimal for the MVP — it shows the concept title and a
// "Print view not yet available" notice. The full charted print layout lands
// when the daemon /vf/export-pdf endpoint is wired up.
import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { loadItems } from '../core/storage.js'

const TYPE_LABELS = {
  'sprint':    'Innovation Project Report',
  'user-test': 'Virtual User Test Report',
  'prd':       'Product Requirements Document',
}

const PRINT_CSS = `
  @media print {
    @page { margin: 18mm; }
    nav, .left-rail, header.app-topbar { display: none !important; }
  }
  html, body, #root { background: #ffffff !important; }
  .vf-print-root {
    background: #FFFFFF;
    color: #231F20;
    min-height: 100vh;
    padding: 48px 56px;
    font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif;
    font-weight: 400;
    max-width: 860px;
    margin: 0 auto;
  }
  .vf-print-root h1 { font-size: 28px; font-weight: 600; color: #231F20; margin: 0 0 4px; padding-bottom: 12px; border-bottom: 2px solid #006E74; }
  .vf-print-root .vf-print-kicker { font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #006E74; margin-bottom: 18px; }
  .vf-print-root .vf-print-problem { font-size: 14px; color: #231F20; line-height: 1.6; margin: 16px 0 28px; white-space: pre-wrap; }
  .vf-print-root .vf-print-notice { font-size: 13px; color: #231F20; border: 1px solid #EBEBEB; border-radius: 4px; padding: 18px 20px; background: #F3F2F4; }
`

export default function SprintPrint({ type = 'sprint' }) {
  const { id } = useParams()
  const [item, setItem] = useState(null)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadItems()
      .then((items) => {
        if (cancelled) return
        const found = items.find((x) => x.id === id)
        if (!found) { setNotFound(true) }
        else { setItem(found) }
      })
      .catch(() => { if (!cancelled) setNotFound(true) })
    return () => { cancelled = true }
  }, [id])

  // S1: Only signal Playwright when the item is genuinely not found (print an
  // error page). While the print layout is a placeholder ("not yet available"),
  // withhold the flag so the PDF export endpoint never captures an empty page.
  // Move the `item && PRINT_LAYOUT_COMPLETE` branch here once the real layout ships.
  useEffect(() => {
    if (notFound) {
      window.__VF_REPORT_READY = true
      return () => { delete window.__VF_REPORT_READY }
    }
  }, [notFound])

  const label = TYPE_LABELS[type] || TYPE_LABELS.sprint

  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="vf-print-root">
        {notFound ? (
          <>
            <div className="vf-print-kicker">{label}</div>
            <h1>Project not found</h1>
            <div className="vf-print-notice">
              No project with id <code>{id}</code> was found in storage.
            </div>
          </>
        ) : !item ? (
          <div className="vf-print-notice">Loading…</div>
        ) : (
          <>
            <div className="vf-print-kicker">{label}</div>
            <h1>{item.conceptTitle || item.title}</h1>
            {item.problemStatement && (
              <div className="vf-print-problem">{item.problemStatement}</div>
            )}
            <div className="vf-print-notice">
              Print view not yet available. The full charted print layout for the{' '}
              {label.toLowerCase()} is coming soon — for now use the in-app report tabs.
            </div>
          </>
        )}
      </div>
    </>
  )
}
