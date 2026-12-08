// src/pointzero/views/sprint/Handoff.jsx — "Build it" on the Build page (user,
// 2026-12-02): the implementation prompts for Claude Code or any other coding
// tool, or the complete PRD. Both are written by code from the record
// (core/handoff.js, core/prd.js); nothing here calls the model.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Hammer, ListChecks, BookOpen, Clipboard, Check, FileDown, ArrowRight, Play, ChevronDown, ChevronRight, Circle } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { SelectField } from '../../design/components/Field.jsx'
import { Section } from './parts.jsx'
import { implementationPrompts, promptsMarkdown, TOOLS } from '../../core/handoff.js'
import { buildPrdMarkdown, PRD_MIN_SCORE } from '../../core/prd.js'
import { itemVerdict, stageStates, PHASE_LABELS } from '../../core/sprintFlow.js'
import { fileName, saveBlob } from './downloads.js'
import { showToast } from '../../ui/toastStore.js'

const VIEWS = [
  { value: 'prompts', label: 'Launch readiness tasks', icon: ListChecks },
  { value: 'prd', label: 'Complete PRD', icon: BookOpen },
]

/** Copy text; says so for a moment, or explains when the browser blocks it. */
function useCopy() {
  const [copied, setCopied] = useState(null)
  const copy = async (key, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied((k) => (k === key ? null : k)), 1500) } catch {
      showToast({ severity: 'info', title: 'The browser blocked copying', body: 'Use Download instead.' })
    }
  }
  return [copied, copy]
}

/** Opens another phase of this project, as the phase tabs do. */
function useGo() {
  const [, setParams] = useSearchParams()
  return (phase) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', phase); n.delete('view'); n.delete('item'); return n })
}

function Prompts({ s }) {
  const { item } = s
  const go = useGo()
  const [tool, setTool] = useState('claude-code')
  const [copied, copy] = useCopy()
  const [open, setOpen] = useState(() => new Set(['brief']))
  const r = implementationPrompts(item, { tool, verdict: itemVerdict(item)?.verdict ?? null })
  if (!r.ok) {
    // No solution concept: stage 3 makes it (user, 2026-12-08: never a dead end).
    const st3 = stageStates(item).find((x) => x.key === 'stage3')
    return (
      <div className="flex max-w-[80ch] flex-col gap-3">
        <p className="text-body text-ink" data-pz-id="build.handoff.reason">{r.reason}</p>
        <div className="flex flex-wrap gap-2">
          {st3 && st3.state !== 'skipped' && (
            <Button pzId="build.handoff.run-stage3" variant="agent" size="sm" icon={Play} disabled={s.running || !!s.generating}
              onClick={() => { go('analyse'); s.run({ only: ['stage3'] }) }}>Run stage 3</Button>
          )}
          <Button pzId="build.handoff.analyse" variant="secondary" size="sm" iconRight={ArrowRight} onClick={() => go('analyse')}>Go to Analyze</Button>
        </div>
      </div>
    )
  }
  const download = () => saveBlob(new Blob([promptsMarkdown(r)], { type: 'text/markdown' }), `${fileName(item)}-launch-readiness.md`)
  const allOpen = r.prompts.every((p) => open.has(p.id))
  const toggle = (id) => setOpen((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n })

  // The tasks first, each opening to its purpose, its subtasks and then the AI
  // prompt that builds it (user, 2026-12-08); all of it downloads as one .md.
  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[80ch] text-body text-ink">
        Do these in order. Open a task to see why it matters, its subtasks, and the AI prompt to paste into {r.tool.label}; check each result before the next.
        The first saves a brief as <code>{r.tool.file}</code>, which the tool reads before every task.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField pzId="build.handoff.tool" label="Coding tool" value={tool} onChange={(e) => setTool(e.target.value)}
          options={TOOLS.map((t) => ({ value: t.value, label: t.label }))} className="w-64" />
        <Button pzId="build.handoff.download" variant="secondary" size="sm" icon={FileDown} onClick={download} className="mb-0.5">Download .md ({r.prompts.length} tasks)</Button>
        <Button pzId="build.handoff.open-all" variant="tertiary" size="sm" onClick={() => setOpen(allOpen ? new Set() : new Set(r.prompts.map((p) => p.id)))} className="mb-0.5">
          {allOpen ? 'Close all' : 'Open all'}
        </Button>
      </div>
      <ol className="flex flex-col gap-3" aria-label="Launch readiness tasks">
        {r.prompts.map((p, i) => {
          const on = open.has(p.id)
          return (
            <li key={p.id} data-pz-id="build.handoff.prompt" data-pz-entity-id={p.id} className="flex flex-col rounded-md border border-line bg-page">
              <button type="button" data-pz-id="build.handoff.task" data-pz-entity-id={p.id} aria-expanded={on} aria-controls={`task-${p.id}`} onClick={() => toggle(p.id)}
                className="flex w-full items-start gap-3 px-4 py-4 text-left hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                <span className="pt-0.5 font-data text-caption font-normal text-ink-soft" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-body font-semibold text-primary">{p.title}</span>
                  <span className="text-caption font-normal text-ink-soft">{p.purpose}</span>
                </span>
                <span className="shrink-0 pt-0.5 text-caption font-normal text-ink-soft">{p.subtasks.length} {p.subtasks.length === 1 ? 'subtask' : 'subtasks'}</span>
                {on ? <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-soft" /> : <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-soft" />}
              </button>
              {on && (
                <div id={`task-${p.id}`} className="flex flex-col gap-5 border-t border-line px-4 pt-4 pb-5 sm:pl-12">
                  <div className="flex flex-col gap-1">
                    <h4 className="text-body font-semibold text-heading">Purpose</h4>
                    <p className="max-w-[80ch] text-body text-ink">{p.why}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <h4 className="text-body font-semibold text-heading">Subtasks</h4>
                    <ul className="flex flex-col gap-1.5">
                      {p.subtasks.map((x) => (
                        <li key={x} className="flex items-start gap-2 text-body text-ink"><Circle size={14} strokeWidth={1.5} aria-hidden="true" className="mt-1 shrink-0 text-ink-soft" />{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-body font-semibold text-heading">AI prompt for {r.tool.label}</h4>
                      <Button pzId="build.handoff.copy" data-pz-entity-id={p.id} variant="tertiary" size="sm" icon={copied === p.id ? Check : Clipboard}
                        aria-label={`Copy the AI prompt for task ${i + 1}: ${p.title}`} onClick={() => copy(p.id, p.text)}>{copied === p.id ? 'Copied' : 'Copy'}</Button>
                    </div>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-sm bg-canvas px-3 py-2 font-data text-caption font-normal text-ink-soft">{p.text}</pre>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// Where each reason is resolved (user, 2026-12-08: never a dead end): the score is
// made and read in Decide; a missing solution concept comes from Analyze, stage 3.
const PRD_FIX = { not_scored: 'decide', below_threshold: 'decide', no_solution: 'analyse' }

function CompletePrd({ item }) {
  const go = useGo()
  const [copied, copy] = useCopy()
  const r = buildPrdMarkdown(item)
  if (!r.ok) {
    const fix = PRD_FIX[r.code]
    return (
      <div className="flex max-w-[80ch] flex-col gap-2" data-pz-id="build.handoff.reason">
        <p className="text-body text-ink">{r.reason}</p>
        <p className="text-caption font-normal text-ink-soft">A complete PRD is a build instruction, so it is produced only for a project that scored {PRD_MIN_SCORE} or more, the score a BUILD verdict needs. The launch readiness tasks and the PRD draft above have no such rule.</p>
        {fix && (
          <Button pzId="build.handoff.prd-fix" data-pz-entity-id={r.code} variant="secondary" size="sm" iconRight={ArrowRight} className="mt-1 self-start" onClick={() => go(fix)}>
            Go to {PHASE_LABELS[fix]}
          </Button>
        )}
      </div>
    )
  }
  const download = () => saveBlob(new Blob([r.markdown], { type: 'text/markdown' }), `${fileName(item)}-prd.md`)
  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-[80ch] text-body text-ink">
        Built only from what the project recorded: the analysis, the pain points, the scope, the assumptions and the plan, with your specification and PRD draft from this page added at the end and labelled with who wrote them. A section with nothing behind it says so.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button pzId="build.handoff.prd-download" variant="secondary" size="sm" icon={FileDown} onClick={download}>Download PRD</Button>
        <Button pzId="build.handoff.prd-copy" variant="tertiary" size="sm" icon={copied === 'prd' ? Check : Clipboard} onClick={() => copy('prd', r.markdown)}>{copied === 'prd' ? 'Copied' : 'Copy PRD'}</Button>
      </div>
      <pre data-pz-id="build.handoff.prd-preview" className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-sm border border-line bg-canvas px-4 py-3 font-data text-caption font-normal text-ink-soft">{r.markdown}</pre>
    </div>
  )
}

export default function Handoff({ s }) {
  const [view, setView] = useState('prompts')
  return (
    <Section id="build-handoff" title="Build it" icon={Hammer}
      description="Take the project into code: the launch readiness tasks, each with an AI prompt for Claude Code or any coding tool, or a complete PRD to hand to a team. Both are written by PointZero from the project, not by the model."
      actions={<Segmented pzId="build.handoff.view" label="Build it as" value={view} options={VIEWS} onChange={setView} />}>
      {view === 'prompts' ? <Prompts s={s} /> : <CompletePrd item={s.item} />}
    </Section>
  )
}
