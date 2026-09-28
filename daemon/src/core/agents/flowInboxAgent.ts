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
// Sender, subject and date for everything that matched; the message text of the
// first few, opened to be summarised and then dropped rather than stored. Never
// attachments. `writableScopes` is empty, so nothing here can send, draft,
// delete or even mark a message read.
//
// ── A summary is written, not read ───────────────────────────────────────────
//
// This is the distinction the whole result shape is built around. The sender
// and subject are read off the message and are exactly right. The summary is
// produced by a model from the text and can be wrong about what the mail said,
// while sitting in the same row looking just as settled.
//
// So a summary is a `MailSummary` and not a string: it carries the model that
// wrote it, and its absence has states — `unavailable` when no model could be
// reached, `not_read` when the body was never opened. What it must never do is
// fall back to the preview line, which is the opening words of the mail and
// reads exactly like a summary of it. That substitution would make a
// summarised message and an unsummarised one indistinguishable, which is the
// one thing this file exists to prevent.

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

/**
 * What a summary is, and what it is not.
 *
 * ── Why this is a shape rather than a string ────────────────────────────────
 *
 * Sender, subject and date are READ off the message: they are what is there.
 * A summary is WRITTEN by a model from the message: it is a claim about what is
 * there, and models get claims wrong. Rendered as one more line beside the
 * others, a reader has no way to tell which parts of the row were observed and
 * which were generated — and the generated one is the only part that can be
 * false while looking exactly as confident.
 *
 * So a summary carries the model that produced it, and its absence is a state
 * of its own. `unavailable` means no model could be reached; `not_read` means
 * the body was never opened. Neither is allowed to degrade into the preview
 * line wearing a summary's clothes — the snippet is the first few words of the
 * mail, which reads like a summary and is not one.
 */
export type MailSummary =
  | { state: 'written'; text: string; model: string; fromTruncated: boolean }
  | { state: 'unavailable'; reason: string }
  | { state: 'not_read'; reason: string }

export interface InboxDeps {
  /** Metadata-only search over the user's mail. Absent when Google is not
   *  connected, which is reported as not set up rather than as no mail. */
  searchMailbox?: (params: { query: string; maxResults?: number }) => Promise<{ threads: MailboxThread[] }>

  /** The readable text of one message. Deliberately a separate dep from the
   *  search: listing what matched is a much smaller intrusion than opening what
   *  it says, and a deployment can supply one without the other. */
  readMailText?: (params: { threadId: string; maxChars?: number }) => Promise<{
    text: string
    truncated?: boolean
  }>

  /** Writes the summary. Absent when no local model is reachable — in which
   *  case the mail is still listed and the summary is reported as missing,
   *  never quietly replaced by the preview line. */
  summarise?: (prompt: string) => Promise<{ text: string; model: string }>
}

export const FLOW_INBOX_DEFINITION: AgentDefinition = {
  id: 'flow-inbox',
  name: 'Flow Inbox',
  shortName: 'Inbox',
  category: 'domain',
  maturity: 'prototype',
  description: 'Answers questions about your mailbox and summarises what it finds. '
    + 'Reads only what you approve, and never sends.',
  capabilities: ['mailbox_lookup', 'mail_summary'],
  // `mail:body` is listed because bodies are opened. The scope list is what a
  // reader checks to find out what an agent can see, so leaving it at metadata
  // while the agent summarises message text would make the honest-looking entry
  // the misleading one.
  readableScopes: ['mail:metadata', 'mail:body'],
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

/** One row of the answer: what was read, and what was written about it. */
export interface MailboxRow extends MailboxThread {
  line: string
  summary: MailSummary
}

const MAX_THREADS = 20

/** How many get opened and summarised. Each one costs a message fetch and a
 *  model call, and reading forty emails to answer "did anything arrive from X"
 *  is far more than the question asked for. */
export const MAX_SUMMARIES = 5

/** Enough of a newsletter to summarise; not so much that the model spends its
 *  context on footers. */
const BODY_CHARS = 6000

/**
 * The instruction given to the model.
 *
 * Two rules, and both are about the same failure. A model asked to summarise an
 * email will cheerfully answer the question it thinks you meant — inferring
 * what you should do about the mail, or stating as fact something the mail only
 * implied. The summary has to describe the message and stop there, because
 * anything else arrives in the record looking exactly as reliable as the
 * subject line beside it.
 */
export function summaryPrompt(subject: string, body: string): string {
  return [
    'Summarise this email in at most two sentences.',
    'Describe only what the message itself says. Do not infer intent, do not give advice,',
    'and do not add anything that is not in the text. If the message is a newsletter, say what',
    'it covers rather than repeating its headlines.',
    '',
    `Subject: ${subject || '(none)'}`,
    '',
    'Message:',
    body,
  ].join('\n')
}

/** One thread's summary, or an honest account of why there isn't one. */
async function summaryFor(deps: InboxDeps, thread: MailboxThread): Promise<MailSummary> {
  if (!deps.readMailText) {
    return { state: 'not_read', reason: 'This build cannot open message text.' }
  }
  if (!deps.summarise) {
    return { state: 'unavailable', reason: 'No local model is available to write a summary.' }
  }
  if (!thread.threadId) {
    return { state: 'not_read', reason: 'The search returned no id for this thread.' }
  }

  let text: string
  let truncated = false
  try {
    const read = await deps.readMailText({ threadId: thread.threadId, maxChars: BODY_CHARS })
    text = String(read?.text ?? '').trim()
    truncated = Boolean(read?.truncated)
  } catch (e: any) {
    return { state: 'unavailable', reason: `The message could not be opened: ${String(e?.message ?? e).slice(0, 100)}` }
  }

  // An empty body is not a summarisable message. Feeding the model nothing and
  // printing whatever it says would be inventing the contents of an email.
  if (!text) {
    return { state: 'not_read', reason: 'The message has no readable text — it may be image-only.' }
  }

  try {
    const out = await deps.summarise(summaryPrompt(String(thread.subject ?? ''), text))
    const written = String(out?.text ?? '').trim()
    if (!written) {
      return { state: 'unavailable', reason: 'The model returned nothing.' }
    }
    return { state: 'written', text: written, model: out.model, fromTruncated: truncated }
  } catch (e: any) {
    // Never falls back to the snippet. The preview line is the first few words
    // of the mail; presented where a summary goes, it reads as one, and the
    // reader cannot tell a summarised message from an unsummarised one.
    return { state: 'unavailable', reason: `The model failed: ${String(e?.message ?? e).slice(0, 100)}` }
  }
}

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

/**
 * Whether this is a question about the owner's own mailbox.
 *
 * Lives here, and is imported by the web-research agents, because those two
 * need the same answer for the opposite reason: this agent claims the subject,
 * and they must decline it. Two copies of the test would drift, and the shape
 * of that drift is a question nobody takes or one that two agents fight over.
 *
 * "Send an email to X" is excluded. It is not a lookup, this agent has no
 * writable scope to do it with, and a research agent cannot do it either — so
 * neither side of this should claim it.
 */
export function isAboutOwnMailbox(text: unknown): boolean {
  const s = String(text ?? '').toLowerCase()
  if (/\b(send|draft|reply|forward|compose)\b/.test(s)) return false
  return /\b(email|emails|e-mail|inbox|mailbox|mail)\b/.test(s)
}

export function createFlowInboxAgent(deps: InboxDeps = {}): FlowAgentCapability {
  return {
    definition: FLOW_INBOX_DEFINITION,

    canHandle(task: AgentTask): boolean {
      // The explicit routing code, which the planner's `mailbox_lookup`
      // template sets. It says this is mail work regardless of how the
      // objective happens to be worded.
      if (/mailbox_lookup/.test(String(task.type ?? '').toLowerCase())) return true
      // Otherwise the words decide — and the type is included, as it always
      // was, so an objective that says "mail" through its type still lands.
      return isAboutOwnMailbox(`${task.type} ${task.objective}`)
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
            // What it will actually do, in the order it will do it.
            //
            // This text is the thing being agreed to, so it changed the moment
            // the agent started opening bodies. An approval that still said
            // "cannot open message bodies" while the agent read them would be
            // the worst failure available here: consent obtained for one thing
            // and used for another.
            description: `Flow Inbox would run the search "${query}" over up to ${MAX_THREADS} threads, `
              + `then OPEN AND READ the message text of the first ${MAX_SUMMARIES} and write a short `
              + 'summary of each using the local model on this machine — nothing is sent to any '
              + 'outside service. Message text is summarised and discarded, not stored; the summaries '
              + 'and the sender, subject and date are kept in this task\'s record. It does not open '
              + 'attachments, and it cannot send, draft, delete or mark anything read.',
            // `restricted_action`, not `data_share`: nothing leaves, but a
            // resource that is otherwise out of reach is being opened.
            actionType: 'restricted_action',
            riskLevel: 'medium',
            proposedAction: { tool: 'mailbox', action: 'search', query, maxResults: MAX_THREADS },
            reasonRequired: 'Reading your mailbox is asked for every time rather than granted once — '
              + 'what an agent sees there cannot be un-seen, and it ends up in the run record.',
            risks: [
              `The message text of up to ${MAX_SUMMARIES} matching emails will be opened and read.`,
              'Summaries of them, plus sender, subject and date, will appear in this task\'s record.',
              'A summary is written by a model and can be wrong about what the message said.',
            ],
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

      // Summaries for the first few, metadata for the rest.
      //
      // Capped because each one opens a message and runs a model over it, and
      // "did I get anything from X" does not justify reading forty emails. Rows
      // past the cap carry `not_read` rather than going quiet, so a missing
      // summary reads as a limit that was applied rather than as an empty
      // message.
      const rows: MailboxRow[] = await Promise.all(threads.map(async (t, i) => {
        const base = { ...t, line: describe(t) }
        if (i >= MAX_SUMMARIES) {
          return {
            ...base,
            summary: {
              state: 'not_read' as const,
              reason: `Only the first ${MAX_SUMMARIES} matches are opened and summarised.`,
            },
          }
        }
        return { ...base, summary: await summaryFor(deps, t) }
      }))

      const written = rows.filter((r) => r.summary.state === 'written').length
      const unavailable = rows.some((r) => r.summary.state === 'unavailable')

      return {
        status: 'completed',
        summary: `${threads.length} thread(s) match ${query}. Most recent: ${describe(threads[0]!)}`
          + (written ? ` — ${written} summarised.` : ''),
        outputs: {
          query,
          matched: threads.length,
          // The message text itself is deliberately NOT here. It was opened,
          // summarised and dropped. Putting it in outputs would move the whole
          // contents of the mail into a permanent record — far more than was
          // asked for, and not removable once written.
          threads: rows,
        },
        confidence: 0.9,
        assumptions: [
          written > 0
            ? 'Each summary is WRITTEN by the local model from the message text. The sender, subject and '
              + 'date beside it are READ off the message — only the summary can be wrong about the mail.'
            : 'Sender, subject, date and preview only — no message was summarised.',
          threads.length >= MAX_THREADS
            ? `Capped at ${MAX_THREADS} threads, so there may be more than this.`
            : 'Every matching thread the search returned is listed.',
        ],
        risks: [
          ...(unavailable
            ? ['A message could not be summarised and is shown without one. Its preview line is the first '
              + 'few words of the mail, not a summary of it.']
            : []),
        ],
      }
    },
  }
}
