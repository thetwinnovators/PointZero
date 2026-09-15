// daemon/src/core/agents/flowInboxAgent.ts
//
// Answers questions about the user's own mailbox.
//
// ── Why this is an agent and not a line in Flow Research ─────────────────────
//
// "See if I got any emails from X" and "find out what scheduling platforms
// charge" look alike and are not alike. The first is a lookup against one
// connected account that either holds the answer or does not; the second is a
// search of the open web, where the answer is assembled from sources that
// disagree. Handing the first to a research agent is what produced a task that
// searched the public internet for the contents of a private inbox, seven
// times, and correctly found nothing each time.
//
// ── Every read is asked for ──────────────────────────────────────────────────
//
// The mailbox is the most personal thing this system can reach, and unlike the
// web it cannot be un-read: whatever an agent sees enters runs, events and
// potentially evidence. So the permission is not granted once and remembered —
// it is requested per search, naming the exact query, and the search does not
// happen until a person says yes.
//
// That is why the work is a two-step plan rather than one execute() that
// prompts. The orchestrator resumes an approved task by completing the step
// that was waiting and advancing to the next, so "ask" and "read" have to be
// different steps or the approval has nowhere to land — a single step would
// re-run from the top and ask again, forever.
//
// ── What it reads, and what it cannot ────────────────────────────────────────
//
// Sender, subject, date and snippet. Not bodies, not attachments. The adapter
// is called with Gmail's `metadata` format, so this is a property of the
// request rather than a promise about what gets discarded afterwards — and
// `writableScopes` is empty, so nothing here can send, draft, delete or even
// mark a message read.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'

/** One thread, as little of it as answers the question. */
export interface MailboxThread {
  threadId?: string | null
  subject?: string | null
  from?: string | null
  date?: string | null
  snippet?: string | null
}

export interface InboxDeps {
  /** Metadata-only search over the user's mail. Absent when Google is not
   *  connected, which is reported as not set up rather than as no mail. */
  searchMailbox?: (params: { query: string; maxResults?: number }) => Promise<{ threads: MailboxThread[] }>
}

export const FLOW_INBOX_DEFINITION: AgentDefinition = {
  id: 'flow-inbox',
  name: 'Flow Inbox',
  shortName: 'Inbox',
  category: 'domain',
  maturity: 'prototype',
  description: 'Answers questions about your mailbox. Reads only what you approve, and never sends.',
  capabilities: ['mailbox_lookup'],
  readableScopes: ['mail:metadata'],
  // Structural, not a promise: there is no writable scope for this agent to
  // reach, so "never sends" is enforced by the registry rather than by this
  // file remembering not to.
  writableScopes: [],
  requiredPermissionLevel: 'user_approval',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: true,
  toolIds: ['mailbox'],
  status: 'available',
}

const MAX_THREADS = 20

/**
 * The search string, from the question.
 *
 * Gmail's own operators are the target, and an address in the question is the
 * whole query when there is one — `from:x@y.com` answers "did I get anything
 * from X" exactly, where passing the English sentence through would match the
 * words in it against message bodies and return unrelated mail.
 */
export function mailQueryFor(objective: string): string {
  const text = String(objective ?? '')
  const address = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0]
  if (address) {
    // "to me from X" and "X sent me" are the same request. Direction is taken
    // from the wording, and `from:` is the default because that is what people
    // mean when they name one address.
    const sentByUser = /\b(i|we)\s+(sent|emailed|wrote)\b/i.test(text)
    return `${sentByUser ? 'to' : 'from'}:${address}`
  }
  // No address: strip the question's scaffolding and search what is left. Words
  // like "see if I got any emails" describe the request rather than the mail.
  const stripped = text
    .replace(/\b(see|check|find out|look|tell me)\b/gi, ' ')
    .replace(/\b(if|whether|any|my|me|i|the|from|in|inbox|mailbox|email|emails|mail|got|have|received|did|do)\b/gi, ' ')
    .replace(/[^\w@.+-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped
}

/** Whether this step is the one that asks, or the one that reads. */
function isPermissionStep(context: AgentContext): boolean {
  const step = context.plan?.steps.find((s) => s.id === context.task.currentStepId)
  // Step order, not wording. A plan without steps has nobody to ask on behalf
  // of, so it asks first — the safe direction when the shape is unexpected.
  return !step || step.order <= 1
}

const describe = (t: MailboxThread) =>
  `${t.date ? `${t.date} — ` : ''}${t.from ?? 'unknown sender'}: ${t.subject || '(no subject)'}`

export function createFlowInboxAgent(deps: InboxDeps = {}): FlowAgentCapability {
  return {
    definition: FLOW_INBOX_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      if (/mailbox_lookup/.test(text)) return true
      // A question about mail, rather than a question that mentions mail. "Send
      // an email to X" is not this agent's work and must not be claimed — it
      // has no writable scope to do it with.
      if (/\b(send|draft|reply|forward|compose)\b/.test(text)) return false
      return /\b(email|emails|e-mail|inbox|mailbox|mail)\b/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const objective = context.taskObjective || context.task.objective
      const query = mailQueryFor(objective)

      if (!query) {
        return {
          status: 'blocked',
          summary: 'Nothing in the request named what to look for in the mailbox.',
          outputs: {},
          shortfall: {
            kind: 'evidence',
            needed: 'a sender, subject or phrase to search the mailbox for',
            had: `"${objective.slice(0, 80)}", which names no search term`,
            // Rewording the request is a person's job; the objective does not
            // change between attempts.
            selfClearing: false,
          },
          nextRecommendedAction: 'Name an address or a phrase to search for.',
        }
      }

      // ── Step one: ask ────────────────────────────────────────────────────
      if (isPermissionStep(context)) {
        return {
          status: 'waiting_for_approval',
          summary: `Asking to search your mailbox for ${query}.`,
          outputs: { query },
          approvalRequests: [{
            title: `Search your mailbox for ${query}`,
            // The exact query, because that is the thing being approved. A
            // request saying "search your mail" would be asking for a blank
            // cheque against the most personal thing here.
            description: `Flow Inbox would run the search "${query}" and read the sender, subject, date `
              + 'and preview line of up to 20 matching threads. It cannot open message bodies or '
              + 'attachments, and it cannot send, draft, delete or mark anything read.',
            // `restricted_action`, not `data_share`: nothing leaves, but a
            // resource that is otherwise out of reach is being opened.
            actionType: 'restricted_action',
            riskLevel: 'medium',
            proposedAction: { tool: 'mailbox', action: 'search', query, maxResults: MAX_THREADS },
            reasonRequired: 'Reading your mailbox is asked for every time rather than granted once — '
              + 'what an agent sees there cannot be un-seen, and it ends up in the run record.',
            risks: ['Subjects and preview lines of matching messages will appear in this task\'s record.'],
          }],
          nextRecommendedAction: 'Approve to run the search, or decline and nothing is read.',
        }
      }

      // ── Step two: read ───────────────────────────────────────────────────
      if (!deps.searchMailbox) {
        return {
          status: 'blocked',
          summary: 'No mailbox is connected, so nothing could be checked.',
          outputs: { query },
          shortfall: {
            kind: 'tool_access',
            needed: 'a connected Google account',
            had: 'no mailbox access configured',
            // Connecting an account is a person's job, and waiting does not do
            // it. Same reasoning as a missing search URL.
            selfClearing: false,
          },
          nextRecommendedAction: 'Connect Google in Settings so Flow Inbox can read the mailbox.',
        }
      }

      let threads: MailboxThread[]
      try {
        const res = await deps.searchMailbox({ query, maxResults: MAX_THREADS })
        threads = res?.threads ?? []
      } catch (e: any) {
        return {
          status: 'blocked',
          summary: `The mailbox search failed: ${String(e?.message ?? e).slice(0, 160)}`,
          outputs: { query },
          shortfall: {
            kind: 'tool_access',
            needed: 'a mailbox search that completes',
            had: `the call threw: ${String(e?.message ?? e).slice(0, 120)}`,
            // An expired token refreshes and a network blip passes. Unlike a
            // query that matched nothing, this one has not answered yet.
            selfClearing: true,
          },
          nextRecommendedAction: 'Check that Google is still connected.',
        }
      }

      // Nothing found is an ANSWER here, not a shortfall.
      //
      // This is the one place this agent differs sharply from Flow Research. An
      // empty web search means the search failed to reach the subject; an empty
      // mailbox search over a working connection means the mail is not there,
      // which is precisely what was asked. Reporting it as a block would turn a
      // correct negative answer into a fault, and would send the task round
      // again looking for mail that does not exist.
      if (threads.length === 0) {
        return {
          status: 'completed',
          summary: `No mail matches ${query}. The search ran against the connected account, so this is `
            + 'an answer rather than a failure to look.',
          outputs: { query, matched: 0, threads: [] },
          confidence: 0.9,
          assumptions: [`"${query}" is the right way to ask; a differently-worded search could match other mail.`],
        }
      }

      return {
        status: 'completed',
        summary: `${threads.length} thread(s) match ${query}. Most recent: ${describe(threads[0]!)}`,
        outputs: { query, matched: threads.length, threads, lines: threads.map(describe) },
        confidence: 0.9,
        assumptions: [
          'Sender, subject, date and preview only — no message body was opened.',
          threads.length >= MAX_THREADS
            ? `Capped at ${MAX_THREADS} threads, so there may be more than this.`
            : 'Every matching thread the search returned is listed.',
        ],
      }
    },
  }
}
