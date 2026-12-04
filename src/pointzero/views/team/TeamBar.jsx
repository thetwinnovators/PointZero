// src/pointzero/views/team/TeamBar.jsx — the project's team, top right of the
// project header (user, 2026-12-04): an avatar for each teammate who is here,
// outlined in their cursor's colour (click to follow them), and Share, which
// opens the simulated invite panel: invite by name or email with a
// permission, change it, or remove them.

import { useRef, useState } from 'react'
import { UserPlus, X, Eye, Info, Camera } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { OWNER, ROLES, TEST_PEOPLE, roleLabel, colourOf, initials, invite, setRole, removeMember, setPhoto } from '../../core/team.js'
import { PHASE_LABELS } from '../../core/sprintFlow.js'
import { usePresence, follow, stopFollowing, dropPerson } from './presence.js'
import { showToast } from '../../ui/toastStore.js'
import { squarePhoto } from '../../ui/squarePhoto.js'
import { recordTeam } from '../../core/teamActivity.js'
import { useSession } from '../../core/session.js'

/**
 * Who is on this phase: small round avatars on its tab (user, 2026-12-04: "I
 * should see which project tab the invited user is on"). Inside the tab's
 * button, so plain marks, not buttons; the tab's name says who for screen readers.
 */
export function PhaseTeam({ members, phase }) {
  const presence = usePresence()
  const on = members.filter((m) => presence.people[m.id]?.here && presence.people[m.id]?.phase === phase)
  if (!on.length) return null
  const shown = on.slice(0, 4)
  return (
    <span data-pz-id="team.phase.avatars" className="flex shrink-0 items-center -space-x-1.5" title={`On this phase: ${on.map((m) => m.name).join(', ')}`}>
      {shown.map((m) => {
        const c = colourOf(m)
        const followed = presence.following === m.id
        return (
          <span key={m.id} aria-hidden="true" className={`inline-flex h-6 w-6 items-center justify-center overflow-hidden rounded-pill border-2 text-caption font-semibold leading-none ${c.border} ${followed ? `${c.bg} text-page` : 'bg-page text-heading'}`}>
            {m.photo ? <img src={m.photo} alt="" className="h-full w-full rounded-pill object-cover" draggable="false" /> : initials(m.name).slice(0, 1)}
          </span>
        )
      })}
      {on.length > shown.length && <span aria-hidden="true" className="pl-2 text-caption text-ink-soft">+{on.length - shown.length}</span>}
      <span className="sr-only">On this phase: {on.map((m) => m.name).join(', ')}</span>
    </span>
  )
}

/** The avatar in a teammate's row: click to give them a photo; Remove photo under it when they have one. */
function PhotoPicker({ member, onPhoto }) {
  const input = useRef(null)
  async function chosen(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { onPhoto(await squarePhoto(file)) } catch (err) { showToast({ severity: 'error', title: 'Photo not added', body: err.message, durationMs: 4000 }) }
  }
  return (
    <div className="flex flex-col items-center gap-1">
      <button type="button" data-pz-id="team.member.photo" onClick={() => input.current?.click()} aria-label={`${member.photo ? 'Change' : 'Add'} a photo for ${member.name}`} title={`${member.photo ? 'Change' : 'Add'} photo`}
        className="group relative rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        <Avatar member={member} />
        <span aria-hidden="true" className="absolute inset-0 hidden items-center justify-center rounded-pill bg-ink/60 text-page group-hover:flex group-focus-visible:flex">
          <Camera size={16} strokeWidth={2} />
        </span>
      </button>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={chosen} tabIndex={-1} aria-hidden="true" />
      {member.photo && (
        <button type="button" data-pz-id="team.member.photo.remove" onClick={() => onPhoto(null)} className="text-caption text-primary hover:underline">Remove</button>
      )}
    </div>
  )
}

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r.id, label: r.label }))

/** A square avatar with the person's initials, outlined in their colour. */
export function Avatar({ member, size = 'md', filled = false }) {
  const c = colourOf(member)
  const box = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'
  const tone = member.role === 'owner' ? 'border-ink bg-subtle text-heading' : filled ? `${c.border} ${c.bg} text-page` : `${c.border} bg-page text-heading`
  return (
    <span aria-hidden="true" className={`inline-flex ${box} shrink-0 items-center justify-center overflow-hidden rounded-pill border-2 text-caption font-semibold ${tone}`}>
      {/* A photo when they have one (user, 2026-12-04), still ringed in their colour. */}
      {member.photo ? <img src={member.photo} alt="" className="h-full w-full object-cover" draggable="false" /> : initials(member.name)}
    </span>
  )
}

export default function TeamBar({ projectId, members, onSave, myPhase }) {
  const presence = usePresence()
  const [open, setOpen] = useState(false)
  const here = members.filter((m) => presence.people[m.id]?.here)

  function toggleFollow(m) {
    if (presence.following === m.id) stopFollowing()
    else follow(m.id)
  }

  return (
    <div className="flex items-center gap-3">
      {here.length > 0 && (
        <ul aria-label="Teammates on this project" className="flex items-center -space-x-2.5">
          {here.map((m) => {
            const where = presence.people[m.id]?.phase
            const away = where && where !== myPhase
            const following = presence.following === m.id
            const label = `${following ? 'Stop following' : 'Follow'} ${m.name} (${roleLabel(m.role)}, on ${PHASE_LABELS[where] ?? 'this page'})`
            return (
              <li key={m.id} className="flex">
                <button type="button" data-pz-id="team.avatar" data-pz-entity-id={m.id} aria-pressed={following} aria-label={label} title={`${m.name} · ${roleLabel(m.role)} · on ${PHASE_LABELS[where] ?? 'this page'}${away ? ' (another phase)' : ''}. Click to ${following ? 'stop following' : 'follow'}.`}
                  onClick={() => toggleFollow(m)}
                  className={`relative rounded-pill ring-2 ring-page transition-transform duration-150 ease-out-soft hover:z-10 hover:-translate-y-0.5 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${away ? '[&>span]:border-dashed' : ''}`}>
                  <Avatar member={m} filled={following} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <Button pzId="team.share.open" variant="secondary" size="sm" icon={UserPlus} onClick={() => setOpen(true)}>
        Share{members.length ? ` (${members.length})` : ''}
      </Button>
      <TeamPanel open={open} onClose={() => setOpen(false)} projectId={projectId} members={members} onSave={onSave} presence={presence} />
    </div>
  )
}

function TeamPanel({ open, onClose, projectId, members, onSave, presence }) {
  const session = useSession()
  const [who, setWho] = useState('')
  const [role, setRoleChoice] = useState('view')
  const [error, setError] = useState('')

  function add(input) {
    const r = invite(members, input, role)
    if (r.error) { setError(r.error); return }
    onSave(r.members)
    recordTeam(projectId, { actor: 'you', title: `Invited ${r.member.name}`, body: `${roleLabel(r.member.role)}. Simulated: nobody was emailed.`, where: 'Share' })
    setWho('')
    setError('')
    showToast({ severity: 'success', title: `${r.member.name} invited`, body: `${roleLabel(r.member.role)}. Simulated: nobody was emailed.`, durationMs: 4000 })
  }
  function remove(m) {
    dropPerson(m.id)
    onSave(removeMember(members, m.id))
    recordTeam(projectId, { actor: 'you', title: `Removed ${m.name}`, body: 'They no longer have access to this project.', where: 'Share' })
    showToast({ severity: 'success', title: `${m.name} removed`, body: 'They no longer have access to this project.', durationMs: 4000 })
  }

  const untried = TEST_PEOPLE.filter((p) => !members.some((m) => m.email === p.email))

  return (
    <Dialog open={open} onClose={onClose} pzId="team.panel" width="max-w-[640px]" title="Share this project"
      close={<Button pzId="team.panel.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />}>
      <p className="flex items-start gap-2 rounded-md bg-primary-tint px-4 py-3 text-caption font-normal text-ink">
        <Info size={18} strokeWidth={1.5} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <span>A simulation. Nobody is emailed and nothing leaves this computer. People you invite join a moment later; watch their cursors, or click their avatar to follow them. They never change anything.</span>
      </p>

      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); add(who) }}>
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <TextField pzId="team.invite.who" label="Name or email" placeholder="kel.a@example.com" value={who} error={error || undefined}
            onChange={(e) => { setWho(e.target.value); setError('') }} autoComplete="off" />
          <SelectField pzId="team.invite.role" label="Permission" options={ROLE_OPTIONS} value={role} onChange={(e) => setRoleChoice(e.target.value)} />
        </div>
        <p className="text-caption font-normal text-ink-soft">{ROLES.find((r) => r.id === role)?.note}.</p>
        <div className="flex justify-end">
          <Button pzId="team.invite.send" variant="primary" type="submit" icon={UserPlus} disabled={!who.trim()}>Invite</Button>
        </div>
      </form>

      {untried.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-semibold text-heading">People to test with</h3>
          <div className="flex flex-wrap gap-2">
            {untried.map((p) => (
              <button key={p.email} type="button" data-pz-id="team.invite.test" onClick={() => add(p.email)}
                className="inline-flex items-center gap-1.5 rounded-pill border border-primary px-3 py-1 text-caption text-primary transition-colors duration-150 hover:bg-primary-tint">
                <UserPlus size={14} strokeWidth={1.5} aria-hidden="true" />{p.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-body font-semibold text-heading">People on this project</h3>
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          <li className="flex items-center gap-3 px-4 py-3">
            <Avatar member={{ ...OWNER, photo: session?.photo }} />
            <div className="min-w-0 flex-1">
              <p className="text-body font-semibold text-heading">{OWNER.name} <span className="font-normal text-ink-soft">(you)</span></p>
              <p className="text-caption font-normal text-ink-soft">Project author</p>
            </div>
            <span className="text-caption text-ink">Owner</span>
          </li>
          {members.map((m) => {
            const p = presence.people[m.id]
            const status = p?.here ? `Here now, on ${PHASE_LABELS[p.phase] ?? 'the project'}` : 'Invited, joining…'
            return (
              <li key={m.id} data-pz-id="team.member" className="flex flex-wrap items-center gap-3 px-4 py-3">
                <PhotoPicker member={m} onPhoto={(url) => onSave(setPhoto(members, m.id, url))} />
                <div className="min-w-0 flex-1">
                  <p className="text-body font-semibold text-heading">{m.name}</p>
                  <p className="truncate text-caption font-normal text-ink-soft">{[m.email, status].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="w-40">
                  <SelectField pzId="team.member.role" aria-label={`Permission for ${m.name}`} options={ROLE_OPTIONS} value={m.role}
                    onChange={(e) => { onSave(setRole(members, m.id, e.target.value)); recordTeam(projectId, { actor: 'you', title: `Changed ${m.name}'s permission`, body: roleLabel(e.target.value), where: 'Share' }) }} />
                </div>
                {p?.here && (
                  <Button pzId="team.member.follow" variant="tertiary" size="sm" icon={Eye} onClick={() => { follow(m.id); onClose() }}>Follow</Button>
                )}
                <Button pzId="team.member.remove" variant="tertiary" size="sm" icon={X} onClick={() => remove(m)} aria-label={`Remove ${m.name} from the project`}>Remove</Button>
              </li>
            )
          })}
        </ul>
        {!members.length && <p className="text-caption font-normal text-ink-soft">Nobody yet. Invite someone above.</p>}
      </div>
    </Dialog>
  )
}
