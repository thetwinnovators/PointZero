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
import { useContext } from 'react'
import { Section } from './parts.jsx'
import { SectionLook } from './sectionLook.js'
import { TrayCard } from '../../design/components/TrayPanel.jsx'

function Field({ label, children, big = false }) {
  // Sub-headings 18 px, semibold (user, 2026-12-04); on cards, card headings (user, 2026-12-06).
  if (big) return <div className="flex flex-col gap-2"><h3 className="text-h2 text-title">{label}</h3><div className="text-body text-ink/80">{children}</div></div>

  return <div><h3 className="text-lead font-semibold text-primary">{label}</h3><div className="text-body text-ink">{children}</div></div>
}

/** A subheader on a card: medium, with its body at 80% (user, 2026-12-06). */
const Sub = ({ label, children }) => <div className="flex flex-col gap-1.5"><h4 className="text-lead text-heading">{label}</h4><div className="text-body text-ink/80">{children}</div></div>

/** The five whys' note: who they are for (user, 2026-12-06). */
const WHYS_FOR = 'For your team, not the target users: the questions to ask yourselves, each one a level below the last, down to the root cause. Check the answers with the people who run the process.'

export function ProblemBreakdown({ stage1, cards = false }) {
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
            <div className="grid gap-6 md:grid-cols-3">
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
          <TrayCard className="xl:col-span-2">
            <Field big label="Evidence the model cites (its own claims, not confirmed sources)">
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
              <p className="text-caption font-normal text-ink-soft">{WHYS_FOR}</p>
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
  const panel = useContext(SectionLook) === 'panel'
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

  // On a panel: the AI pill and Reframe on the header, the framing as cards (user, 2026-12-06).
  if (panel) {
    return (
      <Section id="define-framing" title="Problem statement and framing" actions={<>{has && !framing && <OriginChip origin={originOf(item, 'stage1')} />}{actions}</>} cards>
        <div className="flex flex-col gap-2.5" data-pz-id="define.framing" data-pz-review-target="stage1">
          {framing ? <TrayCard><Generating label="Framing the problem: what is broken, for whom, and why…" /></TrayCard>
            : has ? (
              // Two columns on wide screens (user, 2026-12-06); the evidence spans both.
              <AIContent origin={originOf(item, 'stage1')} className="grid grid-cols-1 items-stretch gap-3 xl:grid-cols-2"><ProblemBreakdown stage1={item.stage1} cards /></AIContent>
            ) : (
              <TrayCard className="gap-1">
                <p className="text-body text-ink">Not framed yet. Frame the problem now, or the analysis does it as its first stage.</p>
                <p className="text-caption font-normal text-ink-soft">Expected: {STAGE_EXPECTED.stage1}</p>
              </TrayCard>
            )}
        </div>
      </Section>
    )
  }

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
