// src/pointzero/core/questionsSample.js — a made-up project for Questions to
// ask: the Northgate Gyms practice client (core/practiceClient.js) with some
// brief facts left open, a pain point at an approval, and 18 questions in
// every state (open, asked, answered, not needed, Agent .0 drafts) across all
// six audiences. Everything goes through the real operations. Made-up data
// only: no real client, person or figure.

import { practiceClient } from './practiceClient.js'
import { addEntry, accepted } from './discovery.js'
import { register } from './hypotheses.js'
import { addQuestion, addQuestionDrafts, recordAnswer, setQuestionStatus, questionsOf } from './questions.js'

export function questionsSample(now = new Date('2026-12-08T10:00:00Z')) {
  const at = now.toISOString()
  let item = practiceClient(now)
  // Gaps for the tests: two facts not known, one guessed by Agent .0.
  item = {
    ...item,
    clientProfile: { ...item.clientProfile, deadlines: '', success: 'Not specified' },
    knownUnknown: { industry: { state: 'known-client' }, problemYours: { state: 'known-client' }, problemClient: { state: 'known-client' }, asked: { state: 'known-client' }, stakeholders: { state: 'known-client' }, channels: { state: 'known-client' }, geography: { state: 'known-client' }, size: { state: 'assumed', by: 'model', at } },
  }
  const stages = accepted(item, 'journeys').filter((e) => e.kind === 'stage')
  const pain = addEntry(item, 'journeys', { kind: 'cell', stageId: stages[1].id, lane: 'pain', text: 'Freeze requests wait for head office approval and get lost', severity: 'medium' }, { at })
  item = pain.item

  const [h1, h2, h3] = register(item)
  const steps = accepted(item, 'operations')
  const [keep, habit, ui] = accepted(item, 'intents')
  const persona = accepted(item, 'personas')[0]
  const finding = accepted(item, 'heuristics')[0]
  const H = (h) => ({ kind: 'hypothesis', id: h.id })
  const F = (key) => ({ kind: 'fact', key })
  const E = (e) => ({ kind: 'entry', id: e.id })
  const I = (e) => ({ kind: 'intent', id: e.id })

  const mine = [
    { text: 'How many members cancel in their first 90 days at each site?', type: 'verification', audience: 'business', askWho: 'The two owners', why: 'H-01 says cancellations follow missed weeks, but the brief gives no count per site.', supportsIds: [H(h1), F('size')], answerEffect: 'A high share before day 90 keeps H-01 open.', method: 'data', gapKey: `hyp:${h1.id}` },
    { text: 'What budget have the owners set aside for this work?', type: 'clarification', audience: 'business', askWho: 'The two owners', why: 'Deadlines and limits are not known, so the scope cannot be sized.', supportsIds: [F('deadlines')], answerEffect: 'Sets the size of the first release.', method: 'meeting', gapKey: 'fact:deadlines' },
    { text: 'Which result would the owners call a success by March?', type: 'clarification', audience: 'business', askWho: 'The two owners', why: 'What success looks like is not specified in the brief.', supportsIds: [F('success'), I(keep)], answerEffect: 'Gives the measure the proposal commits to.', method: 'meeting', gapKey: 'fact:success' },
    { text: 'Why did members who cancelled last year say they left?', type: 'verification', audience: 'business', askWho: 'Site managers', why: 'H-01 rests on what the client said, with no record of reasons.', supportsIds: [H(h1)], answerEffect: 'Other reasons would weaken H-01.', method: 'data' },
    { text: 'What do new members do in the gym after their induction?', type: 'clarification', audience: 'users', askWho: 'A recent customer', why: 'The journey shows no plan after the induction, and the persona is a guess.', supportsIds: [E(persona), E(stages[1])], answerEffect: 'Shows whether the first weeks need a plan.', method: 'interview' },
    { text: 'How often do new members book a second trainer session?', type: 'verification', audience: 'users', askWho: 'Trainers', why: 'H-02 links a second session to staying, with nothing to back it.', supportsIds: [H(h2)], answerEffect: 'Rarely would weaken H-02.', method: 'data', gapKey: `hyp:${h2.id}` },
    { text: 'What makes a new member stop coming in their first weeks?', type: 'clarification', audience: 'users', askWho: 'A recent customer', why: 'The intent to build a routine has nothing that tests it.', supportsIds: [I(habit)], answerEffect: 'Names what the routine must overcome.', method: 'interview', gapKey: `intent:${habit.id}` },
    { text: 'How long does it take trainers to notice a member has stopped coming?', type: 'verification', audience: 'team', askWho: 'Trainers', why: 'Nobody looks at the visit data, so drops may go unseen for weeks.', supportsIds: [H(h1), E(steps[2])], answerEffect: 'A long delay supports reaching out earlier.', method: 'interview' },
    { text: 'Which tasks take front-desk staff away from members during sign-up?', type: 'clarification', audience: 'team', askWho: 'Front-desk staff', why: 'The sign-up step names the desk but not what else it does.', supportsIds: [E(steps[0])], answerEffect: 'Shows whether sign-up can carry a welcome plan.', method: 'interview' },
    { text: 'Where would members expect to see how often they have visited?', type: 'verification', audience: 'ux', askWho: 'A recent customer', why: 'The heuristic review found visits are not visible, and H-03 depends on it.', supportsIds: [H(h3), E(finding)], answerEffect: 'Places the weekly summary where members look.', method: 'usability', gapKey: `hyp:${h3.id}` },
    { text: 'Who can export the visit data from the door system?', type: 'clarification', audience: 'technical', askWho: 'The systems owner', why: 'Visit data exists, but nobody looks at it and access is not known.', supportsIds: [E(steps[2])], answerEffect: 'Decides whether lapses can be spotted automatically.', method: 'documents' },
    { text: 'Can the membership system send messages to members?', type: 'verification', audience: 'technical', askWho: 'The systems owner', why: 'H-03 needs a way to reach members each week.', supportsIds: [H(h3)], answerEffect: 'No means H-03 needs another channel.', method: 'documents' },
    { text: 'Who approves a membership freeze today?', type: 'verification', audience: 'workflow', askWho: 'Site managers', why: 'The pain point "freeze requests get lost" sits at an approval; nothing records who approves.', supportsIds: [E(pain.entry), E(stages[1])], answerEffect: 'Names the step to fix first.', method: 'meeting', gapKey: `pain:${pain.entry.id}` },
    { text: 'How long does a new member wait between joining and their induction?', type: 'clarification', audience: 'workflow', askWho: 'Trainers', why: 'The induction step has no tool or time recorded, and its bottleneck is a wait.', supportsIds: [E(steps[1])], answerEffect: 'A long wait points to the first weeks.', method: 'data', gapKey: `step:${steps[1].id}` },
    { text: 'Who checks the visit data each week?', type: 'clarification', audience: 'workflow', askWho: 'Site managers', why: 'The door step records visits, but no step owns reading them.', supportsIds: [E(steps[2])], answerEffect: 'Names who would act on a drop.', method: 'meeting' },
    { text: 'How would site managers hear that a new member has stopped visiting?', type: 'clarification', audience: 'workflow', askWho: 'Site managers', why: 'Keeping members past 90 days needs someone to hear about a drop in time.', supportsIds: [I(keep)], answerEffect: 'Shapes the future-state step for reaching out.', method: 'meeting', gapKey: `intent:${keep.id}` },
  ]
  const ids = []
  for (const q of mine) { const r = addQuestion(item, q, { at }); item = r.item; ids.push(r.question.id) }

  // Two Agent .0 drafts waiting for review.
  item = addQuestionDrafts(item, [
    { text: 'What do members open first on the booking website?', type: 'clarification', audience: 'ux', askWho: 'The digital or marketing lead', why: 'The weekly check-in screen serves the routine intent, but how members use the site is not known.', supportsIds: [I(ui)], answerEffect: 'Shows where a check-in would be seen.', method: 'usability', gapKey: `intent:${ui.id}` },
    { text: 'What happens when a trainer cannot run a booked induction?', type: 'clarification', audience: 'workflow', askWho: 'Trainers', why: 'The induction step names no fallback, and its bottleneck is already a wait.', supportsIds: [E(steps[1])], answerEffect: 'Shows an exception that delays the first weeks.', method: 'meeting', gapKey: `bottleneck:${steps[1].id}` },
  ], { model: 'practice', at }).item

  // States: answered (confirms, contradicts), asked, not needed.
  item = recordAnswer(item, ids[0], { answer: 'About one in three leave before day 90, most after missing two weeks.', answeredBy: 'The two owners', answeredAt: '2026-12-03', source: 'from-client', effects: [{ id: h1.id, effect: 'confirms' }] }, { at }).item
  item = recordAnswer(item, ids[5], { answer: 'Hardly anyone books a second session, and those who do leave just as often.', answeredBy: 'Trainers', answeredAt: '2026-12-04', source: 'from-client', effects: [{ id: h2.id, effect: 'contradicts' }] }, { at }).item
  item = setQuestionStatus(item, ids[1], 'asked', { at })
  item = setQuestionStatus(item, ids[14], 'not-needed', { at })
  return { item: { ...item, updatedAt: at }, ids, count: questionsOf(item).length }
}
