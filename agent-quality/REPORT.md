# Agent .0 quality: what changed, before and after

Date: 2026-12-08. Model: `qwen2.5:7b` on the local Ollama, `num_ctx` 4096.
Made-up projects only; nothing left the computer.
Diagnosis: `DIAGNOSIS.md`. Probe: `probe/diagnose.live.test.js`. Raw results: `probe/results.json` (before) and `probe/results-after.json` (after).

## 1. Results

| Measure | Before | After |
|---|---|---|
| Oversized interview: tokens the model read | 2,050 of 12,508 (16%) | 2,966 of 3,567 (whole prompt) |
| Oversized interview: grounded in the project | no: generic ferry company website and app, which the brief says do not exist | yes: the island kiosk from the brief |
| Oversized interview: answer to a cut prompt shown as real | yes | no: refused with a message, nothing saved |
| Oversized analysis stage 1: answer to a cut prompt | stored, prose about the appendix | refused; the stage shows "prompt-cut" and the run goes on |
| Incomplete stage (normal stage 2, model-incomplete) | counted as done, fed to stages 3 to 6, run "complete" | shown as failed, not fed on, run "partial" |
| Interview answers marking a guessed number "(guess)" | 0 (oversized; the old prompt asked for a range instead) | 2 of 3 answers (normal), 2 of 3 (oversized) |
| Same prompt twice gives the same answer | no (369, 355, 266 tokens) | yes, with a fixed seed (350 and 350, identical text) |
| Idea Scout reads client projects | yes | no |
| Idea Scout must cite two projects per idea | yes | no; a draft citing two unrelated projects is dropped |
| Agent .0 chat: copies of your question sent | 2 | 1 |

### Numbers not found in the input
- **Analysis stages 3 and 6:** success targets the model proposes, for example "50% of users report reduced waiting". These are proposals, not claimed facts.
- **Stage 5:** the model's own composite score (62). The code recomputes the score and never uses the model's.
- **Interview: still a problem.** The oversized interview gave kiosk hours of "10 AM to 6 PM" and marked the answer "(guess)". The brief says the kiosk opens two hours a day, so the guess contradicts it. The new wording reduces this, but a 7B model does not reliably avoid it. See open question 3.

## 2. What was built

| Finding | Fix | Where |
|---|---|---|
| F1 cut prompt | `callHealth` compares what was sent with `prompt_eval_count`. `streamChat` throws `PromptCutError` and `chatJson` returns null instead of an answer. A cached prompt is not mistaken for a cut one (it never reads 45% of the window). | `lib/llm/context.js`, `lib/llm/ollama.js` |
| F1 in the analysis | A cut stage is "prompt-cut" with its own explanation; the run continues without it. | `core/runner.js`, `core/stageMeta.js` |
| F2 interview packing | Each batch fits the window with room for its answers. A long statement is shortened at a paragraph end, with a note in the prompt and a notice for you. Project facts are capped. Batches stay at 20 when they fit. Instructions are repeated last. | `core/sprintDocs.js`, `views/sprint/useSprint.js` |
| F3 failed output | A part whose prompt was cut, or whose answer ran out of room, is not saved; earlier parts are kept and the error says which part failed. An incomplete stage is not done and is not fed to later stages. | `views/sprint/useSprint.js`, `core/runner.js` |
| F4 invented numbers | No more "realistic range"; never make up a figure; mark guesses "(guess)". | `core/sprintDocs.js` |
| F5 Idea Scout | Client projects, Scout drafts, proposed and practice projects are not evidence. No forced pairing. Temperature 0.7 to 0.4. Drafts citing two unrelated projects are dropped. | `daemon/.../sprints/ideaScout.ts`, `daemon/.../server.ts` |
| F6 chat | The question is sent once. | `core/copilot/context.js` |
| F7 repeatability | `streamChat` takes a `seed`. | `lib/llm/ollama.js` |
| F8 window | `summarize` and `generateResponse` send `num_ctx`. | `lib/llm/ollama.js` |
| Versioned prompts | Interview v2 and Scout v2. The interview's version is kept on what it wrote (`provenance.problemDiscovery.prompt`). | `core/sprintDocs.js`, `core/provenance.js`, `ideaScout.ts` |

## 3. Tests

- **New:**
  - `core/__tests__/agentQuality.test.js` (11 tests: cut detection with the measured numbers, streamChat refusal, interview packing, wording, chat duplicate)
  - 3 new Idea Scout tests in `daemon/.../ideaScout.test.ts`
  - 1 new runner test: an incomplete stage is not passed on
- **Changed:** 3 runner tests now expect "partial" where the recorded stage 2 answer is incomplete.
- **Results:** full suite 1,139 passed, lint, checks and build OK. Daemon Scout tests 17 of 17.

## 4. Not done yet, and open questions

1. **Analysis stages are not packed.** A very long problem statement still overflows stage 1. It is now refused honestly instead of stored, but the fix you would want is the same shortening the interview has. Recommended next.
2. **No validation gate on numbers yet.** A check that every number in an interview answer is in the input or marked "(guess)" would catch the kiosk-hours case. The guess above shows a mark alone is not enough when it contradicts the brief.
3. **Simulated interview:** keep it labelled as simulated (it is, beside the live answers), or stop it producing numbers at all. Your call.
4. **Other call sites:** the 21 browser call sites now refuse cut prompts through `streamChat`. Only the stages and the interview fit their prompts to the window; the rest rely on the refusal.
