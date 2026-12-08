// daemon/src/pointzero/report/clientMarkdown.ts
//
// The client report as Markdown, in the same order as the PDF (report redesign,
// user 2026-12-07): summary, background, findings, journeys, next steps,
// risks, then Compiled questions. Each chart becomes its takeaway and its data
// table. The full records stay in the PDF and HTML appendix; the app's own
// Markdown export has them too.

import { maskProject, compiledQuestions } from './clientPdf.js'
import {
  findings as pickFindings, summary, recommendations, risks, openQuestions, CONFIDENCE_NOTE, type Confidence,
} from './clientStory.js'
import { briefChart, matrixChart, riskChart, journeyCharts, stakeholderChart, planChart, conflictChart, type Figure } from './charts.js'

type Rec = Record<string, any>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '–'

function figure(f: Figure): string[] {
  const L = [`### ${f.title}`, '', f.takeaway, '']
  if (f.table.rows.length) {
    L.push(`| ${f.table.head.map(cell).join(' | ')} |`, `| ${f.table.head.map(() => '---').join(' | ')} |`)
    for (const r of f.table.rows) L.push(`| ${r.map(cell).join(' | ')} |`)
    L.push('', `_${f.caption}_`, '')
  }
  return L
}

// Compiled questions (user, 2026-12-08): every accepted question, grouped by
// who to ask. The same wording as the app's compiledQuestionsMarkdown.
const Q_STATUS: Record<string, string> = { open: 'Open', asked: 'Asked', answered: 'Answered', 'not-needed': 'Not needed' }
const Q_METHOD: Record<string, string> = { meeting: 'In the meeting', interview: 'Interview', survey: 'Survey', data: 'Data pull', usability: 'Usability test', documents: 'Documents', spike: 'Technical spike' }
const Q_AUDIENCE: Record<string, string> = { business: 'Business', users: 'Users', team: 'Team', ux: 'UX and brand', technical: 'Technical', workflow: 'Workflow' }
function compiledMarkdown(it: Rec): string[] {
  const c = compiledQuestions(it as never)
  if (!c.total && !c.drafts) return []
  const left = c.drafts ? ` ${c.drafts} Agent .0 ${c.drafts === 1 ? 'draft is' : 'drafts are'} left out until you accept ${c.drafts === 1 ? 'it' : 'them'}.` : ''
  const L = ['## Compiled questions', '', `Every question in Questions to ask, grouped by who to ask: ${c.total} ${c.total === 1 ? 'question' : 'questions'}, ${c.open} open, ${c.answered} answered.${left}`, '']
  for (const g of c.groups) {
    L.push(`### ${g.who}`, '')
    if (g.suggested) L.push(`_Suggested: ${g.suggested}._`, '')
    for (const q of g.questions) {
      const meta = [Q_AUDIENCE[str(q['audience'])] ?? 'Business', Q_STATUS[str(q['status'])] ?? 'Open', Q_METHOD[str(q['method'])]].filter(Boolean).join(', ')
      L.push(`- ${str(q['text'])} (${meta})`)
      if (q['status'] === 'answered' && str(q['answer'])) L.push(`  - Answer: ${str(q['answer'])}${str(q['answeredBy']) ? ` (${str(q['answeredBy'])})` : ''}`)
    }
    L.push('')
  }
  return L
}

export function renderClientMarkdown(raw: Rec, generatedAt: string): string {
  const it = maskProject(raw as never) as Rec
  const p = (it['clientProfile'] ?? {}) as Rec
  const fs = pickFindings(it)
  const s = summary(it, fs)
  const L: string[] = [`# ${str(it['title']) || 'Client project'}`, '', `Discovery report, made by PointZero on ${generatedAt}. Everything here is a hypothesis until the client or real users confirm it.`, '']
  L.push('## Summary', '', ...s.paragraphs.flatMap((x) => [x, '']))
  if (s.fromStory) L.push('_Wording drafted by Agent .0 and reviewed by you; the facts come from the project._', '')
  L.push('**How sure we are**', '', ...(['Verified', 'Likely', 'Unverified', 'Ruled out'] as Confidence[]).map((c) => `- **${c}**: ${CONFIDENCE_NOTE[c]}`), '')
  L.push('## Background and scope', '')
  for (const [k, label] of [['problemClient', "The problem, in the client's words"], ['asked', 'What the client asked for'], ['success', 'What success looks like'], ['deadlines', 'Timing and constraints']]) {
    L.push(`### ${label}`, '', str(p[k!]) && !/^n\/?a$/i.test(str(p[k!])) ? str(p[k!]) : '_Not recorded._', '')
  }
  L.push(...figure(briefChart(it)), ...figure(stakeholderChart(it)))
  L.push('## What we found', '')
  if (!fs.length) L.push('_Not completed: findings come from accepted hypotheses._', '')
  for (const f of fs) {
    L.push(`### ${f.n}. ${f.headline}`, '', `**${f.confidence}**${f.risk ? ` · ${f.risk} risk` : ''}`, '')
    L.push(`- **Evidence:** ${f.evidence.join(' ')}`, `- **Why it matters:** ${f.why.join(' ') || '_Not recorded._'}`, `- **What to do:** ${f.todo.join(' ')}`)
    if (f.gaps.length) L.push(`- **Gaps:** _${f.gaps.join(' ')}_`)
    L.push('')
  }
  L.push(...figure(riskChart(it, fs)), ...figure(matrixChart(it)))
  const journeys = journeyCharts(it), conflicts = conflictChart(it)
  if (journeys.length || conflicts.points) L.push('## Journeys and tensions', '', ...journeys.flatMap(figure), ...figure(conflicts))
  L.push('## What to do next', '', '| Step | Effort | Based on |', '| --- | --- | --- |', ...recommendations(it, fs).map((r) => `| ${cell(r.text)} | ${cell(r.effort)} | ${cell(r.basis)} |`), '')
  L.push(...figure(planChart(it)))
  const rs = risks(it), qs = openQuestions(it)
  L.push('## Risks and open questions', '', '### Risks', '', ...(rs.length ? rs.map((r) => `- **${r.text}** ${r.why}`) : ['_No high risks are open._']), '')
  L.push('### Open questions', '', ...(qs.length ? qs.map((q) => `- ${q}`) : ['_None recorded._']), '')
  L.push(...compiledMarkdown(it))
  return L.join('\n')
}
