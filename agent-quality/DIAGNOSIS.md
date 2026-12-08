# Agent .0 quality: diagnosis (Step 1)

Date: 2026-12-08. Model: `qwen2.5:7b` (Q4_K_M) on the local Ollama, `num_ctx` 4096.
Every run below used made-up projects only. No project text left the computer.

Probe: `agent-quality/probe/diagnose.live.test.js` (skipped unless `PZ_PROBE` is set).
Raw results: `agent-quality/probe/results.json`.

## 1. What was measured

The probe builds prompts with the app's own builders (`buildStageMessages`,
`buildProblemDiscoveryBatches`) and sends them with the same options the app
uses. It keeps what Ollama reports at the end of each call.

| Flow | Tokens sent (est.) | Tokens the model read | Stop reason | Parse | Notes |
|---|---|---|---|---|---|
| Normal, stage 1 | 515 | 477 | stop | success | |
| Normal, stage 2 | 549 | 489 | stop | model-incomplete | stored and counted as done by the runner |
| Normal, stage 3 | 591 | 557 | stop | success | 3 numbers not in the input |
| Normal, stage 4 | 893 | 811 | stop | success | |
| Normal, stage 5 | 1,302 | 1,382 | stop | success | 1 number not in the input |
| Normal, stage 6 | 1,095 | 1,048 | stop | success | 4 numbers not in the input |
| Normal, interview batch 1 | 379 | 342 | stop | 3 of 3 answered | |
| Oversized, stage 1 | 12,751 | **2,050** | stop | **parse-failed** | answer is about the appendix, not the project |
| Oversized, interview batch 1 | 12,619 | **2,050** | stop | 3 of 3 answered | **every answer is about the appendix** |
| Normal, stage 1, repeat 2 | 515 | 477 | stop | success | 355 tokens out (first run: 369) |
| Normal, stage 1, repeat 3 | 515 | 477 | stop | success | 266 tokens out |

The oversized project is a made-up ferry booking brief (3 sentences) followed by a long unrelated appendix about an allotment society.

## 2. Findings, with root causes

### F1. An oversized prompt is cut silently, and the instructions are what goes (severity: high)

- **What happens:** Ollama read 2,050 of about 12,700 tokens, 16% of the prompt.
- **What was lost:** the start, which holds the system instructions and the project itself.
- **What the model did with the rest:**
  - Stage 1 ignored the JSON format and wrote a prose "Appendix Note 121" that does not exist.
  - The simulated interview answered as an allotment member, with no mention of ferries.
- **Why nobody sees it:** the stop reason is still `stop`, so the only sign is `prompt_eval_count`. Nothing in the app reads that value:
  - `streamChat` (`src/pointzero/lib/llm/ollama.js:169`)
  - `summarize` and `generateResponse` (`ollama.js:100-143`)
  - the daemon's `daemon/src/pointzero/llm/ollama.ts`
- **Why the app does not stop it:** the app's own estimate (`lib/llm/context.js`, characters divided by 4) knows the prompt is too big, but it only shows a "Long prompt" toast and sends it anyway (`useSprint.js:240`).
- **Root cause:** no context packing (the prompt is not fitted to the window) and no check after the call that the whole prompt was read.

### F2. The simulated interview resends the whole problem statement in every batch (severity: high)

- `buildProblemDiscoveryBatches` (`core/sprintDocs.js:257`) puts the full `problemStatement` into every 20-question call.
- It also asks for 80 to 120 words per answer. For 20 questions that is 2,100 to 3,200 output tokens.
- That output alone nearly fills a 4,096-token window before the statement is added.
- **The real test project:** its statement is 6,819 words (about 11,000 tokens). Every batch for it is in the F1 situation.
- **Root cause:** a fixed batch size and full source text, with no budget per call.

### F3. Failed or partial output is stored as if it were real (severity: high)

- **Saved anyway:** `generate()` (`views/sprint/useSprint.js:218-262`) saves whatever text arrived and marks it as AI-written. That covers stopped streams, cut prompts and off-topic answers.
- **Counted as done:** the runner (`core/runner.js:190-197, 240-246`) stores a `model-incomplete` stage and counts it as done. The probe got `model-incomplete` on normal stage 2 at the default settings.
- **Passed along:** later stages are given that stage's data as input.
- **Root cause:** there is no validation gate between "the model answered" and "the answer is saved and shown".

### F4. The interview prompt asks for numbers the model does not have (severity: medium)

- `buildProblemDiscoveryPayload` (`core/sprintDocs.js:232-245`) asks for "Specific numbers, frequencies, and costs". If unsure, it tells the model to give "a realistic range".
- That is an instruction to invent figures, which are then stored as interview answers.
- **What the probe saw:** numbers in stages 3, 5 and 6 that appear nowhere in the input.
  - Some may be legitimate scores (0 to 100).
  - The probe now keeps the full answers so the next run can tell scores from invented facts.
- **Root cause:** the prompt wording, plus no check that numbers in an answer come from the input or are labelled as estimates.

### F5. Idea Scout blends unrelated projects, client projects included (severity: high, also a confidentiality issue)

- **What happened:** the "telehealth and fibre broadband" mix-up is not in the real test project's data, nor in its daily backups. Idea Scout made a new idea, "Enhanced Telehealth Engagement Platform", by merging a physio clinic project with a fibre ISP client project.
- **What followed:** Agent .0 then proposed and applied a rewrite of that idea's problem statement, and it was undone (audit rows 238 to 240).
- **Why it happens:**
  - Idea Scout reads every project as evidence, with no filter on `project_mode` (`daemon/src/pointzero/server.ts:289`). Client discovery projects are included.
  - Its prompt requires every idea to cite at least two evidence entries (`daemon/src/pointzero/sprints/ideaScout.ts:239`). With projects as the only evidence, the model has to combine two of them.
  - It runs at temperature 0.7 and starts on its own schedule (`server.ts:297`).
- **Root cause:**
  - client projects are not kept apart from each other;
  - a citation rule that forces unrelated sources together;
  - no check that cited sources are related.

### F6. Agent .0 chat sends the question twice (severity: low)

- `CopilotPanel.jsx:145` adds the new question to the list and passes it as `history` (`:158`).
- `buildCopilotMessages` (`core/copilot/context.js:145-153`) then appends the same question again.
- The model sees two identical user turns, which wastes window and can produce a doubled answer.
- **Root cause:** the history and the current question overlap.

### F7. Results are not repeatable (severity: low)

- No seed is set anywhere. The same stage 1 prompt gave 369, 355 and 266 output tokens on three runs.
- That makes before-and-after comparisons noisy, and the same project can read differently on a re-run.

### F8. Calls without an explicit window (severity: medium)

- `summarize` and `generateResponse` (`ollama.js:116, 138`) send no `num_ctx`, so Ollama uses its default window.
- `summarize` cuts its input at 8,000 characters (about 2,000 tokens) without saying so.

## 3. Inventory (from the code survey; spot-checked)

- **Browser:** 21 model call sites, all through `streamChat`. Only the analysis stages go through `callModel.js`, which adds a schema and one repair.
- **Daemon:** 4 call sites (Idea Scout, research, reviews, attachments).
- **Duplicate checks:** mostly exact text match. The only word-overlap helpers are `similarity()` (`intentDiscovery.js:858`), `isDuplicate` (`ideaScout.ts:158`) and `supports()` (`grounding.ts`).
- **Other cross-project risks:**
  - the chat panel's own message list when no project is open;
  - a file search tied to the project open when the panel first rendered;
  - a stale file-knowledge cache;
  - unreviewed drafts fed back in through `withDrafts: true`.
- **No provenance on:** Feasibility, slides, the brief and guess fills, research evidence, and Idea Scout ideas.

## 4. Proposed fixes (Step 2, not started)

Mapped to the brief's pipeline A to F:

- **B, context packing:**
  - fit every prompt to the 4,096-token window before sending;
  - put instructions last as well as first;
  - for long statements, send a summary or the relevant passages;
  - after the call, compare `prompt_eval_count` with what was sent, and treat a shortfall as a failure (F1, F2, F8).
- **C, structured output:** use a JSON schema for the interview (one object per question) and for Idea Scout (F2, F5).
- **D, validation gate:**
  - check the answer covers the project's terms;
  - every question answered;
  - required fields present;
  - numbers either found in the input or labelled as estimates (F3, F4).
- **E, verify, retry, fail honestly:**
  - one repair attempt, then a visible failure state;
  - never save failed or empty output as real;
  - `model-incomplete` stays out of later stages (F3).
- **Prompt wording:** remove "give a realistic range" and ask for "unknown" instead of a guess (F4).
- **Idea Scout:**
  - exclude client projects;
  - drop the two-citation rule, or require the citations to share a topic;
  - lower the temperature (F5).
- **Chat:** stop sending the question twice (F6).
- **Repeatability:** a fixed seed for evaluation runs (F7).

## 5. Open questions for you

1. Idea Scout: should it skip client discovery projects entirely (recommended), or only when the project is anonymised?
2. Long problem statements: should the model work from an automatic summary of the statement (shown to you for review), or should the app refuse to run until the statement is shortened?
3. The simulated interview: keep it, label every answer as simulated, or stop generating numbers in it at all?
