// src/pointzero/views/client/ClientResearch.jsx — "Research the client" in
// Define (user, 2026-12-04). Only for a named client with Anonymize off. The
// searches you can edit; the facts the model suggests each cite the pages
// they came from, and nothing is filled in until you select Use.

import { useEffect, useRef, useState } from 'react'
import { Globe, Search, Square, Check, X, Plus, Trash2, PenLine } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { Section } from '../sprint/parts.jsx'
import { showToast } from '../../ui/toastStore.js'
import { safeExternalUrl } from '../../ui/safeUrl.js'
import {
  canResearchClient, clientQueries, MAX_QUERIES, applySuggestion, dismissSuggestion, fromClient, fieldLabel,
} from '../../core/clientResearch.js'
import { researchClient } from './researchClient.js'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'
import { focusIntake } from './focusIntake.js'

/** Put the cursor on the Anonymize setting in About the client. */
function focusAnonymize() {
  const el = document.querySelector('input[data-pz-id="frame.anonymize"]')
  el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  el?.focus({ preventScroll: true })
}

function PageLink({ r, pzId }) {
  const href = safeExternalUrl(r.url)
  if (!href) return <span className="text-body text-ink">{r.title || r.domain}</span>
  return <TextLink pzId={pzId} href={href} data-pz-entity-id={href}>{r.title || r.domain}</TextLink>
}

export default function ClientResearch({ s }) {
  const { item } = s
  const gate = canResearchClient(item)
  const cr = item.clientResearch ?? null
  const proposed = clientQueries(item)
  const [edited, setEdited] = useState(null)
  const queries = edited ?? proposed
  const [running, setRunning] = useState(false)
  const [step, setStep] = useState('')
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])

  const setQuery = (i, v) => setEdited(queries.map((q, k) => (k === i ? v : q)))
  const run = async () => {
    const list = queries.map((q) => q.trim()).filter(Boolean)
    if (!list.length) return
    const ctrl = new AbortController()
    abort.current = ctrl
    setRunning(true)
    try {
      const { result: r, entry } = await agentRun(s, 'Client research by .0', () => researchClient(s, list, { signal: ctrl.signal, onStep: setStep }), { keys: ['clientResearch'] })
      if (r.stopped) showToast({ severity: 'info', title: 'Research stopped', body: 'Nothing was saved.', durationMs: 4000 })
      else if (r.suggestions) showToast({ severity: 'success', title: `${r.suggestions} ${r.suggestions === 1 ? 'fact' : 'facts'} found`, body: 'Check each one against its page, then Use or Dismiss it.', durationMs: 8000, actions: undoFor(s, entry) })
      else showToast({ severity: r.results ? 'info' : 'error', title: r.results ? 'No facts suggested' : 'Nothing found', body: r.problem, durationMs: 9000 })
    } finally {
      setRunning(false)
      setStep('')
      abort.current = null
    }
  }

  const open = (cr?.suggestions ?? []).filter((x) => x.status === 'new')
  const done = (cr?.suggestions ?? []).filter((x) => x.status !== 'new')
  const byId = new Map((cr?.results ?? []).map((r) => [r.id, r]))

  return (
    <Section id="frame-research" title="Research the client" icon={Globe}
      description={gate.ok
        ? 'PointZero searches the web for the client, and the model suggests facts from what it finds, each with the pages it came from. Nothing is filled in until you select Use.'
        : gate.reason}>
      {/* Why it is off, with the field that turns it on (user, 2026-12-08: no dead ends). */}
      {!gate.ok && (
        <div>
          {item.anonymize?.enabled
            ? <Button pzId="frame.research.fix" data-pz-entity-id="anonymize" variant="tertiary" size="sm" icon={PenLine} onClick={focusAnonymize}>Go to the Anonymize setting</Button>
            : <Button pzId="frame.research.fix" data-pz-entity-id="clientName" variant="tertiary" size="sm" icon={PenLine} onClick={() => focusIntake('clientName')}>Add the client&apos;s name</Button>}
        </div>
      )}
      {gate.ok && (
        <div className="flex flex-col gap-4">
          <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink-soft">
            Searching sends these searches, with the client&apos;s name, to the search engines your search service uses. The results are read by your model.
          </p>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-body font-semibold text-heading">Searches</legend>
            {/* The add tile first in its list (user, 2026-12-10). */}
            {queries.length < MAX_QUERIES && (
              <Button pzId="frame.research.add-query" variant="add" icon={Plus} className="h-10 self-start px-4"
                disabled={running} onClick={() => setEdited([...queries, ''])}>Add a search</Button>
            )}
            {queries.map((q, i) => (
              <div key={i} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <TextField pzId="frame.research.query" data-pz-entity-id={String(i)} label={`Search ${i + 1}`} value={q} maxLength={200} onChange={(e) => setQuery(i, e.target.value)} />
                </div>
                <Button pzId="frame.research.remove-query" data-pz-entity-id={String(i)} variant="tertiary" size="icon" icon={Trash2} aria-label={`Remove search ${i + 1}`}
                  disabled={queries.length < 2 || running} onClick={() => setEdited(queries.filter((_, k) => k !== i))} />
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              {edited &&<Button pzId="frame.research.reset" variant="tertiary" size="sm" disabled={running} onClick={() => setEdited(null)}>Use the proposed searches</Button>}
            </div>
          </fieldset>
          <Button pzId="frame.research.run" variant="secondary" icon={Search} className="self-start" onClick={run}
            disabled={running || !queries.some((q) => q.trim())}>{cr ? 'Search again' : 'Search the web'}</Button>
          {running && (
            <Generating label={step || 'Researching the client…'}
              action={<Button pzId="frame.research.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>} />
          )}
        </div>
      )}

      {cr && (
        <div className="flex flex-col gap-4 border-t border-line pt-4">
          <p className="text-caption font-normal text-ink-soft">
            Last searched {String(cr.ranAt).slice(0, 10)}: {cr.results.length} {cr.results.length === 1 ? 'page' : 'pages'} read.
            {cr.queries.some((q) => q.error) ? ` ${cr.queries.filter((q) => q.error).length} of ${cr.queries.length} searches failed.` : ''}
          </p>
          {cr.problem && <p className="text-body text-ink">{cr.problem}</p>}
          {open.length > 0 && (
            <ul className="flex flex-col gap-3" data-pz-id="frame.research.suggestions">
              {open.map((x) => {
                const keep = fromClient(item, x.field)
                return (
                  <li key={x.id} className="flex flex-col gap-2 rounded-md border border-line p-4 bg-page" data-pz-entity="client-fact" data-pz-entity-id={x.id}>
                    <span className="text-caption font-semibold text-primary">{fieldLabel(x.field)}</span>
                    <p className="text-body text-ink">{x.value}</p>
                    <div className="flex flex-col gap-1">
                      <span className="text-caption font-normal text-ink-soft">From:</span>
                      {x.sources.map((id) => byId.get(id)).filter(Boolean).map((r) => <PageLink key={r.id} r={r} pzId="frame.research.source" />)}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button pzId="frame.research.use" data-pz-entity-id={x.id} variant="secondary" size="sm" icon={Check} disabled={keep}
                        onClick={() => s.save(applySuggestion(s.latest.current, x.id))}>Use</Button>
                      <Button pzId="frame.research.dismiss" data-pz-entity-id={x.id} variant="tertiary" size="sm" icon={X}
                        onClick={() => s.save(dismissSuggestion(s.latest.current, x.id))}>Dismiss</Button>
                      {keep && <span className="text-caption font-normal text-ink-soft">The client told you this field, so it is not replaced.</span>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {done.length > 0 && (
            <p className="text-caption font-normal text-ink-soft">
              {done.filter((x) => x.status === 'used').length} used (marked Public source in the intake), {done.filter((x) => x.status === 'dismissed').length} dismissed.
            </p>
          )}
          {cr.results.length > 0 && (
            <details className="rounded-md border border-line bg-page">
              <summary data-pz-id="frame.research.pages" className="cursor-pointer px-3 py-2 text-body font-semibold text-primary">Every page the search found ({cr.results.length})</summary>
              <ul className="flex flex-col px-3 pb-2">
                {cr.results.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 border-b border-line py-2 last:border-0">
                    <PageLink r={r} pzId="frame.research.page" />
                    <span className="break-all text-caption font-normal text-ink-soft">{r.url}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Section>
  )
}
