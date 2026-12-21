// src/pointzero/views/team/TeamBar.jsx — the project's team, top right of the
// project header (user, 2026-12-04): an avatar for each teammate who is here,
// outlined in their cursor's colour (click to follow them), and Share, which
// opens the simulated invite panel: invite by name or email with a
// permission, change it, or remove them.

import { useRef, useState } from 'react'
import { UserPlus, X, Eye, EyeOff, Info, Camera, ChevronDown, SlidersHorizontal, Users, Lock, ShieldCheck, Settings } from 'lucide-react'
import { EmptyState } from '../../design/components/Misc.jsx'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { InlineMessage } from '../../design/components/InlineMessage.jsx'
import { TextField, SelectField } from '../../design/components/Field.jsx'
import { OWNER, ROLES, TEST_PEOPLE, roleLabel, colourOf, initials, invite, setRole, removeMember, setPhoto } from '../../core/team.js'
import { PHASE_LABELS } from '../../core/sprintFlow.js'
import { usePresence, follow, stopFollowing, dropPerson } from './presence.js'
import { showToast } from '../../ui/toastStore.js'
import { squarePhoto } from '../../ui/squarePhoto.js'
import { recordTeam } from '../../core/teamActivity.js'
import { useSession } from '../../core/session.js'
import { CONNECTOR, toolsFor, toolsOff, claudeTools, configFor, connectedNote, setClaude, claudeRole, claudeRoleOptions, setClaudeRole } from '../../core/claudeConnector.js'
import ClaudeMark from '../../ui/ClaudeMark.jsx'
import CopyButton from '../../ui/CopyButton.jsx'
import { claudeAccess, holdsClientMaterial } from '../../core/claudeProtect.js'
import { aliasOf } from '../../core/clientDiscovery.js'
import { useProtectClients } from './claudeHooks.js'
import ClaudePreview from './ClaudePreview.jsx'

/**
 * Who is on this phase: small round avatars on its tab (user, 2026-12-04: "I
 * should see which project tab the invited user is on"). Inside the tab's
 * button, so plain marks, not buttons; the tab's name says who for screen readers.
 */
export function PhaseTeam({ members, phase, tab = null, firstTab = null }) {
  const presence = usePresence()
  // With `tab`: only those on that tab of the phase (they start on `firstTab`).
  const on = members.filter((m) => { const p = presence.people[m.id]; return p?.here && p.phase === phase && (tab == null || (p.tab ?? firstTab) === tab) })
  if (!on.length) return null
  const shown = on.slice(0, 4)
  return (
    <span data-pz-id="team.phase.avatars" className="flex shrink-0 items-center -space-x-1.5" title={`On this ${tab ? 'tab' : 'phase'}: ${on.map((m) => m.name).join(', ')}`}>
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
      <span className="sr-only">On this {tab ? 'tab' : 'phase'}: {on.map((m) => m.name).join(', ')}</span>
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
      <input ref={input} data-pz-id="team.member.photo-input" type="file" accept="image/*" className="hidden" onChange={chosen} tabIndex={-1} aria-hidden="true" />
      {member.photo && (
        <Button pzId="team.member.photo.remove" variant="inline" onClick={() => onPhoto(null)}>Remove</Button>
      )}
    </div>
  )
}

const ROLE_OPTIONS = ROLES.map((r) => ({ value: r.id, label: r.label }))

/** A square avatar with the person's initials, outlined in their colour. */
// `solid` (user, 2026-12-09: "I liked the solid color and smaller avatar"): everyone,
// the owner too, in their own colour with white initials and a white ring, so a
// stack of them overlaps cleanly. Size "xs" is 28 px.
export function Avatar({ member, size = 'md', filled = false, solid = false }) {
  const c = colourOf(member)
  const box = size === 'xs' ? 'h-7 w-7' : size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'
  const tone = solid ? `border-page ${c.bg} text-page`
    : member.role === 'owner' ? 'border-ink bg-subtle text-heading' : filled ? `${c.border} ${c.bg} text-page` : `${c.border} bg-page text-heading`
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0">
      <span data-av="" className={`inline-flex ${box} shrink-0 items-center justify-center overflow-hidden rounded-pill border-2 text-caption font-semibold ${tone}`}>
        {/* A photo when they have one (user, 2026-12-04), still ringed in their colour. */}
        {member.photo ? <img src={member.photo} alt="" className="h-full w-full object-cover" draggable="false" /> : initials(member.name)}
      </span>
      {/* Claude is working through this account (core/claudeConnector.js). */}
      {member.claude && (
        <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-pill border border-line bg-page">
          <ClaudeMark size={12} />
        </span>
      )}
    </span>
  )
}

/** "Kel A." with the Claude mark after it when Claude came in through their account. */
export function MemberName({ member, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {member.name}
      {member.claude && <><ClaudeMark size={16} /><span className="text-caption font-normal text-ink-soft">via Claude</span></>}
    </span>
  )
}

// `item` (the project), `files` and `onTurnOnAnonymize` drive the client
// project states of Connect Claude (user, 2026-12-20); with no `item` the
// section is as it was.
export default function TeamBar({ projectId, members, onSave, myPhase, item = null, files = [], onTurnOnAnonymize }) {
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
            const who = m.claude ? `Claude via ${m.name}` : m.name
            const label = `${following ? 'Stop following' : 'Follow'} ${who} (${roleLabel(m.role)}, on ${PHASE_LABELS[where] ?? 'this page'})`
            return (
              <li key={m.id} className="flex">
                <button type="button" data-pz-id="team.avatar" data-pz-entity-id={m.id} aria-pressed={following} aria-label={label} title={`${who} · ${roleLabel(m.role)} · on ${PHASE_LABELS[where] ?? 'this page'}${away ? ' (another phase)' : ''}. Click to ${following ? 'stop following' : 'follow'}.`}
                  onClick={() => toggleFollow(m)}
                  className={`relative rounded-pill ring-2 ring-page transition-transform duration-150 ease-out-soft hover:z-10 hover:-translate-y-0.5 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${away ? '[&_[data-av]]:border-dashed' : ''}`}>
                  <Avatar member={m} filled={following} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <Button pzId="team.share.open" variant="secondary" size="sm" icon={UserPlus} className="border-transparent! bg-bar! text-page! hover:bg-bar/85!" onClick={() => setOpen(true)}>
        Share{members.length ? ` (${members.length})` : ''}
      </Button>
      <TeamPanel open={open} onClose={() => setOpen(false)} projectId={projectId} members={members} onSave={onSave} presence={presence}
        item={item} files={files} onTurnOnAnonymize={onTurnOnAnonymize} />
    </div>
  )
}

function TeamPanel({ open, onClose, projectId, members, onSave, presence, item = null, files = [], onTurnOnAnonymize }) {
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
  const [account, setAccount] = useState('')
  const free = members.filter((m) => !m.claude)
  const pickedId = free.some((m) => m.id === account) ? account : free[0]?.id ?? ''
  const picked = members.find((m) => m.id === pickedId)
  const connected = members.filter((m) => m.claude)
  // Claude can (user, 2026-12-08): the person's own permission or lower, chosen before connecting.
  const [cap, setCap] = useState('')
  const pickedCap = picked && claudeRoleOptions(picked).some((r) => r.id === cap) ? cap : picked?.role ?? 'view'
  const capOptions = (m) => claudeRoleOptions(m).map((r) => ({ value: r.id, label: r.label }))

  // Client projects and Claude (user, 2026-12-20; mockup part 2): Blocked while
  // Anonymize is off, a masked copy while it is on, and a note when the
  // protection is off in Settings. Idea projects, and no `item`, are as before.
  const protect = useProtectClients()
  const access = item ? claudeAccess(item, { protect }) : 'open'
  const unprotected = !!item && !protect && holdsClientMaterial(item)
  const [previewing, setPreviewing] = useState(false)

  // Claude, through an invited person's account (user, 2026-12-04). Simulated.
  function claude(m, on, role = null) {
    const next = setClaude(members, m.id, on, role)
    onSave(next)
    const after = next.find((x) => x.id === m.id)
    const c = { actor: 'team', who: m.name, colour: m.colour, photo: m.photo, via: 'claude', where: 'Share' }
    if (on) recordTeam(projectId, { ...c, title: 'Claude connected', body: connectedNote(after), tool: 'list_projects' })
    else recordTeam(projectId, { ...c, title: 'Claude disconnected', body: `Claude can no longer use ${m.name}'s account.` })
    showToast({ severity: 'success', title: on ? `Claude connected via ${m.name}` : `Claude disconnected from ${m.name}`, body: on ? `Claude ${roleLabel(claudeRole(after)).toLowerCase()}. Simulated MCP connector.` : 'Their own access is unchanged.', durationMs: 4000 })
  }
  function limitClaude(m, role) {
    const next = setClaudeRole(members, m.id, role)
    onSave(next)
    recordTeam(projectId, { actor: 'you', title: `Changed what Claude can do via ${m.name}`, body: connectedNote(next.find((x) => x.id === m.id)), where: 'Share' })
  }

  // The empty lists' way on: the invite field at the top, ready to type in.
  const focusInvite = () => {
    const el = document.querySelector('[data-pz-id="team.invite.who"]')
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    el?.focus({ preventScroll: true })
  }

  const alias = aliasOf(item)
  const named = String(item?.clientProfile?.clientName ?? '').trim() !== ''
  const maskedNote = access === 'masked' && (
    <div data-pz-id="team.claude.masked" className="flex items-start gap-3 rounded-md border border-line bg-tray px-4 py-3">
      <ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <p className="max-w-[70ch] text-caption font-normal text-ink">
          {named
            ? `Claude reads a masked copy of this project, with ${alias} in place of the client's name, people's names, emails and phone numbers hidden, and no files.`
            : "Claude reads a masked copy of this project, with people's names, emails and phone numbers hidden, and no files."}
        </p>
        <Button pzId="team.claude.preview.open" variant="tertiary" size="sm" icon={Eye} className="-ml-3" onClick={() => setPreviewing(true)}>See what Claude will read</Button>
      </div>
    </div>
  )

  return (<>
    <Dialog open={open} onClose={onClose} pzId="team.panel" width="max-w-[880px]" title="Share this project"
      close={<Button pzId="team.panel.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />}
      // Invite is the footer's main action, for the form at the top (user, 2026-12-10).
      footer={<>
        <Button pzId="team.panel.done" variant="tertiary" onClick={onClose}>Close</Button>
        <Button pzId="team.invite.send" variant="primary" type="submit" form="team-invite-form" icon={UserPlus} disabled={!who.trim()}>Invite</Button>
      </>}>
      {/* Collapsed (user, 2026-12-06): one line until opened. */}
      <details className="group rounded-md bg-primary-tint px-4 py-2 text-caption font-normal text-ink">
        <summary data-pz-id="team.panel.note" className="flex cursor-pointer list-none items-center gap-2 font-semibold text-heading [&::-webkit-details-marker]:hidden">
          <Info size={16} strokeWidth={1.5} className="shrink-0 text-primary" aria-hidden="true" />
          A simulation: nobody is emailed
          <ChevronDown size={14} strokeWidth={1.5} className="ml-auto transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <p className="pb-1 pl-6 pt-1.5">Nothing leaves this computer. People you invite join a moment later; watch their cursors, or click their avatar to follow them. They never change anything.</p>
      </details>

      <form id="team-invite-form" className="flex flex-col gap-4 [&_label]:text-caption" onSubmit={(e) => { e.preventDefault(); add(who) }}>
        {/* One row: who and permission; Invite is in the footer (user, 2026-12-10). */}
        <div className="grid items-end gap-3 pg-sm:grid-cols-[1fr_11rem]">
          <TextField pzId="team.invite.who" label="Name or email" placeholder="kel.a@example.com" value={who} error={error || undefined}
            onChange={(e) => { setWho(e.target.value); setError('') }} autoComplete="off" />
          <SelectField pzId="team.invite.role" label="Permission" options={ROLE_OPTIONS} value={role} onChange={(e) => setRoleChoice(e.target.value)} />
        </div>
        <p className="-mt-2 text-caption font-normal text-ink-soft">{ROLES.find((r) => r.id === role)?.note}.</p>
      </form>

      {untried.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-caption font-semibold text-heading">People to test with</h3>
          <div className="flex flex-wrap gap-2">
            {untried.map((p) => (
              <button key={p.email} type="button" data-pz-id="team.invite.test" onClick={() => add(p.email)}
                className="inline-flex h-7 items-center gap-1.5 rounded-pill border border-primary px-2.5 text-caption text-primary transition-colors duration-150 hover:bg-primary-tint">
                <UserPlus size={14} strokeWidth={1.5} aria-hidden="true" />{p.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-caption font-semibold text-heading">People on this project</h3>
        <ul className="flex flex-col divide-y divide-line rounded-xs border border-line">
          <li className="flex items-center gap-3 px-3 py-2">
            <Avatar member={{ ...OWNER, photo: session?.photo }} />
            <div className="min-w-0 flex-1">
              <p className="text-caption font-semibold text-heading">{OWNER.name} <span className="font-normal text-ink-soft">(you)</span></p>
              <p className="text-caption font-normal text-ink-soft">Project author</p>
            </div>
            <span className="text-caption text-ink">Owner</span>
          </li>
          {members.map((m) => {
            const p = presence.people[m.id]
            const status = p?.here ? `Here now, on ${PHASE_LABELS[p.phase] ?? 'the project'}` : 'Invited, joining…'
            return (
              <li key={m.id} data-pz-id="team.member" className="flex flex-wrap items-center gap-3 px-3 py-2">
                <PhotoPicker member={m} onPhoto={(url) => onSave(setPhoto(members, m.id, url))} />
                <div className="min-w-0 flex-1">
                  <p className="text-caption font-semibold text-heading"><MemberName member={m} /></p>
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
        {!members.length && (
          <EmptyState icon={Users} title="Nobody else on this project yet"
            action={<Button pzId="team.empty.invite" variant="secondary" size="sm" icon={UserPlus} onClick={focusInvite}>Invite someone</Button>}>
            Invite someone by name or email. In this simulation they join a moment later and never change anything.
          </EmptyState>
        )}
      </div>

      <section data-pz-id="team.claude" aria-labelledby="team-claude-title" className="flex flex-col gap-2 border-t border-line pt-4 [&_label]:text-caption">
        <h3 id="team-claude-title" className="flex items-center gap-2 text-caption font-semibold text-heading"><ClaudeMark size={16} />Connect Claude</h3>
        {access === 'blocked' ? (
          // Blocked: Only the reason and the way out; no account, no Connect Claude.
          <div data-pz-id="team.claude.blocked">
            <InlineMessage tone="warning" icon={Lock} title="Claude cannot connect to this client project."
              action={<>
                <Button pzId="team.claude.blocked.anonymize" variant="primary" size="inner" icon={EyeOff} onClick={() => { onClose(); onTurnOnAnonymize?.() }}>Turn on Anonymize</Button>
                <Button pzId="team.claude.blocked.settings" variant="tertiary" size="sm" icon={Settings} to="/settings#settings-mcp">Protection settings</Button>
              </>}>
              Anonymize is off, so Claude would read the client&apos;s name and files. Turn on Anonymize and Claude can read a masked copy instead.
            </InlineMessage>
          </div>
        ) : <>
        {unprotected && (
          <div data-pz-id="team.claude.unprotected" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-caption font-normal text-ink-soft">Client projects are not protected from Claude, so it reads this project as it is.</p>
            <Button pzId="team.claude.unprotected.settings" variant="tertiary" size="sm" icon={Settings} to="/settings#settings-mcp">Change in Settings</Button>
          </div>
        )}
        <p className="text-caption font-normal text-ink-soft">A simulated MCP connector. Claude signs in through an invited person&apos;s account and can do what their permission allows, or less if you choose. Nothing is served or sent.</p>
        {free.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="grid items-end gap-4 pg-sm:grid-cols-[1fr_11rem_auto]">
              <SelectField pzId="team.claude.account" label="Account Claude uses" value={pickedId} onChange={(e) => { setAccount(e.target.value); setCap('') }}
                options={free.map((m) => ({ value: m.id, label: `${m.name} · ${roleLabel(m.role)}` }))} />
              <SelectField pzId="team.claude.role" label="Claude can" value={pickedCap} onChange={(e) => setCap(e.target.value)}
                options={picked ? capOptions(picked) : []} />
              <Button pzId="team.claude.connect" variant="primary" className="h-9!" onClick={() => picked && claude(picked, true, pickedCap)}>Connect Claude</Button>
            </div>
            {maskedNote}
            {picked && (
              <>
                {(() => {
                  // The tools for this permission, minus any turned off by hand in Settings.
                  const off = toolsOff()
                  const all = toolsFor(pickedCap)
                  const on = all.filter((t) => !off.includes(t.name))
                  const removed = all.filter((t) => off.includes(t.name))
                  return (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <p className="text-caption font-normal text-ink">Tools for {roleLabel(pickedCap).toLowerCase()}: {on.length ? on.map((t) => t.name).join(', ') : 'none'}.{removed.length ? ` Turned off in Settings: ${removed.map((t) => t.name).join(', ')}.` : ''} Never more than {picked.name}&apos;s own permission; their own access is unchanged.</p>
                      <Button pzId="team.claude.tools" variant="tertiary" size="sm" icon={SlidersHorizontal} to="/settings#settings-mcp">Choose tools</Button>
                    </div>
                  )
                })()}
                <details className="group rounded-xs border border-line bg-subtle">
                  <summary data-pz-id="team.claude.settings" className="cursor-pointer list-none px-3 py-2 text-caption font-semibold text-primary [&::-webkit-details-marker]:hidden">
                    <span className="group-open:hidden">Show connector settings</span><span className="hidden group-open:inline">Hide connector settings</span>
                  </summary>
                  <div className="flex items-start gap-2 border-t border-line px-3 py-2">
                    <pre className="min-w-0 flex-1 overflow-x-auto font-data text-caption text-ink">{configFor(picked)}</pre>
                    <CopyButton pzId="team.claude.config.copy" text={configFor(picked)} label="Copy connector settings" />
                  </div>
                </details>
                <p className="text-caption font-normal text-ink-soft">{CONNECTOR.transport} at {CONNECTOR.url} (simulated).</p>
              </>
            )}
          </div>
        ) : !members.length && (
          <EmptyState icon={UserPlus} title="Invite someone first"
            action={<Button pzId="team.claude.empty.invite" variant="tertiary" size="sm" icon={UserPlus} onClick={focusInvite}>Go to the invite</Button>}>
            Claude connects through an invited person&apos;s account.
          </EmptyState>
        )}
        </>}
        {connected.length > 0 && (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {connected.map((m) => (
              <li key={m.id} data-pz-id="team.claude.connected" className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Avatar member={m} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-caption font-semibold text-heading"><MemberName member={m} /></p>
                  <p className="text-caption font-normal text-ink-soft">{claudeTools(m).length} tools · {m.name} {roleLabel(m.role).toLowerCase()}</p>
                </div>
                <div className="w-40">
                  <SelectField pzId="team.claude.connected.role" aria-label={`What Claude can do via ${m.name}`} options={capOptions(m)} value={claudeRole(m)}
                    onChange={(e) => limitClaude(m, e.target.value)} />
                </div>
                <Button pzId="team.claude.disconnect" variant="tertiary" size="sm" icon={X} onClick={() => claude(m, false)}>Disconnect</Button>
              </li>
            ))}
          </ul>
        )}
        {/* Everyone already connected: The note goes under their rows. */}
        {free.length === 0 && connected.length > 0 && maskedNote}
      </section>
    </Dialog>
    <ClaudePreview open={open && previewing} item={item} members={members} files={files} onClose={() => setPreviewing(false)}
      onConnect={picked ? () => claude(picked, true, pickedCap) : null} />
  </>)
}
