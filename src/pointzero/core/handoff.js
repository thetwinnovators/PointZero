// src/pointzero/core/handoff.js — the implementation prompts on the Build
// page (user, 2026-12-02): an ordered set of prompts to paste into Claude Code
// or any other coding tool, to build the project's v1 one step at a time.
//
// Code writes them, not the model, from what the project recorded: the lead
// solution concept and its v1 scope, the pain points it relieves, the success
// signal, the assumptions not yet tested, and the technical specification if
// one was written. Nothing is invented: where the record has nothing, the
// prompt tells the coding tool to ask rather than guess; with no recorded v1
// scope, the tool proposes one and waits for your yes before building. A capability's
// acceptance criteria are not recorded, so each build prompt asks the tool to
// write them as tests and show them before writing the feature.

import { ideaName } from './buildKit.js'

/** The coding tools, and the file each reads its standing instructions from. */
export const TOOLS = [
  { value: 'claude-code', label: 'Claude Code', file: 'CLAUDE.md' },
  { value: 'cursor', label: 'Cursor', file: '.cursor/rules/project.mdc' },
  { value: 'copilot', label: 'GitHub coding agent', file: '.github/copilot-instructions.md' },
  { value: 'other', label: 'Another IDE or agent', file: 'AGENTS.md' },
]
export const toolOf = (value) => TOOLS.find((t) => t.value === value) ?? TOOLS[0]

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (a) => (Array.isArray(a) ? a : [])
/** The longest a pasted document may be inside a prompt, so a prompt stays pasteable. */
export const DOC_LIMIT = 6000
const clip = (t, n = DOC_LIMIT) => (t.length > n ? `${t.slice(0, n).trimEnd()}\n\n[Cut at ${n} characters; the rest is in PointZero.]` : t)

/**
 * The v1 scope as separate capabilities: one per line, numbered item or
 * semicolon. A scope written as one sentence stays one capability.
 */
export function scopeItems(scope) {
  const s = str(scope)
  if (!s) return []
  const clean = (x) => x.replace(/^\s*(?:[-*•]|\(?\d+[.)])\s*/, '').replace(/[.;]\s*$/, '').trim()
  let parts = s.split(/\n+/)
  if (parts.length < 2) parts = s.split(/(?:^|\s)\(?\d+[.)]\s+/)
  if (parts.filter((p) => p.trim()).length < 2) parts = s.split(/;\s*/)
  return parts.map(clean).filter(Boolean)
}

const SEVERITY = { critical: 0, significant: 1, minor: 2 }
function painPoints(item) {
  return list(item?.stage2).filter((p) => str(p?.title))
    .sort((a, b) => (SEVERITY[a.severity] ?? 3) - (SEVERITY[b.severity] ?? 3))
}

/** Whether there is anything to build. The reason says what is missing. */
export function handoffReadiness(item) {
  const lead = list(item?.stage3).find((s) => str(s?.title))
  if (!lead) return { ok: false, reason: 'The analysis has no solution concept yet (Ideate, stage 3), so there is nothing to build. Run the analysis first.' }
  // Local models often leave v1 scope out; then the prompts have the coding
  // tool propose one and wait for your yes, rather than refusing.
  return { ok: true, lead, scoped: !!str(lead.v1Scope) }
}

/**
 * The launch readiness tasks, in order (user, 2026-12-08: tasks first, each
 * with its purpose and subtasks, then the AI prompt that builds it). Each is
 * { id, title, purpose, why, subtasks, text }; `text` is the AI prompt.
 * `verdict` is the code-computed verdict word (BUILD, VALIDATE, …) or null.
 */
export function implementationPrompts(item, { tool = 'claude-code', verdict = null } = {}) {
  const ready = handoffReadiness(item)
  if (!ready.ok) return { ok: false, reason: ready.reason, prompts: [] }
  const { lead } = ready
  const t = toolOf(tool)
  const name = ideaName(item)
  const who = str(item?.stage1?.who?.primary) || str(item?.stage1?.who)
  const pains = painPoints(item)
  const addressed = pains.filter((p) => list(lead.addressesPainIds).includes(p.id))
  const caps = scopeItems(lead.v1Scope)
  const outOfScope = list(lead.outOfScope ?? item?.nonGoals).map(str).filter(Boolean)
  const assumptions = list(item?.stage6?.assumptions).map(str).filter(Boolean)
  const spec = str(item?.techSpecNotes)
  const signal = str(lead.successSignal)
  const notBuild = verdict && verdict !== 'BUILD'

  // ── 1. The brief, saved as the tool's standing instructions ────────────────
  const B = []
  B.push(`# ${name}`, '')
  B.push('Standing instructions for building this project. Written by PointZero from the project\'s analysis; read it before every task.', '')
  B.push('## What we are building', '', str(lead.pitch) || lead.title, '')
  if (str(lead.mechanism)) B.push(`How it works: ${str(lead.mechanism)}`, '')
  B.push('## The problem', '', str(item?.problemStatement) || 'Not recorded.', '')
  B.push('## Who it is for (v1)', '', who || 'Not recorded. Ask me before designing for a particular user.', '')
  const painList = addressed.length ? addressed : pains.slice(0, 5)
  if (painList.length) {
    B.push('## Pain points it must relieve', '')
    for (const p of painList) B.push(`- ${p.title}${p.severity ? ` (${p.severity})` : ''}${str(p.description) ? `: ${str(p.description)}` : ''}`)
    B.push('')
  }
  B.push('## v1 scope: build only this', '')
  if (caps.length) caps.forEach((c, i) => B.push(`${i + 1}. ${c}`))
  else B.push('Not recorded yet. It is agreed in the next step and added here; until then, build nothing.')
  B.push('')
  B.push('## Not in v1', '')
  if (outOfScope.length) for (const o of outOfScope) B.push(`- ${o}`)
  else B.push('Nothing was recorded as out of scope. Treat anything not listed in the v1 scope as out of scope, and ask before adding it.')
  B.push('')
  B.push('## How we will know it worked', '', signal || 'No success signal recorded. Ask me what to measure before adding analytics.', '')
  if (assumptions.length) {
    B.push('## Assumptions not yet tested', '', 'The product rests on these. Do not write copy, data or features that treat them as fact.', '')
    for (const a of assumptions) B.push(`- ${a}`)
    B.push('')
  }
  if (notBuild) B.push('## Status', '', `PointZero's verdict is ${verdict.charAt(0) + verdict.slice(1).toLowerCase()}, not Build: the evidence does not yet support a full product. Build the smallest version that can test the assumptions above.`, '')
  B.push('## Working rules', '')
  B.push('- Build only what the v1 scope lists. Ask before adding a feature, a dependency or a third-party service.')
  B.push('- Work in small steps. After each one, run the tests and tell me what changed.')
  B.push('- Write the tests for a capability before the capability, and show them to me first.')
  B.push('- Never invent user data, quotes, prices or metrics. Use clearly fake sample data and label it.')
  B.push('- Keep secrets out of the code and out of version control.')
  B.push('- When something in this file is unclear or missing, ask me instead of guessing.')
  const brief = B.join('\n')

  const prompts = []
  prompts.push({
    id: 'brief',
    title: `Save the project brief as ${t.file}`,
    purpose: `${t.label} reads this file before every task, so every later prompt can stay short.`,
    why: 'Every later prompt assumes the tool knows the project. Saving the brief once keeps the prompts short and stops the tool drifting from the scope.',
    subtasks: [`Create ${t.file} at the root of the repository`, 'Paste the brief exactly as written', 'Check the tool replies "Saved" and has built nothing yet'],
    text: [`Create the file \`${t.file}\` at the root of this repository with exactly the content between the lines below. Do not change it and do not start building yet. Reply with "Saved" when it is done.`, '', '---', brief, '---'].join('\n'),
  })

  // ── 2. Plan and set up ───────────────────────────────────────────────────────
  prompts.push({
    id: 'setup',
    title: 'Plan the build and set up the project',
    purpose: spec ? 'Follows your technical specification.' : 'No technical specification was written, so the tool proposes a stack and waits for your yes.',
    why: spec
      ? 'A project that runs and tests is the base every capability is built on. Your specification sets the stack, so the tool does not choose one for you.'
      : 'A project that runs and tests is the base every capability is built on. No specification was written, so you approve the stack before anything is installed.',
    subtasks: [spec ? 'Check the stack follows your specification' : 'Approve the proposed stack', 'The folder structure', 'Commands to run the app and the tests', 'One passing placeholder test', 'A README that says how to start it', 'A numbered plan, one step per v1 capability'],
    text: [
      `Read \`${t.file}\`.`,
      '',
      spec
        ? ['Use this technical specification for the stack, data model and structure. Where it conflicts with the brief, the brief wins; tell me about the conflict.', '', '---', clip(spec), '---'].join('\n')
        : 'Propose a stack that a small team can run and maintain for this v1, in a short list with one reason each. Wait for my yes before installing anything.',
      '',
      'Then set up the project: the folder structure, the commands to run it and to run the tests, one passing placeholder test, and a README that says how to start it. Do not build any v1 capability yet.',
      '',
      `Finish with a numbered plan with one step per v1 capability in \`${t.file}\`, in the order you would build them, and what each step depends on.`,
    ].join('\n'),
  })

  // ── 3. One prompt per capability ─────────────────────────────────────────────
  // With no recorded scope: agree it first, then one repeatable build prompt.
  if (!caps.length) {
    prompts.splice(1, 0, {
      id: 'scope',
      title: 'Agree the v1 scope',
      purpose: 'The analysis recorded no v1 scope, so the tool proposes one and waits for your yes.',
      why: 'A build without an agreed scope grows in every direction. Agreeing it first gives every later task a boundary.',
      subtasks: ['Review the proposed capabilities, at most three', 'Check what it leaves out of v1', 'Agree the list or change it', `See it written into ${t.file}`],
      text: [
        `Read \`${t.file}\`. Its v1 scope is not recorded yet.`,
        '',
        'Propose a v1 scope of at most three capabilities: the smallest product that relieves the pain points in the brief for the v1 user. One line each, and one line on why it is needed. Then list what you would leave out of v1.',
        '',
        `Wait for my yes or my changes. Then write the agreed list into the "v1 scope" and "Not in v1" sections of \`${t.file}\`, and change nothing else.`,
      ].join('\n'),
    })
    prompts.push({
      id: 'capability-next',
      title: 'Build the next v1 capability',
      purpose: 'Use it once per capability in the agreed scope, in the order of the plan.',
      why: 'Used once per capability in the agreed scope. Writing the tests first means done is agreed with you before any code is written.',
      subtasks: ["Acceptance criteria from the v1 user's point of view", 'Tests that check them, shown to you', 'Your yes before any code', 'The capability built until its tests pass', 'All tests run, with what changed and what was assumed'],
      text: [
        `Read \`${t.file}\`. Build the next v1 capability in the plan that is not built yet. Name it before you start.`,
        '',
        '1. Write its acceptance criteria as a short list, from the point of view of the v1 user, and the tests that check them. Show me both and wait for my yes.',
        '2. Implement the capability until those tests pass. Do not build other capabilities.',
        '3. Run all the tests. Tell me what changed, what you assumed, and anything you could not finish.',
      ].join('\n'),
    })
  }
  caps.forEach((c, i) => {
    prompts.push({
      id: `capability-${i + 1}`,
      title: `Build capability ${i + 1} of ${caps.length}: ${c}`,
      purpose: 'Tests first, shown to you, then the feature.',
      why: `One capability of the v1 scope, ${i + 1} of ${caps.length}. Writing the tests first means done is agreed with you before any code is written.`,
      subtasks: ["Acceptance criteria from the v1 user's point of view", 'Tests that check them, shown to you', 'Your yes before any code', 'The capability built until its tests pass', 'All tests run, with what changed and what was assumed'],
      text: [
        `Read \`${t.file}\`. Build v1 capability ${i + 1} of ${caps.length}: ${c}.`,
        '',
        '1. Write its acceptance criteria as a short list, from the point of view of the v1 user, and the tests that check them. Show me both and wait for my yes.',
        '2. Implement the capability until those tests pass. Do not build other capabilities.',
        '3. Run all the tests. Tell me what changed, what you assumed, and anything you could not finish.',
        painList.length ? `\nKeep in mind the pain points it must relieve: ${painList.map((p) => p.title).join('; ')}.` : '',
      ].filter((x) => x !== '').join('\n'),
    })
  })

  // ── 4. Measure, review, first users ──────────────────────────────────────────
  prompts.push({
    id: 'measure',
    title: 'Measure the success signal',
    purpose: signal ? 'The smallest instrumentation that can show whether v1 works.' : 'No signal was recorded, so the tool asks you what to measure.',
    why: signal
      ? `Without a measure you cannot tell whether v1 works. This adds only what is needed to read the success signal: ${signal}`
      : 'Without a measure you cannot tell whether v1 works. No success signal was recorded, so you decide what to measure first.',
    subtasks: [signal ? 'Confirm the success signal in the brief' : 'Decide the result that would show v1 works', 'The smallest measurement that shows it', 'Your yes before any third-party analytics', 'No personal data that is not needed', 'Where to read the number'],
    text: signal
      ? [`Read \`${t.file}\`. Add the smallest amount of measurement that tells us whether this is true: "${signal}".`, '', 'Prefer counting events in our own database or logs. Ask me before adding any third-party analytics, and never record personal data we do not need. Show me where to read the number.'].join('\n')
      : `Read \`${t.file}\`. It has no success signal yet. Ask me what result would show that v1 works, then add the smallest measurement that can show it. Ask before adding any third-party analytics.`,
  })
  prompts.push({
    id: 'review',
    title: 'Review the build against the brief',
    purpose: 'Finds gaps and anything built that was not asked for.',
    why: 'Before anyone uses it, check the build against what was agreed: missing capabilities, extras nobody asked for, assumptions shown as fact, and security gaps.',
    subtasks: ['Each v1 capability: built, tested, what is missing', 'Each pain point: relieved, and how a user would notice', 'Anything built outside the v1 scope', 'Copy or data that treats an assumption as fact', 'Security: secrets, unchecked input, access checks'],
    text: [
      `Read \`${t.file}\` and review the whole codebase against it. Do not change code in this step.`,
      '',
      '- For each v1 capability: is it built, are its tests passing, and what is missing?',
      '- For each pain point: does the product relieve it, and how would a user notice?',
      '- Is anything built that the v1 scope does not list? Name it.',
      '- Does any copy, sample data or feature treat an untested assumption as fact?',
      '- Any security problems: secrets in code, unchecked input, missing access checks?',
      '',
      'Reply with a list of findings, most important first, each with the file and line.',
    ].join('\n'),
  })
  prompts.push({
    id: 'deploy',
    title: 'Put v1 online',
    purpose: 'Hosting, secrets, error logs and a way back, before real people use it.',
    why: 'v1 has to run where its first users can reach it, with secrets kept safe, problems visible and a way back if a release goes wrong.',
    subtasks: ['Choose where it runs, with your yes', 'Secrets and settings outside the code', 'Errors logged where you can read them', 'A backup and a way to roll back a release', 'A check that the live version works'],
    text: [
      `Read \`${t.file}\`. Help me put v1 online. Do not change any feature in this step.`,
      '',
      '1. Propose where to host it, in a short list with the cost and one reason each. Wait for my yes.',
      '2. Move every secret and setting into environment variables, and list the ones I must set.',
      '3. Make errors visible: log them somewhere I can read, without personal data.',
      '4. Set up a backup of the data and a way to roll back a release, and tell me how to use both.',
      '5. Deploy, then run a short check on the live version and tell me the result.',
    ].join('\n'),
  })
  const next = list(item?.stage6?.next30Days).map(str).filter(Boolean)
  prompts.push({
    id: 'first-users',
    title: 'Get it ready for the first users',
    purpose: next.length ? 'Uses the first-30-days plan from the analysis.' : 'A short checklist for putting v1 in front of people.',
    why: next.length
      ? 'The last step before launch: the code parts of the first-30-days plan from the analysis, and what a first user needs to start.'
      : 'The last step before launch: what has to be true before a real person uses it, and what they need to start.',
    subtasks: [...(next.length ? next.slice(0, 6) : ['How people get access', 'What happens to their data', 'How they report a problem']), 'A README section for first users'],
    text: [
      `Read \`${t.file}\`. Help me put v1 in front of its first users.`,
      '',
      next.length ? ['This is the plan for the first 30 days, from the analysis. Do the parts that are code; for the rest, tell me what I need to do.', '', ...next.map((n, i) => `${i + 1}. ${n}`)].join('\n') : 'Make a short checklist of what has to be true before a real person uses it: how they get access, what happens to their data, how they report a problem.',
      '',
      'Then write the README section a first user would read: what it does, how to start, and how to give feedback.',
    ].join('\n'),
  })

  return { ok: true, name, tool: t, brief, prompts }
}

/** The tasks, their subtasks and their AI prompts as one Markdown file, in order. */
export function promptsMarkdown(result) {
  if (!result?.ok) return ''
  const L = [`# ${result.name}: launch readiness tasks and AI prompts for ${result.tool.label}`, '',
    'Written by PointZero from the project\'s analysis. Do the tasks in order: paste each AI prompt into your coding tool and check the result before the next.', '']
  result.prompts.forEach((p, i) => {
    L.push(`## ${i + 1}. ${p.title}`, '', `_${p.purpose}_`, '')
    if (p.why) L.push(`**Purpose:** ${p.why}`, '')
    if (p.subtasks?.length) L.push('**Subtasks:**', '', ...p.subtasks.map((x) => `- [ ] ${x}`), '')
    L.push('**AI prompt:**', '', '````text', p.text, '````', '')
  })
  return L.join('\n')
}
