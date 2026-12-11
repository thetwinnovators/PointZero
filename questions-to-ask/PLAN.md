# Questions to ask: plan for approval

Step 1 only. Nothing in the app has changed yet. The mockup is [mockup.html](mockup.html) (open it in a browser; made-up project "Northgate Gyms", the existing practice client).

## What I found that shapes the plan

1. **Hypotheses have no H-07 style label.** Ids are internal (`hy_…`). To show "H-07" on links, I propose a stable short label (`ref`) on every hypothesis, given when it is added and backfilled in creation order. It sits inside the existing hypotheses data, so nothing else changes.
2. **There is no separate "validation plan" section on the tab.** The plan today is each card's "How to check it" plus the research plan under CX & UX research. So "Questions to ask" goes **below the Register**, as the tab's last section.
3. **There is no founder mode.** The Hypotheses & validation plan tab exists only on client projects. I will write the wording in one place with a client and an idea version ("the client" / "your idea"), so the idea side can use it when it gets this tab. Today only the client wording shows.
4. **The server drops unknown top-level fields.** A new `questions` list needs a line in the daemon's field list, a schema version bump (19 to 20) and the matching bump in the app's storage (now 18, behind the daemon's 19; I will align both).
5. **Backup copies the whole database**, so the questions are in every backup and restore without extra work. There is no per-project export or import file today; the questions travel wherever the project record does (save, offline copy, import).
6. **Client drafts do not use the JSON schema layer yet.** The idea analysis has a schema-checked call with one repair; client drafts parse by hand. Questions will use the schema-checked call, plus the checks below.

## Files

New
- `src/pointzero/core/questions.js`: the record, gaps (where questions come from), checks, priority, evidence status, add, edit, status, answer, follow-up drafts, Markdown for print and the report.
- `src/pointzero/core/questionsPrompt.js`: prompt text, JSON schema, parser.
- `src/pointzero/views/client/QuestionsToAsk.jsx`: the section (summary, filters, groups).
- `src/pointzero/views/client/QuestionCard.jsx`: one card.
- `src/pointzero/views/client/QuestionForm.jsx`: add your own, edit (inline, like the hypothesis form).
- `src/pointzero/views/client/RecordAnswer.jsx`: the answer dialog (existing Dialog).
- `src/pointzero/views/client/questions.pz.json`: manifest entries.
- `src/pointzero/core/questionsSample.js`: the made-up fixture project, 18 questions.
- Tests: `core/__tests__/questions.test.js`, `core/__tests__/questionsPrompt.test.js`, `views/__tests__/questionsToAsk.test.jsx`.

Changed
- `ValidatePhase.jsx`: the section under the Register.
- `core/hypotheses.js`: `ref` label; an answer can move a hypothesis's status through the existing `setStatus` (by you).
- `daemon/src/pointzero/sprints/fields.ts`, `db.ts`: the `questions` field, schema 20. `src/pointzero/core/storage.js`: schema 20.
- `daemon/src/pointzero/report/clientStory.ts` and `core/reportOutline.js`: open questions into the research report, answered ones into the evidence.
- `core/proposal.js`: open High priority questions into "Assumptions, risks and dependencies".
- `core/copilot/context.js` (`registerFacts`): Agent .0 can see the open questions.

## Data model

```js
// item.questions: [Question]
{
  id: 'q_…',
  text: 'How many members cancel in their first 60 days?',
  type: 'clarification' | 'verification' | 'follow-up',
  audience: 'business' | 'users' | 'team' | 'ux' | 'technical' | 'workflow',
  askWho: 'Head of membership',          // a named person from the project, or a role
  why: 'H-03 assumes early cancellations drive churn, but the brief gives no figure.',
  supportsIds: [{ kind: 'hypothesis', id: 'hy_…' }, { kind: 'fact', key: 'churn' }],
  //   kind: hypothesis | intent | fact | entry (journey stage, pain point, persona…) | proposal
  answerEffect: 'If under 20%, H-03 moves to Invalidated.',
  method: 'meeting' | 'interview' | 'survey' | 'data' | 'usability' | 'documents' | 'spike',
  status: 'open' | 'asked' | 'answered' | 'not-needed',
  answer: null | 'text', answeredBy: null | 'name', answeredAt: null | ISO date,
  source: null | 'from-client' | 'public' | 'assumed',   // the provenance labels you already use
  outcome: null | [{ id: 'hy_…', effect: 'confirms' | 'contradicts' | 'changes' | 'none' }],
  createdBy: 'you' | 'agent',
  reusedFrom: null | { kind: 'research-question' | 'interview', id },
  gapKey: 'fact:churn',                  // which gap it answers, for dedupe and "already answered"
  priorityInputs: { risk: 'high' | 'medium' | 'low' | null, dependents: 3 },
  review: null | 'pending' | 'accepted', // Agent .0 drafts wait for you, like hypotheses
  createdAt, updatedAt, history: []
}
```

Computed, never stored: priority, evidence status, the summary line, groups.

## Where questions come from (code finds the gaps; the model only words them)

Code builds a numbered list of gaps from the project. Each gap carries the ids it came from. The model may only write questions for gaps on that list, citing them by number; anything else is dropped. That is what makes "nothing unsupported appears" testable.

| # | Gap (computed by code) | Default type | Default audience |
|---|---|---|---|
| 1 | Unknown and "Not specified" brief facts, "Most worth finding out" first | clarification | from the fact (budget = Business, team size = Team…) |
| 2 | Assumed and AI assumed facts; hypotheses with no evidence | verification | from the hypothesis type |
| 3 | Conflicts between facts; intents with no hypothesis | clarification | Business or Users |
| 4 | Hypotheses with no "How to check it" or no risk set | verification | from the hypothesis type |
| 5 | Research gaps: personas, journey stages or segments nothing covers; no technical constraint recorded | clarification | Users, Workflow, Technical |
| 6 | Existing research questions and interview questions | reused and linked, not reworded | as recorded |
| 7 | Answers already recorded | follow-up | as the answered question |
| 8 | Journey steps with no owner, tool, time or check; pain points at a handoff or approval | clarification (Workflow) / verification | Workflow |

A gap that already has an open or answered question is skipped. Answered gaps are never asked again.

## Checks on every generated question (code, after the model)

- Every `supports` link resolves to a real item; no valid link = dropped.
- Ends in one "?"; one question only (no " and how", " or what" second clause); under 25 words; "why" under 40 words.
- No figure that is not already in the project (the existing invented-number check).
- No duplicate or near duplicate (word overlap with existing, reused and answered questions).
- Not a restated fact (high overlap with the fact it links to), no greeting or filler words.
- Yes-or-no questions are rejected when the gap asks for a reason, a frequency or an amount.
- At most 5 per audience on a first run, at most 24 in all, ordered by what they unlock (priority, then dependents). Never padded: an audience with no gaps shows "No open gaps for Workflow".

## Priority (computed; the model never sets it)

- **Risk** is taken from the linked hypothesis (the highest, if several). A fact uses its weight in "Most worth finding out" (required = high, important = medium, optional = low). An intent uses the highest risk of the hypotheses that test it.
- **Dependents** = how many hypotheses, intents and entries rest on the linked items.
- High: risk high; or risk medium with 3 or more dependents. Medium: risk medium; or risk low with 3 or more dependents. Low: the rest.
- **Not ranked** when no linked item has a risk yet, as with hypotheses.

## Evidence status (computed from the provenance you already record)

From client, Public source, Assumed, AI assumed or Unknown, taken from the linked fact or the hypothesis's basis. With several links, the weakest is shown.

## Prompt (one call per audience that has gaps, so each fits the 4,096-token window)

System:

> You help a consultant prepare questions to ask in a client meeting. Write one question for each GAP you are given, in the audience you are given. Definitions: a clarification resolves something unclear or missing in what we were told; a verification tests whether a claim, assumption or hypothesis is true; a follow-up goes deeper after an answer or a finding. Rules: one sentence a person can read aloud, under 25 words, ending in one question mark, one question only, neutral wording that does not suggest the answer. Ask "why", "how often" or "how many" when the gap needs a reason or a number; ask yes or no only when the answer decides something. "why" names the gap in this project in under 40 words. "answerEffect" says in one short line what a good answer changes, naming the item. Use only the facts and gaps given. Never invent a name, number, date or source. If a gap needs no question, leave it out. No greeting, no advice. Answer with JSON only.

User turn: the audience, the gaps (G1, G2… each with what it is, its id label and the facts it rests on), the people named in the project (for askWho), the questions already recorded (do not repeat), all inside `<data>`, fitted to the budget with the shared token tools.

Schema (checked, with one repair):

```json
{ "type": "object", "properties": { "questions": { "type": "array", "maxItems": 5, "items": {
  "type": "object", "required": ["gap", "text", "type", "why", "answerEffect", "method"],
  "properties": {
    "gap": { "type": "string", "pattern": "^G[0-9]{1,2}$" },
    "text": { "type": "string", "maxLength": 200 },
    "type": { "enum": ["clarification", "verification", "follow-up"] },
    "askWho": { "type": "string", "maxLength": 60 },
    "why": { "type": "string", "maxLength": 280 },
    "answerEffect": { "type": "string", "maxLength": 140 },
    "method": { "enum": ["meeting", "interview", "survey", "data", "usability", "documents", "spike"] }
  } } } } }
```

## Behaviour

- **Record answer** (dialog): the answer, who answered, the date, the source label. Then, for each linked hypothesis: Confirms, Contradicts, Changes it, or No effect. PointZero then moves the hypothesis through the existing status rules (Confirms + From client = Client reported; Contradicts = Invalidated, with the answer as the note; Changes = opens the hypothesis to edit). Confidence is recomputed by code. Then Agent .0 offers up to 2 follow-up questions as drafts to accept or discard.
- **Mark as asked**, **Not needed**, **Edit** (links kept), **Add my own question** (same form; you must link at least one item), **Draft with Agent .0** for one audience or all.
- **Take to the meeting**: a printable page and PDF, grouped by audience: "Most worth asking first" (top 5 by priority), then each question with its why, what it supports and lined space for notes. It follows the filters on screen.
- **Report and proposal**: open questions go into the research report's open questions; High priority open questions go into the proposal's "Assumptions, risks and dependencies"; answered ones show as evidence on the hypothesis. All read the same `item.questions`.
- **Empty and failure**: no problem and no brief facts gives "Add the client's brief in Frame first" with a button to Frame. Nothing to ask gives "No open gaps found. Add hypotheses or brief facts, or add your own question." A failed or cut model call says so; nothing is shown as a real question.

## Tests (made-up data only)

- Schema and fields: no missing why or supports; every link resolves; refused records are listed.
- Duplicates and near duplicates removed; nothing asked about an answered gap.
- Priority: computed, stable across runs, "Not ranked" without risk.
- Fixture project with a known set of 14 gaps: each gap gives exactly one question (model mocked with a realistic reply, plus a reply that tries an invented figure, an unlinked question and a stacked question, all three refused).
- Answering a question moves the linked hypothesis and shows in the report Markdown.
- The print view has every filtered question with its why and supports.
- Accessibility: keyboard through chips, filters, links and the status control; visible focus; names on chips ("Audience: Workflow"), links ("Supports hypothesis H-03: …") and the status control.

## Open questions for you

1. **H-numbers:** add a stable "H-03" label to every hypothesis (shown on the cards too)? I recommend yes.
2. **Cap:** 5 per audience and 24 in all on a first run, as you wrote. Should a later "Draft more" for one audience allow 5 more?
3. **Priority weighting:** is "3 or more dependents lifts a level" right, or should dependents count more?
4. **Confirms:** should a client's answer that confirms a hypothesis make it Client reported (my proposal) or Validated? Today only you can mark Validated, and a client's word is not outside evidence.
5. **Proposal:** carry only High priority open questions into the proposal, or all open ones?
