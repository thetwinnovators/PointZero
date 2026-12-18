// prototype/pointzero/PrototypeNote.jsx — the prototype's guide.
// A small card at the bottom left, folded to a tab once read. It explains
// what the viewer is looking at and offers the next thing to do (user,
// 2026-12-18: "The prototype card should explain and guide the viewer"):
//   - the sample requests (scenarios.js): .0 types one and runs the whole
//     project in front of you, uploading its files and evidence, or it is
//     filled in for you to go on yourself;
//   - while .0 asks its questions, the card moves beside the .0 panel and
//     fills in the sample's answers;
//   - on the Decide page, the manager's approval, acted out on the form the
//     app already has (managerApproval.js), then a way on to the Build page;
//   - and a reset.

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, FlaskConical, MousePointerClick, PenLine, UserPlus, X } from 'lucide-react'
import Button from '../../src/pointzero/design/components/Button.jsx'
import { SelectField } from '../../src/pointzero/design/components/Field.jsx'
import { subscribeDoIt, typeRequest, fillAnswers } from '../../src/pointzero/views/copilot/doitStore.js'
import { IN_CONTROL } from '../../src/pointzero/core/copilot/doit.js'
import { guideFor, sampleOf } from './guide.js'
import { getItem } from '../../src/pointzero/core/api.js'
import { LEADERS, loadTeam, onTeamChange } from '../../src/pointzero/core/team.js'
import { resetPrototype } from './fakeServer.js'
import { SCENARIOS, sampleAnswer } from './scenarios.js'
import { simulateApproval } from './managerApproval.js'
import { simulateInvite } from './inviteTeam.js'

const OPEN_KEY = 'pointzero.prototype.note'
const PICK_KEY = 'pointzero.prototype.sample'

/** Type into a field the app controls, so it sees the change. */
function setValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function fillSample(sample) {
  const name = [...document.querySelectorAll('input')].find((i) => i.labels?.[0]?.textContent?.startsWith('Project name'))
  const text = [...document.querySelectorAll('textarea')].find((t) => t.placeholder?.startsWith('Example:'))
  if (name) setValue(name, sample.title)
  if (text) { setValue(text, sample.statement); text.focus() }
}

/** The left edge of the .0 panel when it is open, or null. */
function panelLeft() {
  const panel = [...document.querySelectorAll('aside')].find((a) => a.getAttribute('aria-label') === '.0')
  const r = panel?.getBoundingClientRect()
  return r && r.width > 0 ? r.left : null
}

export default function PrototypeNote() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(() => sessionStorage.getItem(OPEN_KEY) !== 'closed')
  const [confirming, setConfirming] = useState(false)
  const [pick, setPick] = useState(() => sessionStorage.getItem(PICK_KEY) ?? SCENARIOS[0].key)
  const sample = SCENARIOS.find((x) => x.key === pick) ?? SCENARIOS[0]
  const toggle = (v) => { setOpen(v); sessionStorage.setItem(OPEN_KEY, v ? 'open' : 'closed') }
  const choose = (key) => { setPick(key); sessionStorage.setItem(PICK_KEY, key) }
  // The sample request goes into the Home composer, once it is on the page (not on sign-in).
  const [onHome, setOnHome] = useState(false)
  // Signed in: the app's top bar is there. .0 can start from any page; it opens New project itself.
  const [signedIn, setSignedIn] = useState(false)
  const [st, setSt] = useState(null)
  const [left, setLeft] = useState(null)
  const [item, setItem] = useState(null)
  const [acting, setActing] = useState(null)
  const [failed, setFailed] = useState(null)
  const [team, setTeam] = useState([])
  const sprintId = pathname.match(/^\/sprints\/([^/]+)/)?.[1] ?? null
  const phase = new URLSearchParams(search).get('phase')
  useEffect(() => subscribeDoIt(setSt), [])
  // The project's (simulated) team, as the Share panel changes it.
  useEffect(() => onTeamChange((pid, members) => { if (sprintId && pid === decodeURIComponent(sprintId)) setTeam(members) }), [sprintId])
  useEffect(() => {
    let live = true
    const check = async () => {
      setOnHome(pathname === '/' && !!document.querySelector('textarea[placeholder^="Example:"]'))
      setSignedIn(!!document.querySelector('[data-pz-id="shell.nav.new"]'))
      setLeft(panelLeft())
      setTeam(sprintId ? loadTeam(decodeURIComponent(sprintId)) : [])
      if (sprintId) {
        try { const r = await getItem(decodeURIComponent(sprintId)); if (live) setItem(r?.item ?? r ?? null) } catch { if (live) setItem(null) }
      } else setItem(null)
    }
    check()
    const t = setInterval(check, 1500)
    window.addEventListener('resize', check)
    return () => { live = false; clearInterval(t); window.removeEventListener('resize', check) }
  }, [pathname, sprintId])

  const busy = !!acting || !!st?.typing || (!!st?.session && IN_CONTROL.has(st.session.state))
  const guide = guideFor({ signedIn, onHome, st, item: item?.id ? item : null, phase, acting, team })
  // .0's questions before the plan, for a sample request: the card sits beside the panel and offers the answers.
  const asked = guide.action === 'answers' ? sampleOf(st.session.request) : null
  const beside = !!asked && left != null
  const place = beside ? { right: Math.max(16, window.innerWidth - left + 16), left: 'auto' } : {}
  const fill = () => fillAnswers(Object.fromEntries(st.questions.map((q) => [q.id, sampleAnswer(asked, q)]).filter(([, a]) => a)))
  const itemSample = item ? sampleOf(item.problemStatement) ?? sampleOf(st?.session?.request) : null
  const approval = itemSample?.approval ?? { by: LEADERS[0].id, reason: 'The score and the checked evidence support going ahead. Validated.' }
  async function approve() {
    toggle(true)
    setFailed(null)
    try {
      await simulateApproval({ go: navigate, sprintId: item.id, approval, onStep: (m) => setActing({ title: 'The manager is signing', text: `${m.replace(/\.$/, "")}. Watch the decision form: the manager's name, the reason and a signature ID are saved with the decision.` }) })
    } catch (e) {
      setFailed(e.message)
    } finally {
      setActing(null)
    }
  }
  async function inviteTeam() {
    toggle(true)
    setFailed(null)
    try {
      await simulateInvite({ sprintId: item.id, onStep: (m) => setActing({ title: 'Inviting your team', text: `${m.replace(/\.$/, "")}. Share invites people by name or email with a permission: view, comment or edit. In this prototype nobody is emailed; invited people join a moment later.` }) })
    } catch (e) {
      setFailed(e.message)
    } finally {
      setActing(null)
    }
  }
  // A step that needs the viewer, or a simulation acting on screen, reopens a folded card.
  const wants = ['answers', 'approve', 'build'].includes(guide.action) || !!acting

  if (!open && !beside && !wants) {
    return (
      <button type="button" onClick={() => toggle(true)}
        className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-pill border border-line bg-page px-3 py-1.5 text-caption font-semibold text-ink shadow-raised hover:border-action">
        <FlaskConical size={16} aria-hidden="true" /> Prototype guide
      </button>
    )
  }
  return (
    <section aria-label="Prototype guide" aria-live="polite"
      style={{ width: 340, ...place }} className={`fixed bottom-4 left-4 ${acting ? "z-[95]" : "z-50"} rounded-md border border-line bg-page p-4 text-caption font-normal text-ink shadow-raised`}>
      <div className="mb-1 flex items-start justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-ink-soft"><FlaskConical size={16} aria-hidden="true" /> Prototype guide</p>
        {!beside && !wants && <button type="button" aria-label="Fold this guide" onClick={() => toggle(false)} className="text-ink-soft hover:text-ink"><X size={18} /></button>}
      </div>
      <h2 className="mb-1.5 text-body font-semibold text-heading">{guide.title}</h2>
      {guide.text && <p>{guide.text}</p>}
      {failed && <p role="alert" className="mt-2 font-semibold text-ink">{failed}</p>}

      {guide.action === 'start' && (
        <div className="mt-3">
          <SelectField pzId="prototype.sample-pick" label="Sample request" size="sm" value={sample.key} onChange={(e) => choose(e.target.value)} disabled={busy}
            options={SCENARIOS.map((x) => ({ value: x.key, label: `${x.industry}: ${x.title}` }))} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {guide.action === 'answers' && asked && (
          <Button pzId="prototype.answers" variant="primary" size="sm" className="w-full" onClick={fill}>Fill in the answers</Button>
        )}
        {guide.action === 'approve' && (
          <Button pzId="prototype.approve" variant="primary" size="sm" icon={PenLine} className="w-full" disabled={busy} onClick={approve}>Simulate the manager's approval</Button>
        )}
        {guide.action === 'build' && (
          <Button pzId="prototype.build" variant="primary" size="sm" iconRight={ArrowRight} className="w-full"
            onClick={() => { toggle(true); navigate(`/sprints/${encodeURIComponent(item.id)}?phase=build`) }}>Go to the Build page</Button>
        )}
        {guide.extra === 'invite' && !busy && (
          <Button pzId="prototype.invite" variant={guide.action ? 'secondary' : 'primary'} size="sm" icon={UserPlus} className="w-full" onClick={inviteTeam}>Simulate inviting your team</Button>
        )}
        {/* The primary option (user, 2026-12-18): .0 types the sample request and runs it end to end, on screen. */}
        {guide.action === 'start' && (
          <Button pzId="prototype.doit" variant="primary" size="sm" icon={MousePointerClick} className="w-full" disabled={busy}
            onClick={() => typeRequest({ title: sample.title, statement: sample.statement })}>Let .0 do it for me</Button>
        )}
        {guide.action === 'start' && onHome && <Button pzId="prototype.sample" variant="secondary" size="sm" onClick={() => fillSample(sample)} disabled={busy}>Fill in the sample request</Button>}
        {signedIn && !beside && !busy && !confirming && <Button pzId="prototype.reset" variant={guide.action === 'start' ? 'secondary' : 'tertiary'} size="sm" onClick={() => setConfirming(true)}>Start over</Button>}
        {confirming && (
          <>
            <Button pzId="prototype.reset.confirm" variant="primary" size="sm" onClick={() => { resetPrototype(); window.location.hash = '#/'; window.location.reload() }}>Delete my changes</Button>
            <Button pzId="prototype.reset.cancel" variant="secondary" size="sm" onClick={() => setConfirming(false)}>Cancel</Button>
          </>
        )}
      </div>
      {guide.key === 'signin' && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-ink-soft">
          <li>.0 plays back answers recorded from a real run on the local model, for the sample requests.</li>
          <li>The samples, their files, their evidence and the managers are fictional.</li>
          <li>The PDF report is a premade sample. Projects and files are kept in this browser.</li>
        </ul>
      )}
    </section>
  )
}
