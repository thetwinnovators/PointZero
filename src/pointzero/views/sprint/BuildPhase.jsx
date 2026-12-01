// src/pointzero/views/sprint/BuildPhase.jsx — phase 4 (PRD §6.2 Build view):
// a readiness checklist, the PRD and the other generated documents, the
// Launch Kit, and exports. If the server cannot render the PDF, the message
// says why and offers the Markdown instead (FR-24).

import { useState } from 'react'
import { BookOpen, FileCode2, Users, Sparkles, Download, Presentation, Clipboard, Check, CheckCircle2, Circle, Rocket, FileDown } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Section, GeneratedField } from './parts.jsx'
import BuildKitTab from '../BuildKitTab.jsx'
import { buildEnhancePayload, buildVirtualUserTestingPayload, buildGeneratePRDPayload, buildGenerateTechSpecPayload } from '../../core/sprintChatBridge.js'
import { buildMarkdownSummary } from '../../core/sprintDocs.js'
import { exportSprintPdf } from '../../core/api.js'
import { downloadSprintPptx } from '../../core/exportPptx.js'
import { coverageSummary } from '../../core/coverage.js'
import { itemVerdict } from '../../core/sprintFlow.js'
import { showToast } from '../../ui/toastStore.js'

const fileName = (item) => (item.conceptTitle || item.title || 'sprint').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function Exports({ s }) {
  const { item } = s
  const [busy, setBusy] = useState(null)
  const [pdfError, setPdfError] = useState(null)
  const [copied, setCopied] = useState(false)
  const md = () => buildMarkdownSummary(s.latest.current)

  async function pdf() {
    setBusy('pdf'); setPdfError(null)
    try {
      saveBlob(await exportSprintPdf(item.id), `${fileName(item)}-sprint.pdf`)
      showToast({ severity: 'success', title: 'PDF saved', body: `${fileName(item)}-sprint.pdf` })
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

  return (
    <Section id="build-exports" title="Export" icon={Download} description="The sprint report: problem, analysis, scorecard, verdict with its reason, evidence, and the documents below.">
      <div className="flex flex-wrap gap-2">
        <Button pzId="build.export.pdf" variant="secondary" size="sm" icon={Download} loading={busy === 'pdf'} disabled={!!busy} onClick={pdf}>PDF</Button>
        <Button pzId="build.export.pptx" variant="secondary" size="sm" icon={Presentation} loading={busy === 'pptx'} disabled={!!busy} onClick={pptx}>PowerPoint</Button>
        <Button pzId="build.export.markdown" variant="tertiary" size="sm" icon={FileDown} onClick={downloadMd}>Download Markdown</Button>
        <Button pzId="build.export.copy" variant="tertiary" size="sm" icon={copied ? Check : Clipboard} onClick={copy}>{copied ? 'Copied' : 'Copy Markdown'}</Button>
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

function Readiness({ item }) {
  const verdict = itemVerdict(item)
  const cov = coverageSummary(item)
  const checks = [
    { ok: !!verdict, text: verdict ? `Verdict: ${verdict.verdict.toLowerCase()}` : 'No verdict yet' },
    { ok: !!cov && cov.evidence.fraction >= 0.6, text: cov ? `Evidence on ${cov.evidence.backed} of ${cov.evidence.total} pillars` : 'No evidence yet' },
    { ok: !!item.disposition?.value, text: item.disposition?.value ? `Decision recorded: ${item.disposition.value}` : 'No decision recorded (Decide)' },
    { ok: !!item.prdNotes?.trim(), text: 'Product requirements document' },
    { ok: !!item.techSpecNotes?.trim(), text: 'Technical specification' },
    { ok: !!item.buildKit, text: 'Launch kit' },
  ]
  return (
    <Section id="build-readiness" title="Readiness" icon={CheckCircle2}>
      <ul className="grid gap-1 md:grid-cols-2">
        {checks.map((c, i) => (
          <li key={i} className="flex items-center gap-2 text-body text-ink">
            {c.ok ? <CheckCircle2 size={16} strokeWidth={1.5} className="text-build" aria-hidden="true" /> : <Circle size={16} strokeWidth={1.5} aria-hidden="true" />}
            <span>{c.text}</span><span className="sr-only">{c.ok ? '(done)' : '(not done)'}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export default function BuildPhase({ s }) {
  const { item } = s
  const verdict = itemVerdict(item)
  const busyOther = (f) => !!s.generating && s.generating !== f
  const field = (key, props) => (
    <GeneratedField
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

  return (
    <div className="flex flex-col gap-5">
      <Readiness item={item} />

      {field('prdNotes', {
        pzId: 'build.prd.generate', title: 'Product requirements document', icon: BookOpen,
        description: 'Personas, v1 features and a launch checklist, drafted from the sprint. A draft for you to edit.',
        onGenerate: () => s.generate('prdNotes', buildGeneratePRDPayload(item)), generateLabel: 'Generate PRD',
        placeholder: 'Generate a PRD, or write your own.',
      })}
      {field('techSpecNotes', {
        pzId: 'build.techspec.generate', title: 'Technical specification', icon: FileCode2,
        description: 'Stack, data model, API endpoints and build phases.',
        onGenerate: () => s.generate('techSpecNotes', buildGenerateTechSpecPayload(item)), generateLabel: 'Generate specification',
        placeholder: 'Generate a specification, or write your own.',
      })}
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

      <Section id="build-kit" title="Launch kit" icon={Rocket}>
        <BuildKitTab
          item={item}
          verdictInfo={verdict}
          onError={s.reportError}
          onKitChange={async (kit) => { await s.save({ ...s.latest.current, buildKit: kit, updatedAt: new Date().toISOString() }) }}
        />
      </Section>

      <Exports s={s} />
    </div>
  )
}
