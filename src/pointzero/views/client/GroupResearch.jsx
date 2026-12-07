// src/pointzero/views/client/GroupResearch.jsx — the actions beside each group
// title in the Still to check list (user, 2026-12-06: "Show me", "Research the
// web" and "Generate a research prompt").
//
// Show me opens the phase. Research the web lists the exact queries first and
// sends nothing until you press Search; the queries never carry the client's
// name, and they go to the web search set up in Settings. The research prompt
// is built on this computer and only copied to your clipboard.
import { useState } from 'react'
import { ArrowRight, Copy, Globe, Search, X } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { researchSearch } from '../../core/api.js'
import { researchPrompt, webQueries } from '../../core/researchPrompt.js'
import { showToast } from '../../ui/toastStore.js'

function GroupHeading({ id, title, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h3 id={id} className="text-h3 text-title">{title}</h3>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

export default function GroupResearch({ item, title, items, onShow, headingId }) {
  const [panel, setPanel] = useState(null) // 'web' | 'prompt' | null
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState(null) // [{ query, results, error }]
  const queries = webQueries(item, items.map((x) => x.text))
  const prompt = panel === 'prompt' ? researchPrompt(item, { title, items }) : ''
  const toggle = (p) => { setPanel((cur) => (cur === p ? null : p)); setFound(null) }

  const search = async () => {
    setBusy(true)
    const out = []
    for (const q of queries) {
      try { out.push({ query: q, results: (await researchSearch(q, { timeRange: 'any' }))?.results?.slice(0, 4) ?? [], error: null }) }
      catch (e) { out.push({ query: q, results: [], error: String(e?.message ?? e) }) }
    }
    setFound(out)
    setBusy(false)
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); showToast({ severity: 'success', title: 'Research prompt copied', durationMs: 3000 }) }
    catch { showToast({ severity: 'error', title: 'Not copied', body: 'Select the text and copy it yourself.', durationMs: 4000 }) }
  }
  const failed = found && found.every((f) => f.error)

  return (
    <div className="flex flex-col gap-3">
      <GroupHeading id={headingId} title={title}>
        <Button pzId="client.assumptions.show" variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onShow}>Show me</Button>
        <Button pzId="client.assumptions.web" variant="secondary" size="sm" icon={Globe} aria-expanded={panel === 'web'} onClick={() => toggle('web')} disabled={!queries.length}
          title={queries.length ? 'Search the web for data that would confirm or rule these out' : 'Nothing here to search for'}>Research the web</Button>
        <Button pzId="client.assumptions.prompt" variant="secondary" size="sm" icon={PointIcon} aria-expanded={panel === 'prompt'} onClick={() => toggle('prompt')}>Generate a research prompt</Button>
      </GroupHeading>

      {panel === 'web' && (
        <div className="flex flex-col gap-3 rounded-xs bg-page p-4 shadow-card">
          <p className="text-body text-ink">
            These searches go to the web search set up in Settings. They never include the client&rsquo;s name. Nothing is sent until you press Search.
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink">
            {queries.map((q) => <li key={q}>{q}</li>)}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button pzId="client.assumptions.web.search" variant="primary" size="sm" icon={Search} onClick={search} disabled={busy}>{busy ? 'Searching…' : 'Search'}</Button>
            <Button pzId="client.assumptions.web.cancel" variant="tertiary" size="sm" icon={X} onClick={() => toggle('web')}>Cancel</Button>
          </div>
          {failed && (
            <p role="alert" className="text-body text-ink">
              The search did not work: {found[0].error}. Set up web research in Settings, then try again.
            </p>
          )}
          {found && !failed && (
            <div className="flex flex-col gap-4" aria-live="polite">
              {found.map((f) => (
                <div key={f.query} className="flex flex-col gap-2">
                  <h4 className="text-body font-semibold text-heading">{f.query}</h4>
                  {f.error ? <p className="text-caption font-normal text-ink-soft">This search did not work: {f.error}</p>
                    : !f.results.length ? <p className="text-caption font-normal text-ink-soft">Nothing found.</p>
                    : (
                      <ul className="flex flex-col gap-2">
                        {f.results.map((r) => (
                          <li key={r.url} className="flex flex-col gap-0.5">
                            <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-body font-semibold text-primary underline-offset-2 hover:underline">{r.title || r.url}</a>
                            <span className="text-caption font-normal text-ink-soft">{r.domain}{r.publishedDate ? `, ${String(r.publishedDate).slice(0, 10)}` : ''}</span>
                            {r.snippet && <p className="text-caption font-normal text-ink">{r.snippet}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                </div>
              ))}
              <p className="text-caption font-normal text-ink-soft">Results are leads, not proof. Open the source before you mark anything Sourced.</p>
            </div>
          )}
        </div>
      )}

      {panel === 'prompt' && (
        <div className="flex flex-col gap-3 rounded-xs bg-page p-4 shadow-card">
          <p className="text-body text-ink">Paste this into any research assistant. It asks for the data that would confirm or rule out each item, where to find it, and a source for every figure.</p>
          <textarea readOnly value={prompt} aria-label="Research prompt" rows={12}
            className="w-full resize-y rounded-xs border border-line-field bg-canvas p-3 font-data text-caption text-ink" />
          <div className="flex flex-wrap gap-2">
            <Button pzId="client.assumptions.prompt.copy" variant="primary" size="sm" icon={Copy} onClick={copy}>Copy prompt</Button>
          </div>
        </div>
      )}
    </div>
  )
}
