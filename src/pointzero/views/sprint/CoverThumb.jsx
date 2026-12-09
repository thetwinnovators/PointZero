// src/pointzero/views/sprint/CoverThumb.jsx — a thumbnail of the PDF's cover
// page beside the Export buttons (user, 2026-12-09: "show a thumbnail of the
// PDF cover page"). It is the cover drawn at full A4 landscape size from the
// same fields the server uses (daemon/src/pointzero/report/sprintPdf.ts
// coverPage), then scaled to a quarter, so its text keeps the app's sizes.
import { LogoMark } from '../../design/components/Logo.jsx'

const nameOf = (it) => {
  const t = String(it?.title ?? '').replace(/\s+/g, ' ').trim()
  if (t && !/^untitled\b/i.test(t)) return t
  return String(it?.conceptTitle ?? '').trim() || t || 'Innovation project'
}
const day = (v) => {
  const d = v ? new Date(v) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not recorded'
}

export default function CoverThumb({ item }) {
  const title = nameOf(item)
  const verdict = String(item?.verdict ?? '').toUpperCase()
  const score = typeof item?.compositeScore === 'number' ? item.compositeScore : typeof item?.ideaScore === 'number' ? item.ideaScore : null
  const meta = [['Status', item?.status ?? 'unknown'], ['Run', day(item?.createdAt)], ['Exported', 'When you download'], ['Mode', 'Evaluate an idea']]
  return (
    <figure data-pz-id="build.export.cover" className="flex shrink-0 flex-col gap-2">
      <div className="h-[199px] w-[281px] overflow-hidden rounded-md border border-line shadow-raised" role="img"
        aria-label={`Cover of the PDF: ${title}${verdict ? `, verdict ${verdict.toLowerCase()}` : ''}${score != null ? `, score ${score} of 100` : ''}`}>
        <div aria-hidden="true" className="relative h-[794px] w-[1123px] origin-top-left scale-25 bg-[image:var(--gradient-agent)] px-20 pt-16 text-page">
          <div className="flex items-center gap-3 border-b border-page/30 pb-5">
            <LogoMark size={36} tone="light" />
            <span className="font-heading text-h2 font-semibold">PointZero</span>
            <span className="ml-auto text-body font-semibold uppercase tracking-widest text-page/70">Innovation project</span>
          </div>
          <p className="mt-24 text-body font-semibold uppercase tracking-widest text-page/80">Innovation project report</p>
          <h3 className="mt-5 max-w-[640px] font-heading text-[56px] font-semibold leading-[1.04] tracking-tight">{title}</h3>
          {verdict && (
            <div className="absolute right-20 top-48 flex w-[240px] flex-col gap-1 border border-page/30 bg-page/5 p-6">
              <span className="text-body font-semibold uppercase tracking-widest text-page/70">Verdict</span>
              <span className="font-heading text-h1 font-semibold">{verdict}</span>
              {score != null && <>
                <span className="mt-4 text-body font-semibold uppercase tracking-widest text-page/70">Score</span>
                <span className="font-heading text-display font-semibold tabular-nums">{score}<span className="text-h3 text-page/70"> / 100</span></span>
              </>}
            </div>
          )}
          <dl className="absolute inset-x-0 bottom-0 grid grid-cols-4 bg-heading px-20 pb-10 pt-7">
            {meta.map(([k, v]) => (
              <div key={k} className="flex flex-col gap-1">
                <dt className="text-body font-semibold uppercase tracking-widest text-page/70">{k}</dt>
                <dd className="text-h3 text-page">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <figcaption className="text-caption font-normal text-ink-soft">Cover page of the PDF</figcaption>
    </figure>
  )
}
