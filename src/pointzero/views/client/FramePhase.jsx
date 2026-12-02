// src/pointzero/views/client/FramePhase.jsx — phase 1 of Understand a client
// (Client Discovery update §3.1, CD-3, CD-14): the intake form, where each
// fact came from, Anonymize, and files; the known/unknown tracker in the
// right-hand column (the same column Analyse and Decide use, PZ-UX-012).
//
// Typing saves 600 ms after you stop. A filled field is Assumed until you say
// it came from the client or a public source; an empty one is Unknown.

import { useEffect, useState } from 'react'
import { TextArea, TextField, Checkbox } from '../../design/components/Field.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { Section } from '../sprint/parts.jsx'
import AttachmentsPanel from '../sprint/AttachmentsPanel.jsx'
import { attachmentInfo } from '../../core/api.js'
import { markYou } from '../../core/provenance.js'
import {
  INTAKE_GROUPS, INTAKE_FIELDS, basisOf, clientProjectTitle, DEFAULT_ALIAS,
} from '../../core/clientDiscovery.js'
import KnownTracker from './KnownTracker.jsx'
import BasisBadge from './BasisBadge.jsx'
import { focusIntake } from './focusIntake.js'

const BASIS_OPTIONS = [
  { value: 'known-client', label: 'From the client' },
  { value: 'known-public', label: 'Public source' },
  { value: 'assumed', label: 'Assumed' },
]

const now = () => new Date().toISOString()

export default function FramePhase({ s }) {
  const { item } = s
  const profile = item.clientProfile ?? {}
  const ku = item.knownUnknown ?? {}
  const anon = item.anonymize ?? { enabled: false, alias: '' }
  const [remote, setRemote] = useState(false)
  useEffect(() => { attachmentInfo().then((i) => setRemote(!!i?.ollamaRemote)).catch(() => {}) }, [])

  const setValue = (key, value) => s.editField('clientProfile', { ...(s.latest.current.clientProfile ?? {}), [key]: value })
  const setState = (key, patch) => {
    const cur = s.latest.current.knownUnknown ?? {}
    s.save({ ...s.latest.current, knownUnknown: { ...cur, [key]: { ...(cur[key] ?? {}), ...patch } }, updatedAt: now() })
  }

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
    if (key === 'clientName' || key === 'problemYours') {
      const proposed = clientProjectTitle({ clientName: p.clientName ?? '', problem: next.problemStatement }, base.anonymize)
      if (proposed !== base.title) next = { ...next, title: proposed }
    }
    if (next !== base) s.save({ ...next, updatedAt: now() })
  }

  const setAnon = (patch) => {
    const base = s.latest.current
    const a = { ...(base.anonymize ?? { enabled: false, alias: '' }), ...patch }
    const title = clientProjectTitle({ clientName: base.clientProfile?.clientName ?? '', problem: base.problemStatement }, a)
    s.save({ ...base, anonymize: a, title, updatedAt: now() })
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-5 lg:order-1">
        <div className="flex flex-col gap-1">
          <h2 className="text-h2 text-ink">Frame</h2>
          <p className="text-body text-ink">Say what you know about the client and the problem, and where each fact came from. Leave out what you don&apos;t know: the tracker shows what is most worth finding out.</p>
        </div>

        {INTAKE_GROUPS.map((g) => (
          <Section key={g.key} id={`frame-${g.key}`} title={g.title}>
            <div className="flex flex-col gap-5">
              {INTAKE_FIELDS.filter((f) => f.group === g.key).map((f) => {
                const value = profile[f.key] ?? ''
                const state = basisOf(item, f.key)
                const Input = f.multiline ? TextArea : TextField
                const empty = !value.trim()
                return (
                  <div key={f.key} className="flex flex-col gap-2">
                    <Input
                      pzId="frame.intake.field"
                      data-pz-entity-id={f.key}
                      label={f.label}
                      required={!!f.required}
                      rows={f.multiline ? 3 : undefined}
                      value={value}
                      placeholder={`Example: ${f.example}`}
                      hint={f.required ? `Needed: ${f.required}` : f.hint}
                      error={f.required && empty ? 'Describe the problem: PointZero needs it for every hypothesis.' : undefined}
                      onChange={(e) => setValue(f.key, e.target.value)}
                      onBlur={() => settle(f.key)}
                      className={f.multiline ? 'resize-y' : ''}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {empty ? (
                        <BasisBadge state="unknown" />
                      ) : (
                        <>
                          <span className="text-caption font-normal text-ink" id={`basis-${f.key}`}>Where it came from:</span>
                          <Segmented
                            pzId="frame.intake.basis"
                            label={`Where "${f.label}" came from`}
                            value={state}
                            options={BASIS_OPTIONS}
                            onChange={(v) => setState(f.key, { state: v })}
                          />
                        </>
                      )}
                    </div>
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
                <div className="flex flex-col gap-3 border-t border-line pt-4">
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
                    <p role="note" className="rounded-md border border-park-accent bg-provisional-tint px-3 py-2 text-caption font-normal text-ink">
                      Your model server is on another computer, so what you type here is sent there to be analysed.{anon.enabled ? ' The client’s name is replaced before anything is sent.' : ' Turn on Anonymize to keep the client’s name out of it.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </Section>
        ))}

        <AttachmentsPanel s={s} />
      </div>

      <aside aria-label="What you know" className="flex flex-col gap-4 lg:sticky lg:top-[var(--pz-sprint-top)] lg:order-2">
        <KnownTracker item={item} onFind={focusIntake} />
      </aside>
    </div>
  )
}
