// src/pointzero/views/proposal/Slides.jsx — the client proposal's slides
// (user, 2026-12-07). The same components draw the preview in the modal and
// the pages of the PDF, so the PDF matches what was approved. In the modal
// each piece of text can be clicked and edited in place; in the PDF it is
// plain text.

import { Fragment, useContext, useEffect, useRef, useState } from 'react'
import { EditContext } from './editContext.js'
import { money, optionPrice, schedule, validUntil, investmentLine, slideLabel, addDays, recommendedOption, totalWeeks } from '../../core/proposal.js'


const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(`${iso}T00:00:00Z`)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
const fmtShort = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
const logoOk = (src) => typeof src === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(src)

/**
 * Text you can click to edit (Enter or a click; Escape cancels, Ctrl+Enter
 * or leaving the box keeps it). `field` names what it changes, `as` the tag.
 */
export function Ed({ field, value, editValue, as: Tag = 'span', multiline = false, label, className = '' }) {
  const ctx = useContext(EditContext)
  const [draft, setDraft] = useState(null)
  const box = useRef(null)
  useEffect(() => { if (draft !== null) { box.current?.focus(); box.current?.select?.() } }, [draft !== null]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ctx || ctx.locked) return <Tag className={className}>{value}</Tag>
  if (draft !== null) {
    const done = (keep) => { if (keep && draft !== String(editValue ?? value ?? '')) ctx.onEdit(field, draft); setDraft(null) }
    return (
      <Tag className={className}>
        <textarea ref={box} data-pz-id="proposal.slide.input" aria-label={`Edit ${label ?? 'text'}`} className="ed-input" value={draft}
          rows={multiline ? Math.max(2, Math.ceil(draft.length / 60)) : Math.max(1, Math.ceil(draft.length / 40))}
          onChange={(e) => setDraft(e.target.value)} onBlur={() => done(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); done(false) }
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !multiline)) { e.preventDefault(); done(true) }
          }} />
      </Tag>
    )
  }
  return (
    <Tag className={`${className} ed`} role="button" tabIndex={0} data-pz-id="proposal.slide.text" aria-label={`Edit ${label ?? 'text'}: ${value}`}
      onClick={() => setDraft(String(editValue ?? value ?? ''))} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDraft(String(editValue ?? value ?? '')) } }}>{value}</Tag>
  )
}

/**
 * A note for the person editing, never for the client: shown in the editor
 * only, so the PDF has no placeholder (user, 2026-12-09: no dead ends).
 */
function EditorNote({ children }) {
  const ctx = useContext(EditContext)
  if (!ctx || ctx.locked) return null
  return <p className="muted">{children}</p>
}

/** The running header and footer of an inside page, as in the project report. */
function Footer({ p, n, of }) {
  return (
    <>
      <div className="runhead" aria-hidden="true">
        <span>Proposal for {p.client?.name}{p.company?.name ? ` / ${p.company.name}` : ''}</span>
        <span>Confidential</span>
      </div>
      <div className="foot">
        {logoOk(p.company?.logo) ? <img src={p.company.logo} alt="" /> : null}
        <span className="grow">Prepared by {p.company?.name}{p.date ? `, ${fmtDate(p.date)}` : ''}</span>
        <span>{p.id}</span>
        <span>Page {n}{of ? ` of ${of}` : ''}</span>
      </div>
    </>
  )
}

/** A numbered title and its lead line. `n` is the page; the cover is page 1, so the first section is 01. */
function Title({ p, id, n }) {
  const s = p.slides[id]
  return (
    <div className="sec">
      {n > 1 ? <span className="sec-n">{String(n - 1).padStart(2, '0')}</span> : null}
      <Ed as="h2" field={`slides.${id}.title`} value={s.title} label={`${slideLabel(id)} title`} />
    </div>
  )
}

function Head({ p, id, n }) {
  const s = p.slides[id]
  return (
    <>
      <Title p={p} id={id} n={n} />
      <Ed as="p" field={`slides.${id}.body`} value={s.body} multiline label={`${slideLabel(id)} text`} className="lead" />
    </>
  )
}

// The cover title's size by its length, so a long one stays on the slide (user, 2026-12-09).
const coverFit =(t) => { const n = String(t ?? '').length; return n > 110 ? 'fit-xl' : n > 75 ? 'fit-l' : n > 40 ? 'fit-m' : '' }

const BODY = {
  cover: ({ p }) => {
    const s = p.slides.cover
    const rec = recommendedOption(p)
    const price = rec ? optionPrice(p, rec) : null
    const weeks = totalWeeks(p)
    return (
      <>
        <div className="brandline">
          {logoOk(p.company?.logo) ? <img src={p.company.logo} alt={`${p.company.name} logo`} /> : null}
          {p.company?.name ? <span className="name">{p.company.name}</span> : null}
          <span className="sub">Client proposal</span>
        </div>
        <span className="kicker">Proposal for {p.client?.name}</span>
        <Ed as="h2" field="slides.cover.title" value={s.title} label="Cover title" className={coverFit(s.title)} />
        <Ed as="p" field="slides.cover.body" value={s.body} multiline label="Cover line" className="lead" />
        {price != null || weeks ? (
          <div className="figure">
            <div className="k">{rec?.name ? `${rec.name} option` : 'Investment'}</div>
            <div className="v">{price != null ? money(p, price) : `${weeks} weeks`}</div>
            {price != null && weeks ? <div className="s">{weeks} weeks, from kickoff to the final review</div> : null}
          </div>
        ) : null}
        <dl className="meta">
          <div><dt>Prepared by</dt><dd>{p.company?.name}</dd></div>
          <div><dt>Date</dt><dd>{fmtDate(p.date)}</dd></div>
          <div><dt>Proposal</dt><dd>{p.id}, version {p.version}</dd></div>
          <div><dt>Valid until</dt><dd>{fmtDate(validUntil(p))}</dd></div>
        </dl>
      </>
    )
  },
  summary: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="summary" />
      <div className="callout">{investmentLine(p)}</div>
    </>
  ),
  heard: ({ p, n }) => (
    <>
      <Title p={p} id="heard" n={n} />
      {p.quotes?.map((q) => <blockquote key={q.id}>{q.text}<cite>{q.source}</cite></blockquote>)}
      <Ed as="p" field="slides.heard.body" value={p.slides.heard.body} multiline label="What we heard text" className="lead" />
    </>
  ),
  opportunity: ({ p, n }) => <Head n={n} p={p} id="opportunity" />,
  approach: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="approach" />
      <div className="row">
        {p.phases.map((ph, i) => (
          <div className="card" key={ph.id}>
            <span className="num">{i + 1}</span>
            <b>{ph.name}</b>
            <span>{ph.purpose}</span>
            <span className="muted small">Outcome: {ph.outcome}</span>
            <span className="muted small">{ph.weeks} {ph.weeks === 1 ? 'week' : 'weeks'}</span>
          </div>
        ))}
      </div>
    </>
  ),
  solution: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="solution" />
      {p.slides.solution.points?.length ? <ul className="ticks">{p.slides.solution.points.map((t, i) => <li key={i}>{t}</li>)}</ul> : null}
    </>
  ),
  scope: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="scope" />
      <div className="row">
        {p.phases.map((ph) => (
          <div className="card" key={ph.id}>
            <b>{ph.name}</b>
            <ul className="ticks">{ph.deliverables?.map((d) => <li key={d.id} style={{ fontSize: 18 }}>{d.text}</li>)}</ul>
          </div>
        ))}
      </div>
      {p.outOfScope?.length ? <div className="box"><h3>Not included</h3>{p.outOfScope.map((o) => o.text).join(' ')}</div> : null}
    </>
  ),
  // A week-by-week plan (user, 2026-12-07: "there needs to be a timeline
  // slide"): one bar per phase on a week ruler, a diamond at each review.
  timeline: ({ p, n }) => {
    let at = 0
    const rows = schedule(p).map((ph) => { const w = Math.max(1, Math.round(Number(ph.weeks) || 1)); const r = { ...ph, s: at, w }; at += w; return r })
    const wks = Math.max(1, at)
    const every = wks > 12 ? 2 : 1
    return (
      <>
        <Head n={n} p={p} id="timeline" />
        <div className="tl" style={{ gridTemplateColumns: `150px repeat(${wks}, minmax(0, 1fr))` }}>
          <span className="tl-key"><i aria-hidden="true" />Review with you</span>
          {Array.from({ length: wks }, (_, i) => (
            <span className="tl-wk" key={i}>{i % every === 0 ? <><b>Week {i + 1}</b>{p.start ? fmtShort(addDays(p.start, i * 7)) : ''}</> : null}</span>
          ))}
          {rows.map((r) => (
            <Fragment key={r.id}>
              <span className="tl-name" style={{ gridColumn: 1 }}>{r.name}</span>
              <div className="tl-bar" style={{ gridColumn: `${r.s + 2} / span ${r.w}` }}>
                {r.w > 1 ? `${fmtShort(r.from)} to ${fmtShort(r.to)}` : fmtShort(r.to)}
                <i className="tl-ms" aria-label={`${r.name} review, ${fmtShort(r.to)}`} />
              </div>
            </Fragment>
          ))}
        </div>
        {p.clientTasks?.length ? (
          <div className="box"><h3>What we need from you</h3><ul className="ticks tasks">{p.clientTasks.slice(0, 4).map((c) => <li key={c.id}>{c.text}</li>)}</ul></div>
        ) : <EditorNote>Nothing is asked of the client yet. Add it under What we need from you, below the slide.</EditorNote>}
      </>
    )
  },
  measures: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="measures" />
      {p.measures?.length ? (
        <table>
          <thead><tr><th>Measure</th><th>Today</th><th>Target</th></tr></thead>
          <tbody>{p.measures.map((m) => <tr key={m.id}><td>{m.metric}</td><td>{m.baseline || 'Set in the first phase'}</td><td>{m.target || 'Agreed in the first phase'}</td></tr>)}</tbody>
        </table>
      ) : <EditorNote>No measures yet. Add them under Measures, below the slide.</EditorNote>}
    </>
  ),
  team: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="team" />
      <div className="row">
        {p.team.map((m) => (
          <div className="card" key={m.id}>
            <b>{m.name}</b>
            <span>{m.role}</span>
            {m.experience ? <span className="muted small">{m.experience}</span> : null}
          </div>
        ))}
      </div>
    </>
  ),
  proof: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="proof" />
      <div className="row">
        {p.proof.map((x) => (
          <div className="card" key={x.id}><b>{x.project}</b><span>{x.result}</span></div>
        ))}
      </div>
    </>
  ),
  investment: ({ p, n }) => (
    <>
      <Title p={p} id="investment" n={n} />
      <div className="options">
        {p.options.map((o) => {
          const price = optionPrice(p, o)
          return (
            <div className={`option${o.recommended ? ' rec' : ''}`} key={o.id}>
              {o.recommended ? <span className="tag">Recommended</span> : null}
              <b style={{ fontSize: 22, color: 'var(--h)' }}>{o.name}</b>
              <Ed className="price" field={`options.${o.id}.price`} value={price != null ? money(p, price) : 'Price to be set'} editValue={price ?? ''} label={`${o.name} price`} />
              <span>{o.includes}</span>
              <span className="muted small"><Ed field={`options.${o.id}.days`} value={String(o.days ?? '')} label={`${o.name} days`} /> days</span>
            </div>
          )
        })}
      </div>
      <div className="cols">
        <div className="box"><h3>Payment</h3>{p.payment?.map((x) => `${x.percent}% ${x.when.charAt(0).toLowerCase()}${x.when.slice(1)}`).join('; ')}.</div>
        <Ed as="div" field="slides.investment.body" value={p.slides.investment.body} multiline label="Investment note" className="box" />
      </div>
    </>
  ),
  risks: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="risks" />
      <div className="cols">
        <div className="box"><h3>We assume</h3><ul className="ticks">{p.assumptions?.map((a) => <li key={a.id} style={{ fontSize: 17 }}>{a.text}</li>)}</ul></div>
        <div className="box">
          <h3>What could change, and what we do</h3>
          {p.risks?.map((r) => <p key={r.id} style={{ marginBottom: 8, fontSize: 17 }}><b>{r.risk}</b> {r.response}</p>)}
          {p.dependencies?.map((d) => <p key={d.id} className="muted small">{d.text}</p>)}
        </div>
      </div>
    </>
  ),
  next: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="next" />
      <div className="row">
        {p.steps.map((st, i) => <div className="card" key={st.id}><span className="num">{i + 1}</span><span>{st.text}</span></div>)}
      </div>
      <p className="muted small">This proposal is valid until {fmtDate(validUntil(p))}. {p.terms}</p>
      <div className="sign">
        <div><b>{p.client?.name}</b>{p.client?.contact}<br />Signature and date</div>
        <div><b>{p.company?.name}</b>{p.company?.contact}<br />Signature and date</div>
      </div>
    </>
  ),
  appendix: ({ p, n }) => (
    <>
      <Head n={n} p={p} id="appendix" />
      <div className="cols">
        <div className="box"><h3>Rates</h3>{p.dayRate ? `${money(p, p.dayRate)} a day.` : 'Prices as on the Investment slide.'}</div>
        <div className="box"><h3>Detailed scope</h3>{p.phases.map((ph) => `${ph.name}: ${ph.deliverables?.map((d) => d.text).join(', ')}`).join('. ')}.</div>
      </div>
    </>
  ),
}

/** One slide. `n` is its page number in the deck as shown, `of` the page count. */
export function Slide({ p, id, n, of }) {
  const Body = BODY[id]
  if (!Body || !p.slides[id]) return null
  return (
    <section className={`slide${id === 'cover' ? ' cover' : ''}${id === 'timeline' ? ' tight' : ''}`} aria-label={slideLabel(id)}>
      <Body p={p} n={n} />
      {id !== 'cover' ? <Footer p={p} n={n} of={of} /> : null}
    </section>
  )
}
