// prototype/pointzero/PrototypeNote.jsx — the prototype's guide.
// A small card at the bottom left, folded to a tab once read. It explains
// what the viewer is looking at and offers the next thing to do (user,
// 2026-12-18: "The prototype card should explain and guide the viewer"):
//   - the sample requests (scenarios.js): .0 types one and runs the whole
//     project in front of you, uploading its files and evidence, or it is
//     filled in for you to go on yourself;
//   - while .0 asks its questions, the card moves beside the .0 panel, fills
//     in the sample's answers and selects Create project & continue;
//   - while .0 runs, it says which step .0 is on and explains it, and at each
//     point that needs the viewer it shows that action as a button: resume
//     after the outcomes (Run unattended by default), a decision, a retry
//     (user, 2026-12-18: "the user navigates and operates the demo only
//     through the prototype card"). Each is acted out on screen: a "You"
//     cursor goes to the app's own button and selects it;
//   - on the Decide page, the manager's approval, acted out on the form the
//     app already has (managerApproval.js), then a way on to the Build page;
//   - and a reset.

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, FlaskConical, MousePointerClick, PenLine, Play, RotateCcw, SkipForward, UserPlus, X, CheckCircle2 } from 'lucide-react'
import Button from '../../src/pointzero/design/components/Button.jsx'
import { SelectField } from '../../src/pointzero/design/components/Field.jsx'
import { RadioGroup } from '../../src/pointzero/design/components/RadioGroup.jsx'
import { subscribeDoIt, fillAnswers, setRunMode, getDoIt } from '../../src/pointzero/views/copilot/doitStore.js'
import { setPanelOpen } from '../../src/pointzero/core/copilot/host.js'
import { closeEditPath } from '../../src/pointzero/views/path/editPath.js'
import { makeCursor, sleep, waitFor, typeInto } from './actOut.js'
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
  attachFiles(sample)
}
/** The sample's documents, attached with New project's Upload files (you upload them, not .0). */
function attachFiles(sample) {
  const input = document.querySelector('[data-pz-id="home.composer.file-input"]')
  if (!input || !sample.files?.length) return false
  const picked = new DataTransfer()
  for (const f of sample.files) picked.items.add(new File([f.text], f.name, { type: f.name.endsWith('.md') ? 'text/markdown' : 'text/plain' }))
  input.files = picked.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  return true
}

/**
 * The viewer's own click, acted out (user, 2026-12-18): a cursor named You goes
 * to the app's button and selects it, so every action is seen on screen.
 */
async function youSelect(selector, what = 'The button is not on the page.') {
  const el = await waitFor(selector, 8000, what)
  const you = makeCursor('You', 2)
  try {
    await you.to(el)
    el.click()
    await sleep(250)
  } finally { you.remove() }
}
/** Wait until .0's session is in a state, or give up after `ms`. */
async function untilDoIt(ok, ms = 60000) {
  const end = Date.now() + ms
  while (Date.now() < end) { if (ok(getDoIt())) return true; await sleep(250) }
  return false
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
  // While .0 works or waits for the viewer, the card stays open, beside the .0 panel when it is open.
  const live = !!st?.session && !['completed', 'stopped', 'failed'].includes(st.session.state)
  const beside = (!!asked || live) && left != null
  const place = beside ? { right: Math.max(16, window.innerWidth - left + 16), left: 'auto' } : {}
  const [doing, setDoing] = useState(false)
  /** Run one acted-out action from the card; a failure is said on the card. */
  async function run(fn) {
    if (doing) return
    setDoing(true)
    setFailed(null)
    try { setPanelOpen(true); await fn() } catch (e) { setFailed(e.message) } finally { setDoing(false) }
  }
  // The sample's answers, each shown in the .0 panel, then Create project & continue.
  // You type the request, .0 improves it (user, 2026-12-18: "the user should be typing the
  // problem statement, not .0. Show .0 improving it"). A cursor named You types the sample's
  // rough draft into New project and selects Improve with .0; .0's draft (the local model's,
  // recorded) appears in the .0 panel; You applies it, then selects Let .0 do it for me.
  const youStart = () => run(async () => {
    const say = (title, text) => setActing({ title, text })
    try {
      if (pathname !== '/' || !document.querySelector('[data-pz-id="home.composer.statement"]')) {
        say('Opening New project', 'You open New project, where every project starts.')
        await youSelect('[data-pz-id="shell.nav.new"]', 'New project is not in the top bar.')
      }
      const name = await waitFor('input[data-pz-id="home.composer.title"], [data-pz-id="home.composer.title"] input', 8000, 'New project did not open.')
      const text = await waitFor('textarea[data-pz-id="home.composer.statement"], [data-pz-id="home.composer.statement"] textarea', 8000, 'New project did not open.')
      const you = makeCursor('You', 2)
      try {
        say('You type the request', 'You name the project and describe the problem in your own words, roughly, as a first draft.')
        await you.to(name); name.focus(); await typeInto(name, sample.title)
        await you.to(text); text.focus(); await typeInto(text, sample.draft ?? sample.statement)
        await sleep(400)
        // You attach the client's documents here, at the start (user, 2026-12-18): .0 does not upload them.
        if (sample.files?.length) {
          say('You attach the client\'s files', `You select Upload files and attach the documents the client sent: ${sample.files.map((f) => f.name).join(', ')}. They go into the project when it is created, and .0 reads them.`)
          const up = await waitFor('[data-pz-id="home.composer.upload"]', 8000, 'Upload files is not on the page.')
          await you.to(up)
          if (!attachFiles(sample)) throw new Error('Upload files is not on the page.')
          await sleep(1200)
        }
      } finally { you.remove() }
      if (sample.draft) {
        say('.0 improves it', 'You select Improve with .0. .0 rewrites your statement so it says who has the problem, when, what it costs and what they do today, keeping every fact. Its draft appears in the .0 panel; nothing changes until you apply it.')
        await youSelect('[data-pz-id="home.composer.improve"]', 'Improve with .0 is not on the page.')
        await waitFor('[data-pz-id="copilot.draft.apply"]', 30000, '.0 did not return a draft.')
        await sleep(1500)
        say('You apply .0\'s draft', 'You read .0\'s draft and apply it. It replaces your statement in New project; Undo puts yours back.')
        await youSelect('[data-pz-id="copilot.draft.apply"]', '.0\'s draft is not in the .0 panel.')
        await sleep(900)
      }
      say('Let .0 do it for me', 'You select Let .0 do it for me. .0 reads the request and asks only what it still needs.')
      await youSelect('[data-pz-id="home.composer.do-it"]', 'Let .0 do it for me is not on the page.')
    } finally { setActing(null) }
  })
  const fill = () => run(async () => {
    const qs = st.questions
    fillAnswers(Object.fromEntries(qs.map((q) => [q.id, sampleAnswer(asked, q)]).filter(([, a]) => a)))
    await sleep(400)
    for (let i = 0; i < qs.length - 1; i++) await youSelect('[data-pz-id="doit.answer.next"]', 'The questions are not open in the .0 panel.')
    await youSelect('[data-pz-id="doit.answer.continue"]', 'The questions are not open in the .0 panel.')
  })
  const create = () => run(() => youSelect('[data-pz-id="doit.plan.create"]', 'The plan is not open in the .0 panel.'))
  // Resume after the outcomes: the panel's own button, in the mode chosen here.
  const resume = () => run(async () => {
    closeEditPath()
    await sleep(350)
    await youSelect(`[data-pz-id="${st.runMode === 'watch' ? 'doit.plan.start' : 'doit.plan.start-unattended'}"]`, 'The resume button is not open in the .0 panel.')
  })
  const gate = (which) => run(() => youSelect(`[data-pz-id="doit.gate.${which}"]`, 'The decision is not open in the .0 panel.'))
  const retry = () => run(() => youSelect(st.session?.pause?.reason === 'error' ? '[data-pz-id="doit.pause.retry"], [data-pz-id="doit.pause.skip"]' : '[data-pz-id="doit.pause.resume"], [data-pz-id="doit.pause.continue"]', 'The pause card is not open in the .0 panel.'))
  const skipPaused = () => run(() => youSelect('[data-pz-id="doit.pause.skip"]', 'The pause card is not open in the .0 panel.'))
  // A decision the unattended run left: continue it watched, then approve that decision.
  const decide = (stepId) => run(async () => {
    await youSelect('[data-pz-id="doit.summary.continue"]', 'The run summary is not open in the .0 panel.')
    const there = await untilDoIt((x) => x.session?.state === 'awaiting-gate' && x.session.steps[x.session.cursor]?.id === stepId)
    if (!there) throw new Error('.0 did not reach that decision. Look at the .0 panel.')
    await sleep(600)
    await youSelect('[data-pz-id="doit.gate.approve"]', 'The decision is not open in the .0 panel.')
  })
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
  const wants = ['answers', 'create', 'resume', 'gate', 'retry', 'decision', 'approve', 'build'].includes(guide.action) || !!acting || live

  if (!open && !beside && !wants) {
    return (
      <button type="button" data-pz-control-ui="" onClick={() => toggle(true)}
        className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-pill border border-line bg-page px-3 py-1.5 text-caption font-semibold text-ink shadow-raised hover:border-action">
        <FlaskConical size={16} aria-hidden="true" /> Prototype guide
      </button>
    )
  }
  return (
    // Marked as .0's own controls, so selecting it never pauses a run; above dialogs while a run is live.
    <section aria-label="Prototype guide" aria-live="polite" data-pz-control-ui=""
      style={{ width: 340, ...place }} className={`fixed bottom-4 left-4 ${acting || live ? 'z-[95]' : 'z-50'} rounded-md border border-line bg-page p-4 text-caption font-normal text-ink shadow-raised`}>
      <div className="mb-1 flex items-start justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-ink-soft"><FlaskConical size={16} aria-hidden="true" /> Prototype guide</p>
        {!beside && !wants && <button type="button" aria-label="Fold this guide" onClick={() => toggle(false)} className="text-ink-soft hover:text-ink"><X size={18} /></button>}
      </div>
      {/* Which step the demo is on, always (user, 2026-12-18). */}
      {guide.step && (
        <p data-pz-id="prototype.step" className="mb-1 text-caption font-semibold text-primary">Step {guide.step.n} of {guide.step.of}: {guide.step.label}</p>
      )}
      <h2 className="mb-1.5 text-body font-semibold text-heading">{guide.title}</h2>
      {guide.text && <p>{guide.text}</p>}
      {busy && st?.cursor?.caption && <p className="mt-2 text-ink-soft"><span className="font-semibold text-heading">Now:</span> {st.cursor.caption}</p>}
      {failed && <p role="alert" className="mt-2 font-semibold text-ink">{failed}</p>}

      {guide.action === 'start' && (
        <div className="mt-3">
          <SelectField pzId="prototype.sample-pick" label="Sample request" size="sm" value={sample.key} onChange={(e) => choose(e.target.value)} disabled={busy}
            options={SCENARIOS.map((x) => ({ value: x.key, label: `${x.industry}: ${x.title}` }))} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {guide.action === 'answers' && asked && (
          <Button pzId="prototype.answers" variant="primary" size="sm" className="w-full" loading={doing} disabled={doing} onClick={fill}>Fill in the answers and create the project</Button>
        )}
        {guide.action === 'create' && (
          <Button pzId="prototype.create" variant="primary" size="sm" icon={Play} className="w-full" loading={doing} disabled={doing} onClick={create}>Create project & continue</Button>
        )}
        {guide.action === 'resume' && (
          <>
            {/* Run unattended by default; Watch me is still offered (user, 2026-12-18). */}
            <RadioGroup pzId="prototype.run-mode" legend="How .0 carries on" value={st.runMode} onChange={setRunMode} disabled={doing} options={[
              { value: 'unattended', label: 'Run unattended', description: 'Passes the steps it may pass on its own; each decision waits for you here.' },
              { value: 'watch', label: 'Watch me', description: 'Stops at every decision point.' },
            ]} />
            <Button pzId="prototype.resume" variant="primary" size="sm" icon={Play} className="w-full" loading={doing} disabled={doing} onClick={resume}>Resume the &lsquo;Do it for me&rsquo; session</Button>
          </>
        )}
        {guide.action === 'gate' && (
          <>
            <Button pzId="prototype.gate.approve" variant="primary" size="sm" icon={CheckCircle2} className="w-full" loading={doing} disabled={doing} onClick={() => gate('approve')}>{guide.step?.id === 'check-evidence' ? 'Check the evidence' : guide.step?.id === 'export-report' ? 'Make the PDF report' : 'Approve and continue'}</Button>
            <Button pzId="prototype.gate.skip" variant="secondary" size="sm" icon={SkipForward} disabled={doing} onClick={() => gate('skip')}>Skip this step</Button>
          </>
        )}
        {guide.action === 'retry' && (
          <>
            <Button pzId="prototype.retry" variant="primary" size="sm" icon={RotateCcw} className="w-full" loading={doing} disabled={doing} onClick={retry}>{st.session?.pause?.reason === 'error' ? 'Retry the step' : 'Resume'}</Button>
            {st.session?.pause?.reason === 'error' && <Button pzId="prototype.retry.skip" variant="secondary" size="sm" icon={SkipForward} disabled={doing} onClick={skipPaused}>Skip this step</Button>}
          </>
        )}
        {guide.action === 'decision' && (
          <Button pzId="prototype.decision" variant="primary" size="sm" icon={CheckCircle2} className="w-full" loading={doing} disabled={doing} onClick={() => decide(guide.decision.step)}>{guide.decision.label}</Button>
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
        {/* The primary option (user, 2026-12-18): you type the sample request, .0 improves it, then runs it end to end, on screen. */}
        {guide.action === 'start' && (
          <Button pzId="prototype.doit" variant="primary" size="sm" icon={MousePointerClick} className="w-full" disabled={busy}
            onClick={youStart}>Let .0 do it for me</Button>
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
