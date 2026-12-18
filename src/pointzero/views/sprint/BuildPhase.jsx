// src/pointzero/views/sprint/BuildPhase.jsx — phase 4 (PRD §6.2 Build view):
// a readiness checklist, the PRD and the other generated documents, Build it
// (implementation prompts or the complete PRD), and exports. If the server cannot render the PDF, the message
// says why and offers the Markdown instead (FR-24).

import { isClientProject } from '../../core/clientDiscovery.js'
import PhaseParts from './PhaseParts.jsx'
import { StageReport } from './AnalysePhase.jsx'
import { revealAndScroll } from './reveal.js'
import { outputsInUse } from '../../core/outputState.js'
import { partsFor } from '../../core/navigation.js'
import { originOf } from '../../core/provenance.js'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, FileCode2, Users, Sparkles, Download, Presentation, Clipboard, Check, CheckCircle2, Circle, FileDown, ChevronRight, Printer } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Section, GeneratedField } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import Handoff from './Handoff.jsx'
import CoverThumb from './CoverThumb.jsx'
import { buildEnhancePayload, buildVirtualUserTestingPayload, buildGeneratePRDPayload, buildGenerateTechSpecPayload } from '../../core/sprintChatBridge.js'
import { buildMarkdownSummary } from '../../core/sprintDocs.js'
import { printFriendlyHtml } from '../../core/artifactExport.js'
import { fileName, saveBlob, downloadSprintPdf } from './downloads.js'
import { downloadSprintPptx } from '../../core/exportPptx.js'
import { coverageSummary } from '../../core/coverage.js'
import { itemVerdict } from '../../core/sprintFlow.js'
import { showToast } from '../../ui/toastStore.js'
import ProposalCard from '../proposal/ProposalCard.jsx'

function Exports({ s }) {
  const { item } = s
  const [busy, setBusy] = useState(null)
  const [pdfError, setPdfError] = useState(null)
  const [copied, setCopied] = useState(false)
  const md = () => buildMarkdownSummary(s.latest.current)

  async function pdf() {
    setBusy('pdf'); setPdfError(null)
    try {
      showToast({ severity: 'success', title: 'PDF saved', body: await downloadSprintPdf(item) })
    } catch (e) {
      setPdfError(`${e?.message ?? e}`)
    } finally { setBusy(null) }
  }
  async function pptx() {
    setBusy('pptx')
    try {
      await downloadSprintPptx(item, md())
      showToast({ severity: 'success', title: 'Deck saved' })
    } catch (e) {
      showToast({ severity: 'error', title: 'Could not build the deck', body: `${e?.message ?? e}` })
    } finally { setBusy(null) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(md()); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch {
      showToast({ severity: 'info', title: 'The browser blocked copying', body: 'Use Download Markdown instead.' })
    }
  }
  const downloadMd = () => saveBlob(new Blob([md()], { type: 'text/markdown' }), `${fileName(item)}-sprint.md`)
  // The report as a plain page in a new tab, to read or print (user, 2026-12-10).
  function printable() {
    const url = URL.createObjectURL(new Blob([printFriendlyHtml(md(), fileName(item))], { type: 'text/html' }))
    const w = window.open(url, '_blank')
    if (w) w.opener = null
    if (!w) showToast({ severity: 'info', title: 'The browser blocked the new tab', body: 'Allow pop-ups for PointZero, or use Download Markdown.' })
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  return (
    <Section id="build-exports" title="Export" icon={Download}>
      {/* The buttons sit at the top of the container (user, 2026-12-10); the description and the PDF's cover follow. */}
      <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button pzId="build.export.pdf" variant="secondary" size="sm" icon={Download} loading={busy === 'pdf'} disabled={!!busy} onClick={pdf}>PDF</Button>
        <Button pzId="build.export.pptx" variant="secondary" size="sm" icon={Presentation} loading={busy === 'pptx'} disabled={!!busy} onClick={pptx}>PowerPoint</Button>
        <Button pzId="build.export.markdown" variant="tertiary" size="sm" icon={FileDown} onClick={downloadMd}>Download Markdown</Button>
        <Button pzId="build.export.copy" variant="tertiary" size="sm" icon={copied ? Check : Clipboard} onClick={copy}>{copied ? 'Copied' : 'Copy Markdown'}</Button>
        <Button pzId="build.export.print" variant="tertiary" size="sm" icon={Printer} onClick={printable}>Printer friendly</Button>
      </div>
      <p className="max-w-[80ch] text-body text-ink">The project report: problem, analysis, scorecard, verdict with its reason, evidence, and the documents below.</p>
      <CoverThumb item={item} />
      </div>
      {pdfError && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-drop-accent bg-drop-tint px-3 py-2 text-body text-ink">
          <p>The PDF could not be made: {pdfError}. The PDF is rendered by the PointZero server; check that it is running.</p>
          <Button pzId="build.export.markdown-fallback" variant="secondary" size="sm" icon={FileDown} onClick={downloadMd} className="self-start">Download Markdown instead</Button>
        </div>
      )}
    </Section>
  )
}

/** The part of the page to go to: a phase and the element to scroll to there. */
function useGoTo() {
  const [, setParams] = useSearchParams()
  return (phase, find, part = null) => {
    if (phase) setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', phase); if (part) n.set('part', part); else n.delete('part'); return n })
    let tries = 0
    // The element may be on a sub-tab that is not open: revealing it opens that sub-tab.
    const look = () => {
      const el = find()
      if (el) { revealAndScroll(el); return }
      if (tries++ < 20) setTimeout(look, 100)
    }
    setTimeout(look, phase ? 150 : 0)
  }
}

function Readiness({ item }) {
  const verdict = itemVerdict(item)
  const cov = coverageSummary(item)
  const go = useGoTo()
  const byId = (id) => () => document.getElementById(id)
  const field = (pz) => () => document.querySelector(`[data-pz-entity-id="${pz}"]`)?.closest('section')
  // Each check takes you to where it is done (user, 2026-12-06).
  const checks = [
    { key: 'verdict', ok: !!verdict, text: verdict ? `Verdict: ${verdict.verdict.toLowerCase()}` : 'No verdict yet', to: () => go('decide', byId('decide-summary-verdict'), 'decision') },
    { key: 'evidence', ok: !!cov && cov.evidence.fraction >= 0.6, text: cov ? `Evidence on ${cov.evidence.backed} of ${cov.evidence.total} pillars` : 'No evidence yet', to: () => go('decide', byId('decide-pillars'), 'decision') },
    { key: 'decision', ok: !!item.disposition?.value, text: item.disposition?.value ? `Decision recorded: ${item.disposition.value}` : 'No decision recorded (Decide)', to: () => go('decide', byId('decide-disposition'), 'decision') },
    { key: 'prd', ok: !!item.prdNotes?.trim(), text: 'Product requirements document', to: () => go(null, field('build.prd.generate')) },
    { key: 'spec', ok: !!item.techSpecNotes?.trim(), text: 'Technical specification', to: () => go(null, field('build.techspec.generate')) },
  ]
  return (
    <Section id="build-readiness" title="Readiness" icon={CheckCircle2}>
      <ul className="flex flex-col gap-1">
        {checks.map((c) => (
          <li key={c.key}>
            <button type="button" data-pz-id="build.readiness.item" data-pz-entity-id={c.key} onClick={c.to}
              className="group flex w-full items-center gap-2 rounded-xs px-2 py-1.5 text-left text-body text-ink transition-colors duration-150 hover:bg-primary-tint hover:text-heading">
              {/* A big teal tick when done (user, 2026-12-10); an outline circle when not. */}
              {c.ok ? <Check size={22} strokeWidth={2.5} className="shrink-0 text-primary" aria-hidden="true" /> : <Circle size={18} strokeWidth={1.5} className="mx-0.5 shrink-0 text-ink-soft" aria-hidden="true" />}
              <span>{c.text}</span><span className="sr-only">{c.ok ? '(done)' : '(not done)'}. Go there.</span>
              <ChevronRight size={16} strokeWidth={1.5} className="ml-auto text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export default function BuildPhase({ s }) {
  const { item } = s
  const busyOther = (f) => !!s.generating && s.generating !== f
  const field = (key, props) => (
    <GeneratedField
      formatted
      origin={originOf(item, key)}
      value={item[key] ?? ''}
      onChange={(v) => s.editField(key, v)}
      onStop={s.stopGenerating}
      generating={s.generating === key}
      busyText="Writing…"
      disabled={busyOther(key)}
      rows={12}
      {...props}
    />
  )

  // Build's sub-tabs (user, 2026-12-08): the launch readiness tasks, the complete PRD, the report and the export.
  const node = {
    // Readiness stays in view on the right while the tasks scroll (user, 2026-12-10:
    // "keep this as a fixed right side panel"), as Score and verdict does on Decide;
    // above the tasks below 1024 px.
    tasks: (
      <div className="flex flex-col gap-5 pg-lg:grid pg-lg:grid-cols-[minmax(0,1fr)_360px] pg-lg:items-start pg-lg:gap-6">
        <aside aria-label="Readiness" className="pg-lg:sticky pg-lg:top-[var(--pz-sprint-top)] pg-lg:order-2 pg-lg:max-h-[calc(100vh-var(--pz-sprint-top)-1rem)] pg-lg:overflow-y-auto">
          <Readiness item={item} />
        </aside>
        <div className="flex min-w-0 flex-col gap-5">
          <Handoff s={s} only="prompts" />
        </div>
      </div>
    ),
    prd: (
      <>

      {field('prdNotes', {
        pzId: 'build.prd.generate', title: 'Product requirements document', icon: BookOpen,
        description: 'Personas, v1 features and a launch checklist, drafted from the project. A draft for you to edit.',
        onGenerate: () => s.generate('prdNotes', buildGeneratePRDPayload(item)), generateLabel: 'Generate PRD',
        placeholder: 'Generate a PRD, or write your own.',
      })}
      {field('techSpecNotes', {
        pzId: 'build.techspec.generate', title: 'Technical specification', icon: FileCode2,
        description: 'Stack, data model, API endpoints and build phases.',
        onGenerate: () => s.generate('techSpecNotes', buildGenerateTechSpecPayload(item)), generateLabel: 'Generate specification',
        placeholder: 'Generate a specification, or write your own.',
      })}

      {/* The complete PRD reads the documents above, so it comes after them. */}
      <Handoff s={s} only="prd" />
      {field('userTestingNotes', {
        pzId: 'build.usertest.generate', title: 'Virtual user testing', icon: Users,
        description: 'A simulated test session. It is the model imagining users, not evidence; real tests go in Decide as your own evidence.',
        onGenerate: () => s.generate('userTestingNotes', buildVirtualUserTestingPayload(item)), generateLabel: 'Simulate a session',
        placeholder: 'Simulate a session, or record notes from a real one.',
      })}
      {field('aiConcept', {
        pzId: 'build.concept.generate', title: 'Concept critique', icon: Sparkles,
        description: 'A critique of the concept: what is strong, what is weak, what to change.',
        onGenerate: () => s.generate('aiConcept', buildEnhancePayload(item)), generateLabel: 'Critique the concept',
        placeholder: 'Generate a critique, or write your own notes.',
      })}
      </>
    ),
    report: <StageReport s={s} />,
    // Client proposal moved here from Launch readiness tasks (user, 2026-12-10); it sits to the right of Export, under it on narrow screens.
    export: (
      <div className="grid gap-4 pg-xl:grid-cols-[minmax(0,1fr)_600px] [&>*]:min-w-0">
        <Exports s={s} />
        <ProposalCard s={s} />
      </div>
    ),
  }
  const parts = partsFor('build', { inUse: outputsInUse(item), client: isClientProject(item) }).map((p) => ({ ...p, node: node[p.id] }))
  return (
    // Each section is the shared panel (user, 2026-12-06).
    <SectionLook.Provider value="panel">
      <PhaseParts phase="build" title="Build" parts={parts}
        description="Take the idea into the world: the tasks to launch it, the complete PRD for a team, the project report and its export." />
    </SectionLook.Provider>
  )
}
