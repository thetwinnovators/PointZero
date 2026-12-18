// prototype/pointzero/guide.js — what the prototype guide says, and offers,
// for where the viewer is (PrototypeNote.jsx; user, 2026-12-18).

import { IN_CONTROL } from '../../src/pointzero/core/copilot/doit.js'
import { scenarioFor } from '../../src/pointzero/core/copilot/scenarios.js'
import { computeCompositeScore } from '../../src/pointzero/core/shared.js'
import { SCENARIOS } from './scenarios.js'

/** The sample a request or a problem statement came from, or null. */
export const sampleOf = (text) => SCENARIOS.find((x) => x.key === scenarioFor(text)?.key) ?? null

/**
 * What the viewer is looking at, and what to do next: { key, title, text, action }.
 * `action`: 'start' | 'answers' | 'approve' | 'build' | null; `extra`: 'invite' | null,
 * a second, smaller offer. `acting`: { title, text } while a person is acted out.
 */
export function guideFor({ signedIn, onHome, st, item, phase, acting, team = [] }) {
  const s = st?.session
  const step = s?.steps?.[s.cursor]
  if (acting) return { key: 'acting', title: acting.title, text: acting.text, action: null }
  if (st?.typing) return { key: 'typing', title: '.0 is typing the request', text: 'Watch the cursor: .0 opens New project and types the sample request, then selects Let .0 do it for me. Press Esc at any time to take back control.', action: null }
  if (s?.state === 'clarifying' && st?.questions?.length) return { key: 'answers', title: '.0 asks first', text: '.0 asks a few questions before it plans: one from each of what, who, when, where and why or how, chosen from the discovery question bank. Fill in the sample\'s answers, read them in the .0 panel, change any you like, then select Continue there.', action: 'answers' }
  if (s?.state === 'awaiting-approval') return { key: 'plan', title: 'Read the plan', text: 'The plan lists every step, the outcomes you get, and the decision points where .0 stops for you. Add or remove outcomes, then select Start in the .0 panel.', action: null }
  if (s?.state === 'awaiting-gate' && step?.id === 'check-evidence') return { key: 'gate-evidence', title: 'Your turn: check the evidence', text: '.0 uploaded the validation files, the pilot results, commitments and budget, and added what they show to each pillar. Nothing counts until a person checks it. Approve in the .0 panel and the checked evidence lifts the score; the model\'s own score stays shown beside it.', action: null }
  if (s?.state === 'awaiting-gate') return { key: `gate-${step?.id}`, title: 'Your decision', text: `.0 stopped at a decision point: ${step?.label ?? 'the next step'}. Read what it proposes in the .0 panel, then approve it or choose another option. Only a person can pass a decision point.`, action: null }
  if (s?.state === 'paused') return { key: 'paused', title: '.0 paused', text: `${s.pause?.message ?? 'The run is paused.'} Retry, Skip or End in the .0 panel.`, action: null }
  if (s && IN_CONTROL.has(s.state)) return { key: `run-${step?.id}`, title: 'Follow along', text: `.0 is working on: ${step?.label ?? 'the next step'}. The cursor shows each screen it opens, and each result appears as it is written. Press Esc to take back control.`, action: null }
  if (!signedIn) return { key: 'signin', title: 'Welcome', text: "You're viewing a prototype simulation of PointZero. This guided demo covers three different client scenarios. Every feature in this demo is already implemented in the real application.", action: null }
  if (item) {
    // Collaboration (user, 2026-12-18): offered on every project page until someone is invited.
    const people = team.map((m) => m.name)
    const together = people.length ? ` ${people.join(' and ')} ${people.length > 1 ? 'are' : 'is'} on the project: their cursors show where they are working; select an avatar at the top to follow them. Nobody was emailed.` : ''
    const extra = people.length ? null : 'invite'
    const g = projectGuide(item, phase)
    return { ...g, text: g.text + together, extra }
  }
  if (onHome || signedIn) return { key: 'start', title: 'Start here', text: 'Pick a sample request and let .0 run the whole project in front of you: it uploads the client\'s files, asks a few questions, runs the analysis and adds the validation evidence. You approve every decision point; nothing happens without you.', action: 'start' }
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

