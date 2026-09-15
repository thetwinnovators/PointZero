// The agent that reads the mailbox.
//
// Two things here are easy to get wrong and expensive to get wrong:
//
//   1. No match is an ANSWER. Every other agent in this system treats "I found
//      nothing" as a shortfall, because for a web search it is — the search
//      failed to reach the subject. For a mailbox search over a working
//      connection it is the reply to the question. Reporting it as a block
//      would turn a correct "no, you didn't get that email" into a fault and
//      send the task round again looking for mail that does not exist.
//
//   2. The read is asked for, every time. Not gated once and remembered: what
//      an agent sees in a mailbox cannot be un-seen, and it ends up in the run
//      record. The request has to name the exact query, or it is asking for a
//      blank cheque against the most personal thing the system can reach.

import { describe, it, expect } from 'vitest'
import {
  createFlowInboxAgent, mailQueryFor, summaryPrompt,
  FLOW_INBOX_DEFINITION, MAX_SUMMARIES,
} from '../flowInboxAgent.js'
import type { AgentContext } from '../../contracts/index.js'

const ctx = (objective: string, stepOrder = 2): AgentContext => ({
  task: {
    id: 'task_1', title: objective, type: 'mailbox_lookup', objective,
    requestedBy: 'user', status: 'running', priority: 'medium',
    childTaskIds: [], goalIds: [], relatedEntityIds: [], inputs: {},
    requiredPermissions: [], dependencies: [], attempts: 1,
    currentStepId: 'step_x', createdAt: '', updatedAt: '',
  },
  taskObjective: objective,
  plan: {
    id: 'plan_1', objective, goalIds: [], constraints: [], requiredApprovals: [],
    status: 'active', revisions: [], createdAt: '', updatedAt: '',
    steps: [{
      id: 'step_x', order: stepOrder, objective: 'step', requiredToolIds: [],
      dependsOnStepIds: [], completionCriteria: [], status: 'running',
      createdAt: '', updatedAt: '',
    }],
  } as any,
  goals: [], relevantMemoryIds: [], relevantGraphEntityIds: [], relevantEvidenceIds: [],
  evidence: [], priorOutputs: {}, permissions: [], tools: [], constraints: [],
})

const thread = (over: Record<string, unknown> = {}) => ({
  threadId: 't1', subject: 'Who solved Navier-Stokes?',
  from: 'The Frontier <hello@deeperlearning.producthunt.com>',
  date: 'Tue, 15 Sep 2026 22:10:17 +0000', snippet: 'Math has a scandal', ...over,
})

/** Search only: no body reader, no model. The pre-summary shape. */
const agent = (threads: any[] = [thread()]) =>
  createFlowInboxAgent({ searchMailbox: async () => ({ threads }) })

/** The full thing: search, open, summarise. */
const summarising = (over: Record<string, any> = {}) => createFlowInboxAgent({
  searchMailbox: async () => ({ threads: over.threads ?? [thread()] }),
  readMailText: over.readMailText ?? (async () => ({ text: 'A long newsletter about maths.', truncated: false })),
  summarise: over.summarise ?? (async () => ({ text: 'A newsletter covering a maths result.', model: 'qwen3:8b' })),
})

// ── The query ────────────────────────────────────────────────────────────────

describe('mailQueryFor', () => {
  // The whole question, usually. Passing the English sentence to Gmail matches
  // its words against message bodies and returns unrelated mail.
  it('turns a named address into a from: search', () => {
    expect(mailQueryFor('see if I got any emails from hello@deeperlearning.producthunt.com'))
      .toBe('from:hello@deeperlearning.producthunt.com')
  })

  it('reads the direction from the wording when the user sent it', () => {
    expect(mailQueryFor('did I send anything to greg@example.com')).toBe('from:greg@example.com')
    expect(mailQueryFor('emails I sent to greg@example.com')).toBe('to:greg@example.com')
  })

  // The scaffolding of the request is not the thing being searched for.
  it('strips the question and keeps the subject when no address is given', () => {
    const q = mailQueryFor('see if I got any emails about the Series A term sheet')
    expect(q).toContain('Series A term sheet')
    expect(q).not.toMatch(/\bsee\b|\bemails\b|\bgot\b/i)
  })

  it('returns nothing to search for when the request names nothing', () => {
    expect(mailQueryFor('check my email')).toBe('')
  })
})

// ── Asking ───────────────────────────────────────────────────────────────────

describe('the permission step', () => {
  const ask = () => agent().execute(ctx('emails from hello@deeperlearning.producthunt.com', 1))

  it('waits for approval rather than reading', async () => {
    const r = await ask()
    expect(r.status).toBe('waiting_for_approval')
  })

  it('does not touch the mailbox while it is asking', async () => {
    let called = 0
    const a = createFlowInboxAgent({
      searchMailbox: async () => { called++; return { threads: [] } },
    })
    await a.execute(ctx('emails from x@y.com', 1))
    expect(called).toBe(0)
  })

  // A request saying "search your mail" is a blank cheque. The exact query is
  // the thing being approved.
  it('names the exact search in the request', async () => {
    const r = await ask()
    const req = r.approvalRequests![0]!
    expect(req.title).toContain('from:hello@deeperlearning.producthunt.com')
    expect(req.proposedAction).toMatchObject({ query: 'from:hello@deeperlearning.producthunt.com' })
  })

  it('says what it can and cannot see', async () => {
    const d = (await ask()).approvalRequests![0]!.description!
    expect(d).toMatch(/sender, subject and date/i)
    expect(d).toMatch(/does not open attachments/i)
    expect(d).toMatch(/cannot send, draft, delete/i)
  })

  // A plan shape nobody anticipated must not skip the asking.
  it('asks when there is no plan to read a step from', async () => {
    const c = ctx('emails from x@y.com')
    const r = await agent().execute({ ...c, plan: undefined, task: { ...c.task, currentStepId: undefined } })
    expect(r.status).toBe('waiting_for_approval')
  })
})

// ── Reading ──────────────────────────────────────────────────────────────────

describe('the read step', () => {
  it('reports what it found', async () => {
    const r = await agent().execute(ctx('emails from hello@deeperlearning.producthunt.com'))
    expect(r.status).toBe('completed')
    expect(r.summary).toMatch(/1 thread\(s\) match/)
    expect((r.outputs as any).matched).toBe(1)
  })

  // The distinction this agent exists to keep. An empty web search means the
  // search missed; an empty mailbox search over a live connection is the
  // answer to the question that was asked.
  it('treats no match as an answer, not a shortfall', async () => {
    const r = await agent([]).execute(ctx('emails from nobody@nowhere.example'))
    expect(r.status).toBe('completed')
    expect(r.shortfall).toBeUndefined()
    expect(r.summary).toMatch(/an answer rather than a failure to look/)
  })

  it('says a missing connection is a missing connection, not an empty inbox', async () => {
    const r = await createFlowInboxAgent({}).execute(ctx('emails from x@y.com'))
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/No mailbox is connected/)
    // Connecting an account is a person's job; waiting will not do it.
    expect(r.shortfall!.selfClearing).toBe(false)
  })

  // The other direction: a thrown call has not answered yet, and a token
  // refresh or a network blip really does clear.
  it('lets a failed call clear by itself', async () => {
    const a = createFlowInboxAgent({ searchMailbox: async () => { throw new Error('token expired') } })
    const r = await a.execute(ctx('emails from x@y.com'))
    expect(r.status).toBe('blocked')
    expect(r.shortfall!.selfClearing).toBe(true)
  })

  it('blocks when the request named nothing to search for', async () => {
    const r = await agent().execute(ctx('check my email'))
    expect(r.status).toBe('blocked')
    expect(r.shortfall!.selfClearing).toBe(false)
  })

  it('says when the list it is showing is capped', async () => {
    const r = await agent(Array.from({ length: 20 }, () => thread())).execute(ctx('emails from x@y.com'))
    expect(r.assumptions!.join(' ')).toMatch(/Capped at 20/)
  })

  // The assumption line has to track what actually happened. This build has no
  // body reader, so it says so rather than carrying the summarised wording.
  it('says nothing was summarised when nothing was', async () => {
    const r = await agent().execute(ctx('emails from x@y.com'))
    expect(r.assumptions!.join(' ')).toMatch(/no message was summarised/i)
    expect(r.assumptions!.join(' ')).not.toMatch(/WRITTEN by the local model/)
  })
})

// ── Summaries ────────────────────────────────────────────────────────────────
//
// A summary is WRITTEN by a model from the message; the sender and subject
// beside it are READ off the message. Only one of those can be wrong, and they
// render identically unless something keeps them apart. Everything here is
// about keeping them apart.

describe('summarising what it found', () => {
  const rowsOf = async (a: ReturnType<typeof summarising>) =>
    (await a.execute(ctx('emails from x@y.com'))).outputs!.threads as any[]

  it('writes a summary and names the model that wrote it', async () => {
    const [row] = await rowsOf(summarising())
    expect(row.summary).toMatchObject({
      state: 'written',
      text: 'A newsletter covering a maths result.',
      model: 'qwen3:8b',
    })
  })

  it('keeps the read facts beside the written one', async () => {
    const [row] = await rowsOf(summarising())
    expect(row.subject).toBe('Who solved Navier-Stokes?')
    expect(row.from).toContain('hello@deeperlearning.producthunt.com')
  })

  // The substitution this whole shape exists to refuse. A snippet is the first
  // few words of the mail; dropped where a summary goes it reads as one, and a
  // summarised message becomes indistinguishable from an unsummarised one.
  it('NEVER falls back to the preview line when the model fails', async () => {
    const [row] = await rowsOf(summarising({
      summarise: async () => { throw new Error('ollama is not running') },
    }))
    expect(row.summary.state).toBe('unavailable')
    expect(row.summary.text).toBeUndefined()
    expect(JSON.stringify(row.summary)).not.toContain('Math has a scandal')
  })

  it('says so when no model is configured at all', async () => {
    const a = createFlowInboxAgent({
      searchMailbox: async () => ({ threads: [thread()] }),
      readMailText: async () => ({ text: 'body' }),
    })
    const rows = (await a.execute(ctx('emails from x@y.com'))).outputs!.threads as any[]
    expect(rows[0].summary).toMatchObject({ state: 'unavailable' })
  })

  it('says so when the message could not be opened', async () => {
    const [row] = await rowsOf(summarising({
      readMailText: async () => { throw new Error('404') },
    }))
    expect(row.summary.state).toBe('unavailable')
    expect(row.summary.reason).toMatch(/could not be opened/)
  })

  // Feeding a model nothing and printing what it says would be inventing the
  // contents of an email.
  it('does not summarise a message with no readable text', async () => {
    const [row] = await rowsOf(summarising({ readMailText: async () => ({ text: '   ' }) }))
    expect(row.summary).toMatchObject({ state: 'not_read' })
    expect(row.summary.reason).toMatch(/no readable text/)
  })

  // Reading forty emails to answer "did anything arrive from X" is far more
  // than the question asked. The rows past the cap say why they have none.
  it('caps how many it opens, and says the rest were not opened', async () => {
    const many = Array.from({ length: MAX_SUMMARIES + 3 }, (_, i) => thread({ threadId: `t${i}` }))
    const rows = await rowsOf(summarising({ threads: many }))
    expect(rows.filter((r) => r.summary.state === 'written')).toHaveLength(MAX_SUMMARIES)
    const rest = rows.slice(MAX_SUMMARIES)
    expect(rest.every((r) => r.summary.state === 'not_read')).toBe(true)
    expect(rest[0].summary.reason).toMatch(new RegExp(`first ${MAX_SUMMARIES}`))
  })

  // The message text was opened, summarised and dropped. Writing it into
  // outputs would move the whole contents of the mail into a permanent record.
  it('does not keep the message text it read', async () => {
    const out = (await summarising({
      readMailText: async () => ({ text: 'SECRET BODY CONTENT' }),
    }).execute(ctx('emails from x@y.com'))).outputs!
    expect(JSON.stringify(out)).not.toContain('SECRET BODY CONTENT')
  })

  it('tells the reader which half can be wrong', async () => {
    const r = await summarising().execute(ctx('emails from x@y.com'))
    expect(r.assumptions!.join(' ')).toMatch(/WRITTEN by the local model/)
    expect(r.assumptions!.join(' ')).toMatch(/READ off the message/)
  })

  it('warns when a summary is missing rather than letting it pass unremarked', async () => {
    const r = await summarising({
      summarise: async () => { throw new Error('down') },
    }).execute(ctx('emails from x@y.com'))
    expect(r.risks!.join(' ')).toMatch(/not a summary of it/)
  })

  // Search without a body reader is a valid deployment, and must still answer.
  it('still lists the mail when nothing can open it', async () => {
    const r = await agent().execute(ctx('emails from x@y.com'))
    expect(r.status).toBe('completed')
    expect((r.outputs!.threads as any[])[0].summary.state).toBe('not_read')
  })
})

describe('the summary prompt', () => {
  // A model asked to summarise an email will happily answer the question it
  // thinks you meant. Advice and inference arrive in the record looking exactly
  // as reliable as the subject line.
  it('asks for description only, not inference or advice', () => {
    const p = summaryPrompt('Invoice overdue', 'body text')
    expect(p).toMatch(/Do not infer intent/)
    expect(p).toMatch(/do not give advice/)
    expect(p).toMatch(/not in the text/i)
  })

  it('gives the model the subject and the body', () => {
    const p = summaryPrompt('Invoice overdue', 'the body')
    expect(p).toContain('Invoice overdue')
    expect(p).toContain('the body')
  })
})

// ── The approval says what will happen ───────────────────────────────────────

describe('the approval matches what the agent does', () => {
  const req = async () =>
    (await summarising().execute(ctx('emails from x@y.com', 1))).approvalRequests![0]!

  // Consent obtained for one thing and used for another is the worst failure
  // available here. The description said "cannot open message bodies" before
  // the agent started opening them, and had to change with the behaviour.
  it('says bodies will be opened, because they will', async () => {
    const d = (await req()).description!
    expect(d).toMatch(/OPEN AND READ/)
    expect(d).not.toMatch(/cannot open message bodies/)
  })

  it('says the summarising happens on this machine', async () => {
    expect((await req()).description!).toMatch(/local model on this machine/)
    expect((await req()).description!).toMatch(/nothing is sent to any outside service/)
  })

  it('says the text is not stored', async () => {
    expect((await req()).description!).toMatch(/summarised and discarded, not stored/)
  })

  it('still promises what it still cannot do', async () => {
    const d = (await req()).description!
    expect(d).toMatch(/does not open attachments/)
    expect(d).toMatch(/cannot send, draft, delete/)
  })

  it('names the risk that a summary can be wrong', async () => {
    expect((await req()).risks!.join(' ')).toMatch(/can be wrong about what the message said/)
  })
})

// ── What it will and will not take ───────────────────────────────────────────

describe('what it claims', () => {
  const can = (objective: string, type = 'lookup') =>
    createFlowInboxAgent().canHandle({ type, objective } as any)

  it('takes questions about the mailbox', () => {
    expect(can('see if I got any emails from hello@deeperlearning.producthunt.com')).toBe(true)
    expect(can('how many emails did I receive from higgsfield')).toBe(true)
    expect(can('anything in my inbox from the accountant')).toBe(true)
  })

  // It has no writable scope, so claiming this would be claiming work it
  // structurally cannot do — and the task would block after looking capable.
  it('refuses to send, draft or reply', () => {
    expect(can('send an email to greg@example.com')).toBe(false)
    expect(can('draft a reply to the accountant')).toBe(false)
    expect(can('forward that email to my co-founder')).toBe(false)
  })

  it('leaves research alone', () => {
    expect(can('what do scheduling platforms charge providers in 2026')).toBe(false)
  })

  // Not a promise in a comment: there is no writable scope for a send to live
  // in, which is what makes "never sends" true of the registry rather than of
  // this file's intentions.
  it('has no writable scope at all', () => {
    expect(FLOW_INBOX_DEFINITION.writableScopes).toEqual([])
    expect(FLOW_INBOX_DEFINITION.requiredPermissionLevel).toBe('user_approval')
  })
})
