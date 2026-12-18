// src/pointzero/views/sprint/ProblemFraming.jsx — the problem statement and
// framing (analysis stage 1) in Problem definition, above the questionnaire (user,
// 2026-12-03: it belongs with the earlier steps, not in Analyse). The full
// analysis still writes it; Frame the problem runs that one stage on its own.

import { FileText, Pencil, RotateCcw, Square } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { originOf, markEdited, markYou } from '../../core/provenance.js'
import { framingToForm, formToFraming, framingFormEmpty } from '../../core/framingForm.js'
import { TextField, TextArea } from '../../design/components/Field.jsx'
import { STAGE_EXPECTED } from '../../core/stageMeta.js'
import { useContext, useState } from 'react'
import { Section } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import { TrayCard } from '../../design/components/TrayPanel.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import ProblemFirst from './ProblemFirst.jsx'
import SourceDocs from '../client/SourceDocs.jsx'
import { filesOf } from '../../core/sourceFiles.js'

function Field({ label, children, big = false }) {
  // Sub-headings 18 px, semibold (user, 2026-12-04); on cards, card headings (user, 2026-12-06).
  if (big) return <div className="flex flex-col gap-2"><h3 className="text-h2 text-title">{label}</h3><div className="text-body text-ink/80">{children}</div></div>

  return <div><h3 className="text-lead font-semibold text-primary">{label}</h3><div className="text-body text-ink">{children}</div></div>
}

/** A subheader on a card: medium, with its body at 80% (user, 2026-12-06). */
const Sub = ({ label, children }) => <div className="flex flex-col gap-1.5"><h4 className="text-lead text-heading">{label}</h4><div className="text-body text-ink/80">{children}</div></div>

/** The five whys' note: who they are for (user, 2026-12-06). */
const WHYS_FOR = 'For your team, not the target users: the questions to ask yourselves, each one a level below the last, down to the root cause. Check the answers with the people who run the process.'

/** The evidence heading: the model's own claims, or yours. */
const evidenceLabel = (byYou) => (byYou ? 'Evidence' : 'Evidence the model cites (its own claims, not confirmed sources)')

export function ProblemBreakdown({ stage1, cards = false, byYou = false }) {
  if (!stage1 || typeof stage1 !== 'object') return null
  const who = stage1.who && typeof stage1.who === 'object' ? stage1.who : {}
  const whyHow = stage1.whyHow && typeof stage1.whyHow === 'object' ? stage1.whyHow : {}
  const whys = Array.isArray(whyHow.fiveWhys) ? whyHow.fiveWhys : (Array.isArray(stage1.fiveWhys) ? stage1.fiveWhys : [])
  const root = whyHow.rootCause ?? stage1.rootCause ?? null
  const evidence = Array.isArray(stage1.evidence) ? stage1.evidence.filter(Boolean) : []
  // As white cards on a panel's tray (user, 2026-12-06 mockup).
  if (cards) {
    return (
      <>
        {(stage1.what || who.primary || stage1.when || stage1.where) && (
          <TrayCard className="gap-8">
            {stage1.what && <Field big label="What is broken">{stage1.what}</Field>}
            <div className="grid gap-6 pg-md:grid-cols-3">
              {who.primary && (
                <Sub label="Who (first users)">
                  {who.primary}
                  {Array.isArray(who.adjacent) && who.adjacent.length > 0 && <p className="text-caption font-normal">Also: {who.adjacent.map(String).join(', ')}</p>}
                </Sub>
              )}
              {stage1.when && <Sub label="When">{stage1.when}</Sub>}
              {stage1.where && <Sub label="Where">{stage1.where}</Sub>}
            </div>
          </TrayCard>
        )}
        {(whys.length > 0 || root) && (
          <TrayCard className="gap-8">
            {whys.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-h2 text-title">Five whys</h3>
                <p className="text-caption font-normal text-ink-soft">{WHYS_FOR}</p>
                <ol className="list-decimal space-y-1 pl-5 text-body text-ink/80">{whys.map((w, i) => <li key={i}>{String(w)}</li>)}</ol>
              </div>
            )}
            {root && <Field big label="Root cause">{root}</Field>}
          </TrayCard>
        )}
        {evidence.length > 0 && (
          <TrayCard className="pg-xl:col-span-2">
            <Field big label={evidenceLabel(byYou)}>
              <ul className="list-disc pl-5">
                {evidence.map((e, i) => <li key={i}>{typeof e === 'string' ? e : e.claim}{typeof e === 'object' && e.source ? <span className="text-caption font-normal"> ({e.source})</span> : null}</li>)}
              </ul>
            </Field>
          </TrayCard>
        )}
      </>
    )
  }
  return (
    <div className="flex flex-col gap-8">
      {stage1.what && <Field label="What is broken">{stage1.what}</Field>}
      <div className="grid gap-4 pg-md:grid-cols-3">
        {who.primary && (
          <Field label="Who (first users)">
            {who.primary}
            {Array.isArray(who.adjacent) && who.adjacent.length > 0 && <p className="text-caption font-normal">Also: {who.adjacent.map(String).join(', ')}</p>}
          </Field>
        )}
        {stage1.when && <Field label="When">{stage1.when}</Field>}
        {stage1.where && <Field label="Where">{stage1.where}</Field>}
      </div>
      {(whys.length > 0 || root) && (
        // White, no outline (user, 2026-12-04).
        <div className="rounded-md bg-page p-3">
          {whys.length > 0 && (
            <>
              <h3 className="text-lead font-semibold text-primary">Five whys</h3>
              <p className="text-caption font-normal text-ink-soft">{WHYS_FOR}</p>
              <ol className="mt-1 list-decimal pl-5 text-body text-ink">{whys.map((w, i) => <li key={i}>{String(w)}</li>)}</ol>
            </>
          )}
          {root && <div className="mt-2 border-t border-line pt-2"><Field label="Root cause"><span className="font-medium">{root}</span></Field></div>}
        </div>
      )}
      {evidence.length > 0 && (
        <Field label={evidenceLabel(byYou)}>
          <ul className="list-disc pl-5">
            {evidence.map((e, i) => <li key={i}>{typeof e === 'string' ? e : e.claim}{typeof e === 'object' && e.source ? <span className="text-caption font-normal"> ({e.source})</span> : null}</li>)}
          </ul>
        </Field>
      )}
    </div>
  )
}


/** Write or change the framing by hand (user, 2026-12-08: what the AI writes, you can write too). */
function FramingEditor({ s, onDone }) {
  const { item } = s
  const [form, setForm] = useState(() => framingToForm(item.stage1))
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const empty = framingFormEmpty(form)

  async function save() {
    if (empty) return
    setSaving(true)
    const had = item.stage1 != null
    const marked = had ? markEdited(item, 'stage1') : markYou(item, 'stage1')
    const stageErrors = { ...(item.stageErrors ?? {}), stage1: null }
    try {
      await s.save({ ...marked, stage1: formToFraming(form, item.stage1), stageErrors, updatedAt: new Date().toISOString() })
      onDone()
    } finally { setSaving(false) }
  }

  return (
    <div className="flex flex-col gap-4" data-pz-id="define.framing.form">
      <TextArea pzId="define.framing.what" label="What is broken" rows={3} value={form.what} onChange={set('what')} />
      <div className="grid gap-4 pg-md:grid-cols-3">
        <TextField pzId="define.framing.who" label="Who (first users)" value={form.who} onChange={set('who')} />
        <TextField pzId="define.framing.when" label="When" value={form.when} onChange={set('when')} />
        <TextField pzId="define.framing.where" label="Where" value={form.where} onChange={set('where')} />
      </div>
      <TextArea pzId="define.framing.also" label="Also affected" hint="One group per line." rows={2} dictate={false} value={form.also} onChange={set('also')} />
      <TextArea pzId="define.framing.whys" label="Five whys" hint="One why per line, each a level below the last." rows={5} value={form.whys} onChange={set('whys')} />
      <TextArea pzId="define.framing.root" label="Root cause" rows={2} value={form.root} onChange={set('root')} />
      <TextArea pzId="define.framing.evidence" label="Evidence" hint="One point per line. Say where each one comes from." rows={3} value={form.evidence} onChange={set('evidence')} />
      <div className="flex flex-wrap items-center gap-2">
        <Button pzId="define.framing.save" variant="secondary" size="sm" disabled={empty || saving} onClick={save}>Save</Button>
        <Button pzId="define.framing.cancel" variant="tertiary" size="sm" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  )
}

export default function ProblemFraming({ s }) {
  const { item } = s
  const panel = useContext(SectionLook) === 'panel'
  const has = item.stage1 != null
  const framing = s.running && s.runningStage === 'stage1'
  const busy = s.running || item.status === 'running' || !!s.generating
  const ready = !!String(item.problemStatement ?? '').trim()
  const [editing, setEditing] = useState(false)
  const byYou = originOf(item, 'stage1')?.by === 'you'

  const actions = framing
    ? <Button pzId="define.framing.stop" variant="secondary" size="sm" icon={Square} onClick={s.cancelRun}>Stop</Button>
    : editing ? null : (
      <>
        <Button pzId="define.framing.run" variant="agent" size="sm" icon={has ? RotateCcw : PointIcon} disabled={busy || !ready}
          title={ready ? undefined : 'Write the problem statement first.'} onClick={() => s.run({ only: ['stage1'] })}>
          {has ? 'Reframe' : 'Frame the problem'}
        </Button>
        <Button pzId="define.framing.edit" variant="tertiary" size="sm" icon={Pencil} disabled={busy} onClick={() => setEditing(true)}>
          {has ? 'Edit' : 'Write it yourself'}
        </Button>
      </>
    )
  // Never a dead end (user, 2026-12-09): the empty framing offers the step that writes it.
  const notYet = (
    <EmptyState icon={FileText} title="Not framed yet"
      action={ready
        ? <Button pzId="define.framing.empty.run" variant="agent" size="sm" icon={PointIcon} disabled={busy} onClick={() => s.run({ only: ['stage1'] })}>Frame it with .0</Button>
        : <ProblemFirst note={null} />}>
      {`Frame the problem with .0, write it yourself, or let the analysis do it as its first stage. Expected: ${STAGE_EXPECTED.stage1}`}
    </EmptyState>
  )

  // The files the framing was drafted from (user, 2026-12-10).
  const sources = has && filesOf(item.stage1).length > 0
    ? <SourceDocs item={item} files={filesOf(item.stage1)} pzId="define.framing.source" />
    : null

  // On a panel: the AI pill and Reframe on the header, the framing as cards (user, 2026-12-06).
  if (panel) {
    return (
      <Section id="define-framing" title="Problem statement and framing" icon={FileText} actions={<>{has && !framing && !editing && <OriginChip origin={originOf(item, 'stage1')} />}{actions}</>} cards>
        <div className="flex flex-col gap-2.5" data-pz-id="define.framing" data-pz-review-target="stage1">
          {framing ? <TrayCard><Generating label="Framing the problem: what is broken, for whom, and why…" /></TrayCard>
            : editing ? <TrayCard><FramingEditor s={s} onDone={() => setEditing(false)} /></TrayCard>
            : has ? (
              // Two columns on wide screens (user, 2026-12-06); the evidence spans both.
              <><AIContent origin={originOf(item, 'stage1')} className="grid grid-cols-1 items-stretch gap-3 pg-xl:grid-cols-2"><ProblemBreakdown stage1={item.stage1} cards byYou={byYou} /></AIContent>{sources}</>
            ) : (
              <TrayCard className="gap-1">{notYet}</TrayCard>
            )}
        </div>
      </Section>
    )
  }

  return (
    <Section id="define-framing" title="Problem statement and framing" icon={FileText} actions={actions}>
      <div className="flex flex-col gap-3" data-pz-id="define.framing" data-pz-review-target="stage1">
        {framing ? <Generating label="Framing the problem: what is broken, for whom, and why…" />
          : editing ? <FramingEditor s={s} onDone={() => setEditing(false)} />
          : has ? (
            <div className="flex flex-col gap-2">
              <OriginChip origin={originOf(item, 'stage1')} />
              <AIContent origin={originOf(item, 'stage1')}><ProblemBreakdown stage1={item.stage1} byYou={byYou} /></AIContent>
              {sources}
            </div>
          ) : (
            notYet
          )}
      </div>
    </Section>
  )
}
