// src/pointzero/core/practice.js — the practice sprint (Copilot update §6.7).
//
// A complete sprint with sample data, for trying PointZero and Copilot
// without touching real work: community garden waiting lists. Its six stages
// are real qwen2.5:7b output (src/pointzero/practice/), read by the same
// parsers as a live run, so everything behaves as it would on your own
// sprint. It is marked `source: 'practice'`: labelled wherever it appears,
// left out of Idea Scout, and yours to delete.

import { createItem } from './storage.js'
import { syncDerived } from './evidenceOps.js'
import { markAI, markYou } from './provenance.js'
import { extractStage1 } from './stages/stage1ProblemDecon.js'
import { extractStage2 } from './stages/stage2PainPoints.js'
import { extractStage3 } from './stages/stage3Solutions.js'
import { extractStage4 } from './stages/stage4Feasibility.js'
import { extractStage5 } from './stages/stage5Scorecard.js'
import { extractStage6 } from './stages/stage6Report.js'
import raw1 from '../practice/stage1.txt?raw'
import raw2 from '../practice/stage2.txt?raw'
import raw3 from '../practice/stage3.txt?raw'
import raw4 from '../practice/stage4.txt?raw'
import raw5 from '../practice/stage5.txt?raw'
import raw6 from '../practice/stage6.txt?raw'

export const PRACTICE_SOURCE = 'practice'
export const isPractice = (item) => item?.source === PRACTICE_SOURCE

const STATEMENT = 'Residents of mid-sized towns wait years for a community garden plot and cannot see their place in the queue, so they give up; meanwhile plots sit unused for a season before they are reassigned.'

const QUESTIONS = [
  '1. How do you find out where you are on the waiting list today?',
  '2. What happened the last time a plot came free near you?',
  '3. Who decides who gets the next plot, and how?',
].join('\n')

const DISCOVERY = [
  '> Practice project: these answers are sample data, written to show what a discovery interview looks like.',
  '',
  '1. I emailed the council twice in two years. Nobody could tell me my position.',
  '2. A neighbour said a plot was empty all summer. I only heard about it afterwards.',
  '3. A volunteer keeps a spreadsheet; it is not clear who updates it or how often.',
].join('\n')

/** A fresh practice sprint, ready to explore. */
export function practiceSprint(now = new Date()) {
  const stages = {
    stage1: extractStage1(raw1).data, stage2: extractStage2(raw2).data, stage3: extractStage3(raw3).data,
    stage4: extractStage4(raw4).data, stage5: extractStage5(raw5).data, stage6: extractStage6(raw6).data,
  }
  let item = {
    ...createItem('Practice: community garden waiting lists', STATEMENT),
    source: PRACTICE_SOURCE, status: 'complete', followUpQuestions: QUESTIONS, problemDiscovery: DISCOVERY,
    ...stages,
    stageErrors: Object.fromEntries(Object.keys(stages).map((k) => [k, null])),
    conceptTitle: 'Practice: community garden waiting lists',
    shortSummary: stages.stage6?.shortSummary ?? null,
  }
  item = markAI(item, Object.keys(stages), { model: 'qwen2.5:7b', via: 'analysis' })
  item = markYou(item, ['title', 'problemStatement', 'followUpQuestions', 'problemDiscovery'])
  return syncDerived(item, now).item
}
