// src/pointzero/views/sprint/ProblemFraming.jsx — the problem statement and
// framing (analysis stage 1) in Define, above the questionnaire (user,
// 2026-12-03: it belongs with the earlier steps, not in Analyse). The full
// analysis still writes it; Frame the problem runs that one stage on its own.

import { FileText, RotateCcw, Square } from 'lucide-react'
import { PointIcon } from '../../design/components/Logo.jsx'
import Button from '../../design/components/Button.jsx'
import { OriginChip, AIContent } from '../../design/components/Origin.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { originOf } from '../../core/provenance.js'
import { STAGE_EXPECTED } from '../../core/stageMeta.js'
import { Section } from './parts.jsx'

function Field({ label, children }) {
  // Sub-headings 18 px, semibold (user, 2026-12-04).
  return <div><h3 className="text-lead font-semibold text-primary">{label}</h3><div className="text-body text-ink">{children}</div></div>
}

export function ProblemBreakdown({ stage1 }) {
  if (!stage1 || typeof stage1 !== 'object') return null
  const who = stage1.who && typeof stage1.who === 'object' ? stage1.who : {}
  const whyHow = stage1.whyHow && typeof stage1.whyHow === 'object' ? stage1.whyHow : {}
  const whys = Array.isArray(whyHow.fiveWhys) ? whyHow.fiveWhys : (Array.isArray(stage1.fiveWhys) ? stage1.fiveWhys : [])
  const root = whyHow.rootCause ?? stage1.rootCause ?? null
  const evidence = Array.isArray(stage1.evidence) ? stage1.evidence.filter(Boolean) : []
  return (
    <div className="flex flex-col gap-8">
      {stage1.what && <Field label="What is broken">{stage1.what}</Field>}
      <div className="grid gap-4 md:grid-cols-3">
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
              <ol className="mt-1 list-decimal pl-5 text-body text-ink">{whys.map((w, i) => <li key={i}>{String(w)}</li>)}</ol>
            </>
          )}
          {root && <div className="mt-2 border-t border-line pt-2"><Field label="Root cause"><span className="font-medium">{root}</span></Field></div>}
        </div>
      )}
      {evidence.length > 0 && (
        <Field label="Evidence the model cites (its own claims, not confirmed sources)">
          <ul className="list-disc pl-5">
            {evidence.map((e, i) => <li key={i}>{typeof e === 'string' ? e : e.claim}{typeof e === 'object' && e.source ? <span className="text-caption font-normal"> ({e.source})</span> : null}</li>)}
          </ul>
        </Field>
      )}
    </div>
  )
}

export default function ProblemFraming({ s }) {
  const { item } = s
  const has = item.stage1 != null
  const framing = s.running && s.runningStage === 'stage1'
  const busy = s.running || item.status === 'running' || !!s.generating
  const ready = !!String(item.problemStatement ?? '').trim()

  const actions = framing
    ? <Button pzId="define.framing.stop" variant="secondary" size="sm" icon={Square} onClick={s.cancelRun}>Stop</Button>
    : (
      <Button pzId="define.framing.run" variant="secondary" size="sm" icon={has ? RotateCcw : PointIcon} disabled={busy || !ready}
        title={ready ? undefined : 'Write the problem statement first.'} onClick={() => s.run({ only: ['stage1'] })}>
        {has ? 'Reframe' : 'Frame the problem'}
      </Button>
    )

  return (
    <Section id="define-framing" title="Problem statement and framing" icon={FileText} actions={actions}>
      <div className="flex flex-col gap-3" data-pz-id="define.framing" data-pz-review-target="stage1">
        {framing ? <Generating label="Framing the problem: what is broken, for whom, and why…" />
          : has ? (
            <div className="flex flex-col gap-2">
              <OriginChip origin={originOf(item, 'stage1')} />
              <AIContent origin={originOf(item, 'stage1')}><ProblemBreakdown stage1={item.stage1} /></AIContent>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-1 rounded-md border border-dashed border-ink-muted p-4">
              <p className="text-body text-ink">Not framed yet. Frame the problem now, or the analysis does it as its first stage.</p>
              <p className="text-caption font-normal text-ink-soft">Expected: {STAGE_EXPECTED.stage1}</p>
            </div>
          )}
      </div>
    </Section>
  )
}
