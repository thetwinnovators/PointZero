// src/pointzero/views/client/FramePhase.jsx — phase 1 of Understand a client
// (Client Discovery update §3.1, CD-3, CD-14): the intake form, where each
// fact came from, Anonymize, and files; the known/unknown tracker in the
// right-hand column (the same column Analyse and Decide use, PZ-UX-012).
//
// Typing saves 600 ms after you stop. A filled field is Assumed until you say
// it came from the client or a public source; an empty one is Unknown.

import { PointIcon } from '../../design/components/Logo.jsx'
import { useEffect, useRef, useState } from 'react'
import { FileText, Square, Building2, Target, Flag, Users } from 'lucide-react'

// An icon on each Define group's header (user, 2026-12-09: "Add iconography").
const GROUP_ICON = { client: Building2, problem: Target, goals: Flag, context: Users }
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Button from '../../design/components/Button.jsx'
import { Card } from '../../design/components/Misc.jsx'
import { Generating } from '../../design/components/Generating.jsx'
import { showToast, dismissToast } from '../../ui/toastStore.js'
import { guessableFields, isGuess } from '../../core/intakeGuess.js'
import { guessIntake } from './guessIntake.js'
import { fillFromBrief } from './fillFromBrief.js'
import { takeBriefProblem } from '../../core/briefFill.js'
import { TextArea, TextField, Checkbox } from '../../design/components/Field.jsx'
import { Section } from '../sprint/parts.jsx'
import FilesPage from '../sprint/FilesPage.jsx'
import { agentRun, undoFor } from '../sprint/agentUndoStore.js'
import { showsFiles } from '../sprint/filesTab.js'
import { attachmentInfo } from '../../core/api.js'
import { markYou } from '../../core/provenance.js'
import {
  INTAKE_GROUPS, INTAKE_FIELDS, basisOf, canBeUnavailable, clientProjectTitle, DEFAULT_ALIAS, maskClient, isNonAnswer,
} from '../../core/clientDiscovery.js'
import { SourcePicker, SourceLine } from './SourcePicker.jsx'
import ConflictCard, { ConflictPill } from './ConflictCard.jsx'
import { factConflict } from '../../core/conflicts.js'
import KnownTracker from './KnownTracker.jsx'
import ClientResearch from './ClientResearch.jsx'
import BasisBadge from './BasisBadge.jsx'
import { focusIntake } from './focusIntake.js'
import { SectionLook } from '../sprint/sectionLook.js'
import PhaseHeader from '../sprint/PhaseHeader.jsx'

const now = () => new Date().toISOString()

/** A name you typed or chose from a suggestion: Define does not replace it. */
const ownName = (item) => item?.titleSource === 'user' || item?.titleSource === 'suggested'

export default function FramePhase({ s }) {
  const [params, setParams] = useSearchParams()
  const { item } = s
  const profile = item.clientProfile ?? {}
  const ku = item.knownUnknown ?? {}
  const anon = item.anonymize ?? { enabled: false, alias: '' }
  const [remote, setRemote] = useState(false)
  const [guessing, setGuessing] = useState(false)
  // Fill from the brief (user, 2026-12-04): the brief's problem statement waits here for Use it or Keep mine.
  const [filling, setFilling] = useState(false)
  const [offer, setOffer] = useState(null)        // { text, names }
  const abort = useRef(null)
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => { attachmentInfo().then((i) => setRemote(!!i?.ollamaRemote)).catch(() => {}) }, [])

  const setValue = (key, value) => {
    const cur = s.latest.current
    const profile = { ...(cur.clientProfile ?? {}), [key]: value }
    // Typing over the model's guess makes it yours: no later fill or guess replaces it (user, 2026-12-09).
    if (cur.knownUnknown?.[key]?.by === 'model') {
      const rest = { ...cur.knownUnknown[key] }
      delete rest.by
      delete rest.at
      return s.save({ ...cur, clientProfile: profile, knownUnknown: { ...cur.knownUnknown, [key]: rest }, updatedAt: now() })
    }
    return s.editField('clientProfile', profile)
  }
  const setState = (key, patch) => {
    const cur = s.latest.current.knownUnknown ?? {}
    // Choosing where it came from is the review: the model's mark goes.
    const rest = { ...(cur[key] ?? {}) }
    delete rest.by
    delete rest.at
    s.save({ ...s.latest.current, knownUnknown: { ...cur, [key]: { ...rest, ...patch } }, updatedAt: now() })
  }
  /** AI assumed (user, 2026-12-02) is Assumed with the model's mark; the other choices clear the mark. */
  const setBasis = (key, v) => (v === 'assumed-ai' ? setState(key, { state: 'assumed', by: 'model', at: now() }) : setState(key, { state: v }))

  /** Guess the rest (core/intakeGuess.js): the model fills the empty fields as Assumed, for you to check. */
  async function guess() {
    const ctrl = new AbortController()
    abort.current = ctrl
    setGuessing(true)
    try {
      const { result: r, entry } = await agentRun(s, 'Fields guessed by .0', () => guessIntake(s, { signal: ctrl.signal }))
      if (r.stopped) showToast({ severity: 'info', title: 'Guessing stopped', body: 'Nothing was filled in.', durationMs: 4000 })
      else if (r.problem) showToast({ severity: 'error', title: 'Nothing guessed', body: r.problem, durationMs: 9000 })
      else showToast({ severity: 'success', title: `${r.filled.length} fields guessed`, body: 'Each is marked Assumed. Check it, edit it, and say where it came from once the client confirms it.', durationMs: 8000, actions: undoFor(s, entry) })
    } finally {
      setGuessing(false)
      abort.current = null
    }
  }
  const canGuess = guessableFields(item).length > 0 && !!String(profile.problemYours ?? '').trim()

  /** Fill from the brief (core/briefFill.js): the model copies the facts the client's files state, each Known (from client). */
  async function fillBrief() {
    const ctrl = new AbortController()
    abort.current = ctrl
    setFilling(true)
    setOffer(null)
    try {
      const { result: r, entry } = await agentRun(s, 'Filled from the brief by .0', () => fillFromBrief(s, { signal: ctrl.signal }))
      if (r.stopped) showToast({ severity: 'info', title: 'Reading stopped', body: 'Nothing was filled in.', durationMs: 4000 })
      else if (r.problem) showToast({ severity: 'error', title: 'Nothing filled from the brief', body: r.problem, durationMs: 9000,
        // No readable file: the way forward is the uploader on this page; otherwise the read can be tried again.
        actions: [r.noFile
          ? { label: 'Go to Upload documents', onClick: (id) => { dismissToast(id); setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.set('part', 'files'); return n }) } }
          : { label: 'Try again', onClick: (id) => { dismissToast(id); fillBrief() } }] })
      else {
        if (r.offer) setOffer({ text: r.offer, names: r.names })
        if (r.flagged?.length) showToast({ severity: 'warning', title: `${r.flagged.length} ${r.flagged.length === 1 ? 'fact is' : 'facts are'} in conflict`,
          body: 'The files give different values. Each is flagged on its field with both quotes, and left out of the analysis until you resolve it.', durationMs: 10000 })
        if (r.filled.length || r.offer) showToast({ severity: 'success', title: r.filled.length ? `${r.filled.length} ${r.filled.length === 1 ? 'field' : 'fields'} filled from the brief` : 'The brief has a problem statement for you',
          body: `Marked From client, with ${r.names.length === 1 ? 'the file' : 'the files'} as the source. Check each against the brief.${r.offer ? ' Its problem statement is shown at the top of Define.' : ''}`, durationMs: 8000, actions: undoFor(s, entry) })
      }
      return r
    } finally {
      setFilling(false)
      abort.current = null
    }
  }

  // Do it for me on the home page (user, 2026-12-02) arrives here asking for a guess, once.
  const location = useLocation()
  const navigate = useNavigate()
  const asked = useRef(false)
  useEffect(() => {
    const want = location.state ?? {}
    if (asked.current || !(want.guessIntake || want.fillFromBrief)) return
    asked.current = true
    navigate(location.pathname + location.search, { replace: true, state: null })
    // Files uploaded on the start (user, 2026-12-04) are read first; a guess then fills only what they left empty.
    setTimeout(async () => { // after the first paint; not cleared, so StrictMode cannot cancel it
      if (want.fillFromBrief) await fillBrief()
      if (want.guessIntake && guessableFields(s.latest.current).length > 0) await guess()
    }, 0)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * After a field loses focus: keep the problem statement in step with "the
   * problem, in your words", and the title with the client's name while the
   * title is still the one PointZero proposed.
   */
  function settle(key) {
    const base = s.latest.current
    const p = base.clientProfile ?? {}
    let next = base
    if (key === 'problemYours' && (p.problemYours ?? '').trim() && p.problemYours.trim() !== base.problemStatement) {
      next = markYou({ ...next, problemStatement: p.problemYours.trim() }, 'problemStatement')
    }
    // A proposed name follows the intake; a name you typed (or chose) is never replaced (usability test, 2026-12-03).
    if ((key === 'clientName' || key === 'problemYours' || key === 'industry') && !ownName(base)) {
      const proposed = clientProjectTitle({ clientName: p.clientName ?? '', problem: next.problemStatement, industry: p.industry ?? '' }, base.anonymize)
      if (proposed !== base.title) next = { ...next, title: proposed }
    }
    if (next !== base) s.save({ ...next, updatedAt: now() })
  }

  const setAnon = (patch) => {
    const base = s.latest.current
    const a = { ...(base.anonymize ?? { enabled: false, alias: '' }), ...patch }
    // Your own name stays, with the client's name masked in it when Anonymize goes on.
    const title = ownName(base)
      ? (a.enabled ? maskClient(base.title, { ...base, anonymize: a }) : base.title)
      : clientProjectTitle({ clientName: base.clientProfile?.clientName ?? '', problem: base.problemStatement, industry: base.clientProfile?.industry ?? '' }, a)
    s.save({ ...base, anonymize: a, title, updatedAt: now() })
  }

  // "Turn on Anonymize" in the Share panel lands on the checkbox (user, 2026-12-20).
  const wantsAnon = params.get('focus') === 'anonymize'
  useEffect(() => {
    if (!wantsAnon) return
    const box = document.querySelector('[data-pz-id="frame.anonymize"]')
    if (!box) return // Not on the Define part yet: keep the request.
    box.scrollIntoView?.({ block: 'center' })
    box.focus?.()
    setParams((cur) => { const n = new URLSearchParams(cur); n.delete('focus'); return n }, { replace: true })
  }, [wantsAnon]) // eslint-disable-line react-hooks/exhaustive-deps

  // Upload documents is its own sub-tab (user, 2026-12-09).
  if (showsFiles(params)) return <FilesPage s={s} />

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {/* The header spans both columns, so the .0 button is at the page's top right (user, 2026-12-09). */}
      {/* .0's buttons on the right, as on every phase (user, 2026-12-08). */}
      <PhaseHeader title="Define"
        description="Say what you know about the client and the problem, and where each fact came from. Leave out what you don't know: the tracker shows what is most worth finding out."
        note={`Fill from the brief reads the client's files in Upload documents that .0 may read, and copies only what they say. ${canGuess ? 'Guess the rest: the model fills the empty fields with its best guess, each marked Assumed for you to check. Your own entries are left alone.' : 'Nothing left to guess: every field the model may fill has something in it.'}`}
        actions={<>
          <Button pzId="frame.fill-brief" variant="agent" icon={FileText} onClick={fillBrief} disabled={filling || guessing}>Fill from the brief</Button>
          <Button pzId="frame.guess" variant="agent" icon={PointIcon} onClick={guess} disabled={guessing || filling || !canGuess}>Guess the rest</Button>
        </>} />
    <div className="grid items-start gap-8 pg-lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-8 pg-lg:order-1">

        {filling && (
          <Generating label="Reading the brief…"
            action={<Button pzId="frame.fill-brief.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>} />
        )}

        {offer && (
          <Card radius="md" data-pz-id="frame.brief-problem" role="region" aria-label="The problem, as the brief describes it" className="flex flex-col gap-3 px-4 py-4">
            <p className="text-body font-semibold text-heading">The problem, as the brief describes it</p>
            <p className="max-w-[80ch] text-body text-ink">{offer.text}</p>
            <p className="text-caption font-normal text-ink-soft">From {offer.names.join(', ')}. Use it as the problem in your words, or keep yours.</p>
            <div className="flex flex-wrap gap-2">
              <Button pzId="frame.brief-problem.use" variant="primary" size="inner" onClick={() => { s.save(takeBriefProblem(s.latest.current, offer.text, offer.names)); setOffer(null) }}>Use it</Button>
              <Button pzId="frame.brief-problem.keep" variant="tertiary" size="inner" onClick={() => setOffer(null)}>Keep mine</Button>
            </div>
          </Card>
        )}

        {guessing && (
          <Generating label="Guessing the empty fields…"
            action={<Button pzId="frame.guess.stop" variant="secondary" size="sm" icon={Square} onClick={() => abort.current?.abort()}>Stop</Button>} />
        )}

        {/* Each section in its own container, the panel design (user, 2026-12-06). */}
        <SectionLook.Provider value="panel">
        {INTAKE_GROUPS.map((g) => (
          <Section key={g.key} id={`frame-${g.key}`} title={g.title} icon={GROUP_ICON[g.key]}>
            {/* Two columns from medium screens up (user, 2026-12-07: "2 column design";
                was three on wide), one on narrow; long answers and notes take the full row. */}
            <div className="grid grid-cols-1 items-start gap-x-8 gap-y-6 pg-md:grid-cols-2">
              {INTAKE_FIELDS.some((f) => f.group === g.key && isGuess(item, f.key)) && (
                <p data-pz-id="frame.intake.guessed" role="note" className="col-span-full flex items-start gap-2 rounded-md border border-copilot bg-copilot-tint px-3 py-2 text-body text-ink">
                  <PointIcon size={16} className="mt-1 shrink-0 text-primary" />
                  <span>Fields marked AI assumed were guessed by the model. Check each one with the client, then say where it came from.</span>
                </p>
              )}
              {INTAKE_FIELDS.filter((f) => f.group === g.key).map((f) => {
                const value = profile[f.key] ?? ''
                const state = basisOf(item, f.key)
                const Input = f.multiline ? TextArea : TextField
                const empty = !value.trim()
                const missing = !empty && isNonAnswer(value)
                const stored = ku[f.key]?.state
                const cannot = state === 'unavailable'
                // Can't find out shows only while there is no answer (core/clientDiscovery.js basisOf).
                const chosen = cannot ? 'unavailable' : isGuess(item, f.key) ? 'assumed-ai' : (stored && stored !== 'unknown' && stored !== 'unavailable' ? stored : 'assumed')
                // Two sources disagree: flagged on the field, both sides shown, nothing chosen for you (core/conflicts.js).
                const clash = factConflict(item, f.key)
                return (
                  <div key={f.key} className={`flex min-w-0 flex-col gap-2 ${f.multiline || clash ? 'col-span-full' : ''}`}>
                    <Input
                      pzId="frame.intake.field"
                      data-pz-entity-id={f.key}
                      label={f.label}
                      // Where it came from: one chip beside the label (UX review X1, user 2026-12-08).
                      // An empty fact keeps a chip too, so it can be marked Can't find out (user, 2026-12-08).
                      aside={clash
                        ? <ConflictPill />
                        : empty && f.required
                        ? <BasisBadge state="unknown" short />
                        : <SourcePicker pzId="frame.intake.basis" fieldLabel={f.label} value={chosen} unknown={(empty || missing) && !cannot} allowUnavailable={canBeUnavailable(f.key)} onChange={(v) => setBasis(f.key, v)} />}
                      required={!!f.required}
                      rows={f.multiline ? 3 : undefined}
                      value={value}
                      aiFilled={isGuess(item, f.key)}
                      placeholder={`Example: ${f.example}`}
                      hint={f.required ? `Needed: ${f.required}` : f.hint}
                      error={f.required && empty ? 'Describe the problem: PointZero needs it for every hypothesis.' : undefined}
                      onChange={(e) => setValue(f.key, e.target.value)}
                      onBlur={() => settle(f.key)}
                      className={f.multiline ? 'resize-y' : ''}
                    />
                    {clash && <ConflictCard item={item} conflict={clash} save={(next) => s.save({ ...next, updatedAt: now() })} />}
                    {cannot && (
                      <p data-pz-id="frame.intake.unavailable" data-pz-entity-id={f.key} className="text-caption font-normal text-ink-soft">Marked Can&apos;t find out. PointZero leaves it out of what you know and stops suggesting it. If you learn it, write it here and say where it came from.</p>
                    )}
                    {missing && !cannot && (
                      <p data-pz-id="frame.intake.missing" data-pz-entity-id={f.key} className="text-caption font-normal text-ink-soft">This only says the answer is missing, so it counts as Unknown. Ask the client.</p>
                    )}
                    {!empty && !missing && state === 'known-client' && ku[f.key]?.source && (
                      <SourceLine pzId="frame.intake.brief-source" entityId={f.key} source={ku[f.key].source} />
                    )}
                    {!empty && state === 'known-public' && (
                      <TextField
                        pzId="frame.intake.source"
                        data-pz-entity-id={f.key}
                        label="Source"
                        value={ku[f.key]?.source ?? ''}
                        placeholder="Example: Company website, About page, read 2 December 2026"
                        hint="Where you read it, and when, so it can be checked later."
                        onChange={(e) => s.editField('knownUnknown', { ...(s.latest.current.knownUnknown ?? {}), [f.key]: { ...(s.latest.current.knownUnknown?.[f.key] ?? {}), state: 'known-public', source: e.target.value } })}
                      />
                    )}
                  </div>
                )
              })}

              {g.key === 'client' && (
                <div className="col-span-full flex flex-col gap-3 border-t border-line pt-4">
                  <Checkbox
                    pzId="frame.anonymize"
                    label="Anonymize client"
                    description="Replace the client's name in prompts, the title, reports and file names. It stays on this computer either way."
                    checked={!!anon.enabled}
                    onChange={(e) => setAnon({ enabled: e.target.checked })}
                  />
                  {anon.enabled && (
                    <TextField
                      pzId="frame.alias"
                      label="Call them"
                      value={anon.alias ?? ''}
                      placeholder={DEFAULT_ALIAS}
                      hint={`Used instead of the name. Empty means "${DEFAULT_ALIAS}".`}
                      maxLength={60}
                      onChange={(e) => s.editField('anonymize', { ...anon, alias: e.target.value })}
                      onBlur={() => setAnon({})}
                    />
                  )}
                  {remote && (
                    <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink-soft">
                      Your model server is on another computer, so what you type here is sent there to be analysed.{anon.enabled ? ' The client’s name is replaced before anything is sent.' : ' Turn on Anonymize to keep the client’s name out of it.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Section>
        ))}

        <ClientResearch s={s} />
        </SectionLook.Provider>
      </div>

      <aside aria-label="What you know" className="flex flex-col gap-4 pg-lg:sticky pg-lg:top-[var(--pz-sprint-top)] pg-lg:order-2">
        <KnownTracker item={item} onFind={focusIntake} />
      </aside>
    </div>
    </div>
  )
}
