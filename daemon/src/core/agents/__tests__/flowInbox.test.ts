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
  createFlowInboxAgent, mailQueryFor, FLOW_INBOX_DEFINITION,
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

const agent = (threads: any[] = [thread()]) =>
  createFlowInboxAgent({ searchMailbox: async () => ({ threads }) })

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
    expect(d).toMatch(/sender, subject, date/i)
    expect(d).toMatch(/cannot open message bodies/i)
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

  it('says it read no message body', async () => {
    const r = await agent().execute(ctx('emails from x@y.com'))
    expect(r.assumptions!.join(' ')).toMatch(/no message body was opened/i)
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
