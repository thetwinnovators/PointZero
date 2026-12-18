// src/pointzero/views/project/StageInvite.jsx — invite someone to one stage
// (user, 2026-12-09, project stages mockup). They can open the whole project
// and are listed on this stage's card. Simulated like Share: nobody is emailed.

import { useState } from 'react'
import { UserPlus, X, Plus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { OWNER, ROLES, roleLabel, inStage, inviteToStage, addToStage, removeFromStage } from '../../core/team.js'
import { STAGE_KEYS } from '../../core/stages.js'
import { recordTeam } from '../../core/teamActivity.js'
import { showToast } from '../../ui/toastStore.js'
import { Avatar, MemberName } from '../team/TeamBar.jsx'

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r.id, label: r.label }))

export default function StageInvite({ stage, projectId, members, onSave, onClose }) {
  const [who, setWho] = useState('')
  const [role, setRole] = useState('view')
  const [error, setError] = useState('')
  const open = !!stage
  if (!open) return null
  const here = members.filter((m) => inStage(m, stage.key))
  const others = members.filter((m) => !inStage(m, stage.key))
  const said = (title, body) => showToast({ severity: 'success', title, body, durationMs: 4000 })

  function add(input) {
    const r = inviteToStage(members, input, role, stage.key)
    if (r.error) { setError(r.error); return }
    onSave(r.members)
    recordTeam(projectId, { actor: 'you', title: `Invited ${r.member.name} to ${stage.label}`, body: `${roleLabel(r.member.role)}. Simulated: nobody was emailed.`, where: stage.label })
    setWho('')
    setError('')
    said(`${r.member.name} is on ${stage.label}`, 'They can open the whole project. Simulated: nobody was emailed.')
  }
  function addExisting(m) {
    onSave(addToStage(members, m.id, stage.key))
    said(`${m.name} is on ${stage.label}`, 'Listed on its card from now on.')
  }
  function takeOff(m) {
    onSave(removeFromStage(members, m.id, stage.key, STAGE_KEYS))
    said(`${m.name} is off ${stage.label}`, 'They are still on the project.')
  }

  return (
    <Dialog open={open} onClose={onClose} pzId="stage.invite" width="max-w-[720px]" title={`Invite to ${stage.label}`}
      description="They can open the whole project and are listed on this stage's card. A simulation: nobody is emailed."
      close={<Button pzId="stage.invite.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />}
      // Invite is the footer's main action, for the form above (user, 2026-12-10).
      footer={<>
        <Button pzId="stage.invite.done" variant="tertiary" onClick={onClose}>Close</Button>
        <Button pzId="stage.invite.send" variant="primary" type="submit" form="stage-invite-form" icon={UserPlus} disabled={!who.trim()}>Invite</Button>
      </>}>
      <form id="stage-invite-form" className="flex flex-col gap-4 [&_label]:text-caption" onSubmit={(e) => { e.preventDefault(); add(who) }}>
        <div className="grid items-end gap-3 pg-sm:grid-cols-[1fr_11rem]">
          <TextField pzId="stage.invite.who" label="Name or email" placeholder="kel.a@example.com" value={who} error={error || undefined}
            onChange={(e) => { setWho(e.target.value); setError('') }} autoComplete="off" />
          <SelectField pzId="stage.invite.role" label="Permission" options={ROLE_OPTIONS} value={role} onChange={(e) => setRole(e.target.value)} />
        </div>
        <p className="-mt-2 text-caption font-normal text-ink-soft">{ROLES.find((r) => r.id === role)?.note}.</p>
      </form>

      <section aria-labelledby="stage-invite-here" className="mt-6 flex flex-col gap-3">
        <h3 id="stage-invite-here" className="text-body font-semibold text-heading">On {stage.label}</h3>
        <ul className="flex flex-col divide-y divide-line">
          <li className="flex items-center gap-3 py-2 text-body text-ink">
            <Avatar member={OWNER} size="sm" />
            <span className="flex-1">{OWNER.name} <span className="text-caption text-ink-soft">Owner, on every stage</span></span>
          </li>
          {here.map((m) => (
            <li key={m.id} className="flex items-center gap-3 py-2 text-body text-ink">
              <Avatar member={m} size="sm" />
              <span className="flex flex-1 flex-col">
                <MemberName member={m} />
                <span className="text-caption text-ink-soft">{roleLabel(m.role)}{Array.isArray(m.stages) ? '' : ', invited to the whole project'}</span>
              </span>
              <Button pzId="stage.invite.remove" data-pz-entity-id={m.id} variant="tertiary" size="sm" icon={X} onClick={() => takeOff(m)}
                aria-label={`Take ${m.name} off ${stage.label}`}>Take off this stage</Button>
            </li>
          ))}
        </ul>
      </section>

      {others.length > 0 && (
        <section aria-labelledby="stage-invite-others" className="mt-6 flex flex-col gap-3">
          <h3 id="stage-invite-others" className="text-body font-semibold text-heading">On the project, not on this stage</h3>
          <ul className="flex flex-col divide-y divide-line">
            {others.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2 text-body text-ink">
                <Avatar member={m} size="sm" />
                <span className="flex flex-1 flex-col"><MemberName member={m} /><span className="text-caption text-ink-soft">{roleLabel(m.role)}</span></span>
                <Button pzId="stage.invite.add" data-pz-entity-id={m.id} variant="secondary" size="sm" icon={Plus} onClick={() => addExisting(m)}
                  aria-label={`Add ${m.name} to ${stage.label}`}>Add to this stage</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  )
}
