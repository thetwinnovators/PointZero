// prototype/pointzero/guide.js — what the prototype guide says, and offers,
// for where the viewer is (PrototypeNote.jsx; user, 2026-12-18).
//
// The viewer runs the whole demo from the guide (user, 2026-12-18: "the user
// navigates and operates the demo only through the prototype card"): it always
// says which step .0 is on, explains it while it happens, and shows the next
// action as a button.

import { IN_CONTROL } from '../../src/pointzero/core/copilot/doit.js'
import { scenarioFor } from '../../src/pointzero/core/copilot/scenarios.js'
import { computeCompositeScore } from '../../src/pointzero/core/shared.js'
import { SCENARIOS } from './scenarios.js'

/** The sample a request or a problem statement came from, or null. */
export const sampleOf = (text) => SCENARIOS.find((x) => x.key === scenarioFor(text)?.key) ?? null

/** Each step, in plain words, while it happens. */
const STEP_TEXT = {
  'open-composer': '.0 opens New project, where every project starts.',
  'draft-statement': '.0 writes the project name and problem statement into New project, or keeps the one already typed there.',
  'approve-statement': 'The problem statement is approved. A statement .0 drafted itself waits for you in Review.',
  'approve-path': 'The path .0 proposed is used for now. You see and change it on the overview in a moment.',
  'create-sprint': '.0 creates the project and opens its overview: the problem statement, then one card per stage.',
  'show-outcomes': '.0 opens Path: Select an outcome, which lists every outcome and artifact PointZero can make for this project.',
  'upload-files': '.0 opens Upload documents from the Brief & files card, where the client\'s files you attached on New project are. Watch each file get read: .0 writes notes on it that every later step uses.',
  'write-questions': '.0 writes the discovery questions in Problem definition. They appear on the page as they are written.',
  'draft-discovery': '.0 drafts answers to those questions from what you told it. They are marked as assumptions, not interview findings.',
  'approve-discovery': 'The drafted answers are used provisionally and wait for you in Review.',
  'intent-discovery': '.0 runs Intent-driven discovery: the intent beneath the idea, the boundaries that must hold, and what it sets in motion.',
  'run-analysis': 'The analysis runs the stages your path needs. The cursor opens each page as its stage is written, and the page scrolls to follow the text.',
  'add-evidence': '.0 uploads the validation files (pilot results, signed commitments, budgets) and adds each finding to its pillar, unchecked. Unchecked evidence moves nothing.',
  'check-evidence': 'You checked the evidence, so .0 records your name on each item. The checked items set the pillar floors and lift the score.',
  'explain-scorecard': '.0 opens Decide and explains the score and the verdict from PointZero\'s own calculation.',
  research: '.0 searches the web for recent sources. They arrive as drafts.',
  'confirm-sources': 'Confirm or reject each draft source on its pillar.',
  'export-report': '.0 makes the PDF report on the Build page.',
}

/** The next action for a run that ended waiting for you: { step, label, text }. */
const NEXT_DECISION = {
  'check-evidence': { label: 'Check the evidence', text: 'The unattended run added the validation evidence but cannot check it: only a person can. Check it, and your name goes on each item; the checked evidence lifts the score, and the model\'s own score stays shown beside it.' },
  'export-report': { label: 'Make the PDF report', text: 'The unattended run left the report for you: making it is always your decision.' },
  'confirm-sources': { label: 'Confirm the sources', text: 'Only a person can confirm sources. Confirm or reject each on its pillar.' },
}

/** "Step 4 of 15: Read the client's files", and what it means, for a run in progress. */
export function stepOf(s) {
  if (!s?.steps?.length) return null
  const i = Math.min(s.cursor, s.steps.length - 1)
  const step = s.steps[i]
  return { n: i + 1, of: s.steps.length, label: step.label, text: STEP_TEXT[step.id] ?? step.does, id: step.id }
}

/**
 * What the viewer is looking at, and what to do next: { key, title, text, action, step? }.
 * `action`: 'start' | 'answers' | 'create' | 'resume' | 'gate' | 'retry' | 'decision' |
 * 'approve' | 'build' | null; `extra`: 'invite' | null, a second, smaller offer.
 * `acting`: { title, text } while a person is acted out.
 */
export function guideFor({ signedIn, onHome, st, item, phase, acting, team = [] }) {
  const s = st?.session
  const step = s?.steps?.[s.cursor]
  const at = stepOf(s)
  if (acting) return { key: 'acting', title: acting.title, text: acting.text, action: null, step: IN_CONTROL.has(s?.state) ? at : null }
  if (st?.typing) return { key: 'typing', title: '.0 is typing the request', text: 'Watch the cursor: .0 opens New project, types the sample request, then selects Let .0 do it for me. Press Esc at any time to take back control.', action: null }
  if (s?.state === 'clarifying' && st?.questions?.length) return { key: 'answers', title: '.0 asks first', text: '.0 asks a few questions before it starts: one from each of what, who, when, where and why or how, chosen from the discovery question bank. The button below fills in the sample\'s answers, shows each one in the .0 panel, then selects Create project & continue.', action: 'answers' }
  if (s?.state === 'awaiting-approval' && !s.sprintId) return { key: 'create', title: 'Create the project', text: 'Your request said enough, so .0 asked nothing. Create project & continue sets up the project and opens its overview.', action: 'create' }
  if (s?.state === 'awaiting-approval') return { key: 'resume', title: 'Every outcome you can get', text: 'The project is created. .0 opened Path: Select an outcome: every outcome and artifact PointZero can make, and the ones on this path. Run unattended (the default) carries on by itself and leaves each decision for you; Watch me stops at each one. Choose, then resume.', action: 'resume', step: at }
  if (s?.state === 'awaiting-gate') {
    const own = step?.id === 'check-evidence' ? 'You are recorded as the person who checked each item; only checked evidence lifts the score.' : step?.gate?.class === 'human' ? 'Only a person can do this.' : 'Only a person can pass a decision point.'
    return { key: `gate-${step?.id}`, title: `Your decision: ${step?.label?.replace(/^Your turn:\s*/, '') ?? 'the next step'}`, text: `${STEP_TEXT[step?.id] ?? step?.does ?? ''} ${own} The .0 panel shows what .0 proposes.`.trim(), action: 'gate', step: at }
  }
  if (s?.state === 'paused') return { key: 'paused', title: '.0 paused', text: `${s.pause?.message ?? 'The run is paused.'} ${s.pause?.reason === 'error' ? 'Retry the step, or skip it.' : 'Resume when you are ready.'}`, action: 'retry', step: at }
  if (s && IN_CONTROL.has(s.state)) return { key: `run-${step?.id}`, title: s.setup ? 'Creating the project' : s.mode === 'unattended' ? 'Running unattended' : 'Follow along', text: at?.text ?? '', action: null, step: at }
  if (s?.state === 'waiting') {
    const next = s.steps.find((x) => x.status === 'queued')
    const d = next ? NEXT_DECISION[next.id] ?? { label: `Decide: ${next.label}`, text: `The unattended run left this decision for you: ${next.label}.` } : null
    if (d) return { key: `waiting-${next.id}`, title: 'Your turn', text: `${d.text} The button continues the run with you watching and approves this decision for you, on screen.`, action: 'decision', decision: { step: next.id, label: d.label } }
  }
  if (!signedIn) return { key: 'signin', title: 'Welcome', text: "You're viewing a prototype simulation of PointZero. This guided demo covers three different client scenarios. Every feature in this demo is already implemented in the real application.", action: null }
  if (item) {
    // Collaboration (user, 2026-12-18): offered on every project page until someone is invited.
    const people = team.map((m) => m.name)
    const together = people.length ? ` ${people.join(' and ')} ${people.length > 1 ? 'are' : 'is'} on the project: their cursors show where they are working; select an avatar at the top to follow them. Nobody was emailed.` : ''
    const extra = people.length ? null : 'invite'
    const g = projectGuide(item, phase)
    return { ...g, text: g.text + together, extra }
  }
  if (onHome || signedIn) return { key: 'start', title: 'Start here', text: 'Pick a sample request: you type it and attach the client\'s files, .0 improves it, then .0 runs the whole project in front of you: it asks a few questions, creates the project, shows you every outcome, reads the client\'s files, runs the analysis and adds the validation evidence. This card shows each step and the next thing to select.', action: 'start' }
  return { key: 'idle', title: 'Prototype', text: '', action: null }
}

/** On a project page, by where it stands. */
function projectGuide(item, phase) {
  const score = computeCompositeScore(item.stage5?.pillars)
  const model = computeCompositeScore(item.stage5?.pillars, { evidence: false })
  const d = item.disposition
  if (phase === 'build') return { key: 'build', title: 'Build and hand over', text: 'The Build page turns the decision into a product requirements document and the PDF report for the client. In this prototype the PDF is a premade sample.', action: null }
  if (d?.value === 'validated' && d.by) return { key: 'approved', title: 'Approved', text: `${d.by.name}${d.by.role ? `, ${d.by.role},` : ''} signed the decision: Validated. Next, the Build page turns it into a requirements document and a report.`, action: 'build' }
  if (score != null) {
    const lift = model != null && model !== score ? ` The model's own score was ${model}; checked evidence moved it.` : ''
    return { key: 'decide', title: 'The manager\'s sign-off', text: `The score is ${score} out of 100.${lift} The verdict is PointZero's; the decision is the business's. In a real team a manager signs it on the Decide page. Here the manager is simulated: watch them fill in the decision form and sign.`, action: 'approve' }
  }
  return { key: 'project', title: 'Your project', text: 'The stages on the left run from the brief to the build. Run the analysis to get a score, or let .0 do it for you from Home.', action: null }
}
