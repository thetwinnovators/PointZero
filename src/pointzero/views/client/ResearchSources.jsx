// src/pointzero/views/client/ResearchSources.jsx — the Research sources tab of
// Hypotheses & validation plan (user, 2026-12-08, mockup approved): the pages
// the project's web research found, then, when search failed, is not set up
// or has not run, places to look and searches to run yourself.
//
// Nothing here is looked up or written by a model: the pages come from the
// research already saved with the project, the places from a fixed list
// (core/whereToLook.js), the searches are built by code. Links open in a new
// tab; only http(s) addresses become links.

import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRight, Copy, Globe, RotateCcw, Search, Settings2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { Card, EmptyState } from '../../design/components/Misc.jsx'
import { researchHealth, testResearch } from '../../core/api.js'
import { isClientProject } from '../../core/clientDiscovery.js'
import { projectPages, lastSearchProblem } from '../../core/researchSources.js'
import { whereToLook, searchesToRun } from '../../core/whereToLook.js'
import { safeExternalUrl } from '../../ui/safeUrl.js'
import { showToast } from '../../ui/toastStore.js'
import FromOtherProjects from './FromOtherProjects.jsx'

function PageLink({ p, pzId }) {
  const href = safeExternalUrl(p.url)
  return <TextLink pzId={pzId} href={href} data-pz-entity-id={href}>{p.title}</TextLink>
}

/** A project container: white, soft corners, its heading inside (user, 2026-12-08). */
function Container({ id, title, note, children, pzId }) {
  return (
    <Card as="section" radius="md" aria-labelledby={id} data-pz-id={pzId} className="flex flex-col gap-4 px-6 py-5">
      <div className="flex flex-col gap-0.5">
        <h3 id={id} className="text-h3 text-heading">{title}</h3>
        {note && <p className="max-w-[120ch] text-caption font-normal text-ink-soft">{note}</p>}
      </div>
      {children}
    </Card>
  )
}

function WhereToLook({ item }) {
  const places = whereToLook(item)
  const industry = String(item?.clientProfile?.industry ?? '').trim()
  return (
    <Container id="look-h" pzId="validate.sources.look" title="Where to look"
      note={`Picked by PointZero from a fixed list of public bodies, academic indexes and recognised research groups${industry ? `, matched to the industry in Define (${industry})` : ', matched to the project'}. Not chosen by a model, and no blogs or forums.`}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-y border-line bg-tray text-caption text-ink-soft">
              <th scope="col" className="w-[28%] px-4 py-2 font-semibold">Source</th>
              <th scope="col" className="px-4 py-2 font-semibold">What it offers</th>
              <th scope="col" className="w-[18%] px-4 py-2 font-semibold">Kind</th>
            </tr>
          </thead>
          <tbody>
            {places.map((s) => (
              <tr key={s.key} className="border-b border-line last:border-b-0">
                <td className="px-4 py-3 align-top"><PageLink p={{ url: s.url, title: s.name }} pzId="validate.sources.place" /></td>
                <td className="px-4 py-3 align-top text-body text-ink-soft">{s.why}</td>
                <td className="px-4 py-3 align-top text-body text-ink">{s.kind}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Container>
  )
}

function SearchesToRun({ item }) {
  const runs = searchesToRun(item)
  const masked = !!item?.anonymize?.enabled
  async function copy(q) {
    try {
      await navigator.clipboard.writeText(q)
      showToast({ severity: 'success', title: 'Search copied', body: 'Paste it into any search engine.', durationMs: 3000 })
    } catch {
      showToast({ severity: 'warning', title: 'Could not copy', body: 'Select the search and copy it yourself.', durationMs: 5000 })
    }
  }
  return (
    <Container id="runs-h" pzId="validate.sources.searches" title="Searches to run yourself"
      note={isClientProject(item)
        ? `Built by PointZero from Define and the high-priority hypotheses. Copy one into any search engine. The client's name is never in them${masked ? ', and Anonymize is on' : ''}.`
        : 'Built by PointZero from Problem definition and the high-priority hypotheses. Copy one into any search engine.'}>
      {runs.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {runs.map((r, i) => (
            <div key={r.query} className="flex flex-col gap-2 rounded-sm border border-line bg-tray p-4">
              <p className="text-caption font-normal text-ink-soft">{r.checks ? `Checks ${r.checks}: ${r.about}` : r.about}</p>
              <div className="flex items-center gap-3">
                <code className="min-w-0 flex-1 break-words rounded-xs border border-line bg-page px-3 py-2 font-sans text-body text-heading">{r.query}</code>
                <Button pzId="validate.sources.copy" data-pz-entity-id={String(i)} variant="secondary" size="sm" icon={Copy}
                  aria-label={`Copy search ${i + 1}`} onClick={() => copy(r.query)}>Copy</Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState icon={Search} title="No searches to suggest yet"
          action={<Button pzId="validate.sources.to-define" variant="secondary" size="sm" iconRight={ArrowRight} to={isClientProject(item) ? '?phase=frame' : '?phase=define'}>{isClientProject(item) ? 'Go to Define' : 'Go to Problem definition'}</Button>}>
          There is not enough to build searches from yet: add the industry in Define, or an open hypothesis.
        </EmptyState>
      )}
      <p className="text-caption font-normal text-ink-soft">When you find something, add it to the hypothesis it backs (Edit, then where it came from) so its confidence goes up.</p>
    </Container>
  )
}

export default function ResearchSources({ item, save = null }) {
  const [health, setHealth] = useState(null)       // null while checking
  const [testing, setTesting] = useState(false)
  const client = isClientProject(item)

  useEffect(() => {
    let live = true
    researchHealth().then((r) => { if (live) setHealth(r?.health ?? { ok: false, message: 'The search service did not answer.' }) })
      .catch(() => { if (live) setHealth({ ok: false, message: 'The PointZero server did not answer.' }) })
    return () => { live = false }
  }, [])

  async function tryAgain() {
    setTesting(true)
    try {
      const r = await testResearch()
      setHealth(r?.health ?? { ok: false, message: 'The search service did not answer.' })
      showToast(r?.health?.ok
        ? { severity: 'success', title: 'Web search is working', body: 'Search again from the research, and its pages show here.', durationMs: 6000 }
        : { severity: 'warning', title: 'Web search is still not working', body: r?.health?.message ?? 'The search service did not answer.', durationMs: 8000 })
    } catch {
      setHealth({ ok: false, message: 'The PointZero server did not answer.' })
    } finally { setTesting(false) }
  }

  const { behind, other } = projectPages(item)
  const has = behind.length + other.length > 0
  const failed = lastSearchProblem(item)
  const down = health && !health.ok
  // Where the project's own web search runs: Research the client in Define, or Web research in Decide.
  const runLink = client
    ? { to: '?phase=frame', anchor: 'frame-research', label: 'Research the client' }
    : { to: '?phase=decide', anchor: 'decide-research', label: 'Go to web research' }
  const goRun = () => setTimeout(() => document.getElementById(runLink.anchor)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300)

  const fallback = <><WhereToLook item={item} /><SearchesToRun item={item} /></>

  return (
    <div className="flex flex-col gap-6" data-pz-id="validate.sources">
      {/* Sources you checked in other projects, for review here (user, 2026-12-08). */}
      {save && <FromOtherProjects item={item} save={save} />}
      {(down || failed) && (
        <div role="status" data-pz-id="validate.sources.problem" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-md border border-park-tint bg-note-yellow-light px-6 py-5">
          <div className="flex min-w-0 max-w-[90ch] items-start gap-3">
            <AlertTriangle size={22} strokeWidth={1.75} className="mt-0.5 shrink-0 text-drop-accent" aria-hidden="true" />
            <p className="text-body text-ink">
              <span className="block text-lead font-semibold text-heading">{down ? 'Web search is not working' : 'The last web search failed'}</span>
              {down ? health.message ?? 'PointZero could not reach your search service.' : failed}{' '}
              Below are places to look and searches to run yourself; nothing in them was looked up.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button pzId="validate.sources.retry" variant="secondary" icon={RotateCcw} loading={testing} onClick={tryAgain}>Try again</Button>
            <Button pzId="validate.sources.setup" variant="tertiary" icon={Settings2} to="/settings#settings-research">Set up web search</Button>
          </div>
        </div>
      )}

      {!has && !down && !failed && (
        <div data-pz-id="validate.sources.none">
          <EmptyState icon={Globe} title="No web search has run for this project yet"
            action={<Button pzId="validate.sources.run" variant="secondary" icon={Globe} to={runLink.to} onClick={goRun}>{runLink.label}</Button>}>
            {client ? 'Research the client in Define searches the web for them by name.' : 'Web research in Decide searches the web for evidence on each pillar.'} Until then, here are places to look and searches to run yourself.
          </EmptyState>
        </div>
      )}

      {has && (
        <>
          {behind.length > 0 && (
            <Container id="behind-h" pzId="validate.sources.behind" title={`Behind a fact or hypothesis (${behind.length})`}
              note="Pages a fact, a hypothesis or a pillar names as its source.">
              <ul className="flex flex-col divide-y divide-line">
                {behind.map((p) => (
                  <li key={p.url} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3 first:pt-0 last:pb-0">
                    <span className="flex min-w-0 flex-col gap-0.5"><PageLink p={p} pzId="validate.sources.page" /><span className="text-caption font-normal text-ink-soft">{p.domain}</span></span>
                    <span className="max-w-[60ch] text-body text-ink">{p.backs}</span>
                  </li>
                ))}
              </ul>
            </Container>
          )}
          {other.length > 0 && (
            <Container id="other-h" pzId="validate.sources.other" title={`Everything else the searches returned (${other.length})`}
              note="Not used yet. Open one, then add it as the source of the hypothesis it backs.">
              <ul className="flex flex-col divide-y divide-line">
                {other.map((p) => (
                  <li key={p.url} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0">
                    <PageLink p={p} pzId="validate.sources.page" /><span className="text-caption font-normal text-ink-soft">{p.domain}</span>
                  </li>
                ))}
              </ul>
            </Container>
          )}
        </>
      )}

      {has && !down && !failed ? (
        <details className="group flex flex-col gap-6">
          <summary data-pz-id="validate.sources.more" className="cursor-pointer text-body font-semibold text-primary underline-offset-2 hover:underline">Where to look yourself, and searches to run</summary>
          <div className="mt-6 flex flex-col gap-6">{fallback}</div>
        </details>
      ) : fallback}
    </div>
  )
}
