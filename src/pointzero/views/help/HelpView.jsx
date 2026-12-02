// src/pointzero/views/help/HelpView.jsx — the Help center (Copilot update AW-6).
//
// Generated from the app manifest, the same source Copilot answers from, so
// help and Copilot cannot disagree and a new feature appears here by
// shipping its manifest entry. Searchable; a glossary; the rules behind the
// score; what Copilot can and cannot do; the commands; tours; shortcuts;
// Show me on every control (SM-9), and What's new (AW-7).

import { TechFrame, DataChip } from '../../design/components/Frame.jsx'
import { GraduationCap } from 'lucide-react'
import { saveItem } from '../../core/storage.js'
import { practiceSprint } from '../../core/practice.js'
import { Activity } from 'lucide-react'
import GuideHealth from './GuideHealth.jsx'
import { Sparkle } from 'lucide-react'
import { WhatsNewList } from './WhatsNew.jsx'
import { useMemo, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { BookOpen, Scale, Sparkles, LayoutGrid, Terminal, Keyboard, Route, Crosshair } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { showMe, startTour } from '../copilot/guideStore.js'
import { keyLabel } from '../../core/copilot/shortcuts.js'
import { TextField } from '../../design/components/Field.jsx'
import { Section } from '../sprint/parts.jsx'
import { manifest, version } from '../../manifest/index.js'
import { searchManifest } from '../../core/copilot/context.js'
import { NEVER } from '../../core/copilot/actions.js'
import { COMMANDS } from '../../core/copilot/engine.js'
import { askCopilot } from '../../core/copilot/host.js'

const PHASE_ORDER = ['Home', 'Define', 'Analyse', 'Decide', 'Build', 'Review', 'Settings']
const NEVER_LABEL = {
  compositeScore: 'Set or change the score', verdict: 'Set or change the verdict', verdictRationale: 'Rewrite the verdict\'s reason',
  stage5: 'Edit pillar scores', confirmEvidence: 'Confirm a source for you', disposition: 'Record your decision',
  enableResearch: 'Turn web research on', delete: 'Delete anything',
}

function Entry({ title, children, id, showable = false }) {
  return (
    <li className="flex items-start gap-2 border-b border-line py-2 last:border-0" data-pz-entity="help" data-pz-entity-id={id}>
      <span className="flex flex-1 flex-col gap-0.5">
        <span className="text-body font-medium text-ink">{title}</span>
        <span className="text-body text-ink">{children}</span>
      </span>
      {showable && (
        <button type="button" data-pz-id="help.show-me" data-pz-entity-id={id} onClick={() => showMe(id)}
          className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-sm border border-copilot px-2 text-caption text-ink hover:bg-copilot-tint">
          <Crosshair size={12} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />Show me
        </button>
      )}
    </li>
  )
}

/** Creates a practice sprint and opens it (Copilot update §6.7). */
function PracticeStart() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function start() {
    setBusy(true); setError(null)
    try { const p = practiceSprint(); await saveItem(p); navigate(`/sprints/${p.id}?phase=decide`) }
    catch (e) { setError(`${e?.message ?? e}. Check that the PointZero server is running.`); setBusy(false) }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button pzId="help.practice.start" variant="secondary" size="sm" icon={GraduationCap} loading={busy} onClick={start}>Start a practice sprint</Button>
      {error && <p className="text-caption font-normal text-ink" role="alert">{error}</p>}
    </div>
  )
}

export default function HelpView() {
  const [params] = useSearchParams()
  const [q, setQ] = useState(() => params.get('q') ?? '')
  const results = useMemo(() => (q.trim().length > 1 ? searchManifest(manifest, q, 12) : []), [q])
  const pages = [...manifest.pages].sort((a, b) => PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase))

  return (
    <TechFrame>
    <div className="mx-auto flex max-w-[880px] flex-col gap-5 px-6 py-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-h1 text-ink">Help</h1>
        <p className="text-body text-ink">Everything PointZero can do, from the same guide Copilot answers from.</p>
        <div className="flex flex-wrap gap-1.5 pt-1" aria-label="The app guide">
          <DataChip label="guide" title="The app guide's version: a hash of every entry">{version}</DataChip>
          <DataChip label="controls">{manifest.components.length}</DataChip>
          <DataChip label="terms">{manifest.concepts.length}</DataChip>
          <DataChip label="Copilot actions">{manifest.actions.length}</DataChip>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <TextField pzId="help.search" label="Search help" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: confirm a source, verdict, retry a stage" />
        {q.trim().length > 1 && (
          results.length ? (
            <ul className="rounded-md border border-line px-3" aria-label="Search results">
              {results.map(({ entry: e }) => (
                <Entry key={e.id} id={e.id} showable={!!e.label} title={e.label ?? e.title ?? e.term}>{e.help ?? e.definition ?? e.explanation ?? e.purpose}</Entry>
              ))}
            </ul>
          ) : (
            <p className="text-body text-ink">
              Nothing matches “{q}”.{' '}
              <button type="button" data-pz-id="help.ask-copilot" onClick={() => askCopilot(q)} className="text-primary underline underline-offset-2">Ask Copilot</button>
            </p>
          )
        )}
      </div>

      <Section id="help-pages" title="Pages and what you can do on them" icon={LayoutGrid}>
        {pages.map((p) => {
          const comps = manifest.components.filter((c) => (c.appearsOn ?? [])[0] === p.id)
          return (
            <details key={p.id} className="rounded-md border border-line px-3 py-2">
              <summary data-pz-id="help.page" data-pz-entity-id={p.id} className="cursor-pointer text-body font-medium text-ink">{p.title} <span className="font-normal">· {p.phase}</span></summary>
              <p className="mt-1 text-body text-ink">{p.purpose}</p>
              {comps.length > 0 && <ul className="mt-1">{comps.map((c) => <Entry key={c.id} id={c.id} showable title={c.label}>{c.help}</Entry>)}</ul>}
            </details>
          )
        })}
      </Section>

      <Section id="help-whats-new" title="What's new" icon={Sparkle} description="New in this release, from the app guide. Show me points at each new control.">
        <WhatsNewList />
      </Section>

      <Section id="help-guide-health" title="Guide health" icon={Activity} description="Where the help and the app disagree, from what Copilot noticed and what you reported. Worst first.">
        <GuideHealth />
      </Section>

      <Section id="help-practice" title="Practice sprint" icon={GraduationCap} description="A finished sprint with sample data (community garden waiting lists), to try every phase and Copilot without touching your own work.">
        <PracticeStart />
      </Section>

      <Section id="help-tours" title="Tours" icon={Route} description="Step-by-step walk-throughs that point at the real controls.">
        <ul>
          {manifest.tours.map((t) => (
            <li key={t.id} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
              <span className="flex flex-1 flex-col"><span className="text-body font-medium text-ink">{t.title}</span><span className="text-body text-ink">{t.intro} ({t.steps.length} steps)</span></span>
              <Button pzId="help.tour.start" data-pz-entity-id={t.id} variant="secondary" size="sm" onClick={() => startTour(t.id)}>Start</Button>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="help-shortcuts" title="Keyboard shortcuts" icon={Keyboard} description="Press ? anywhere for this list. Single-key shortcuts do nothing while you type in a field.">
        <ul>{manifest.shortcuts.map((k) => <Entry key={k.id} id={k.id} title={`${keyLabel(k.keys)}: ${k.label}`}>{k.does}</Entry>)}</ul>
      </Section>

      <Section id="help-glossary" title="Glossary" icon={BookOpen}>
        <ul>{manifest.concepts.map((c) => <Entry key={c.id} id={c.id} title={c.term}>{c.definition}</Entry>)}</ul>
      </Section>

      <Section id="help-rules" title="Why PointZero behaves this way" icon={Scale}>
        <ul>{manifest.rules.map((r) => <Entry key={r.id} id={r.id} title={r.title}>{r.explanation}</Entry>)}</ul>
      </Section>

      <Section id="help-copilot" title="Copilot" icon={Sparkles} description="Open it from the header or with Ctrl+K (Cmd+K on a Mac). It drafts; you review and apply. Every change it makes can be seen before it happens, and most can be undone.">
        <h3 className="text-body font-medium text-ink">What it can do</h3>
        <ul>{manifest.actions.map((a) => <Entry key={a.id} id={a.id} title={`${a.name} (${a.risk} risk${a.reversible ? ', can be undone' : ''})`}>{a.description}</Entry>)}</ul>
        <h3 className="text-body font-medium text-ink">What it never does</h3>
        <ul>{Object.entries(NEVER).map(([k, why]) => <Entry key={k} id={`never.${k}`} title={NEVER_LABEL[k] ?? k}>{why}</Entry>)}</ul>
        <h3 className="flex items-center gap-1.5 text-body font-medium text-ink"><Terminal size={16} strokeWidth={1.5} aria-hidden="true" />Commands</h3>
        <ul>{COMMANDS.map((c) => <Entry key={c.cmd} id={c.cmd} title={c.cmd}>{c.hint}</Entry>)}</ul>
      </Section>

    </div>
    </TechFrame>
  )
}
