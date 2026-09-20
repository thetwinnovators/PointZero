---
name: flow-report
description: Analyse a local repository with FlowAgent's Flow Report engine, show the resulting report, and then work through the findings it produced. Use when someone asks for a Flow Report, an audit or analysis of a repository folder, or wants to act on the findings or Claude Code prompts in a report that already exists.
---

# Flow Report

Two phases, in this order, with a deliberate stop between them.

1. **Analyse and show.** Drive the FlowAgent daemon over a repository folder, then put the finished report in front of the person.
2. **Apply.** Only after they have read it and said which findings to take on.

## The rule that matters most

**Nothing on disk changes until the report has been shown and the person has chosen.**

The analysis is read-only by design — it never executes the repository's code, installs anything, or writes to it. That property is worth keeping in the phase you control too. A skill that analysed a repository and started editing it would be making the decision that the findings are right, which is the one decision that belongs to the person who asked.

So: run it, show it, stop. Then act.

## Phase 1 — analyse and show

### Find the daemon

`~/.flowagent/daemon.json` holds `{ port, token }`. Every request needs `Authorization: Bearer <token>`, and the base URL is `http://127.0.0.1:<port>` — loopback only, which is what keeps the repository's contents on the machine.

If that file is missing or nothing answers, say so plainly and stop. The daemon is a Windows scheduled task named `FlowAgentDaemon`; it is the user's to start, not this skill's. Do not fall back to analysing the repository by hand and calling the result a Flow Report — the value of the report is that ten analysers measured it the same way they measure everything else.

### Run it

Endpoints, payloads and the polling shape are in `reference/api.md`. Read that file when you get here.

The path is: resolve or create the project for that folder → start a run → follow it to completion → download the PDF and the markdown.

A deep run takes three to five minutes, most of it the model pass that describes the product and rewrites each finding in that product's own words. Tell the person roughly how long before you start waiting, then wait — do not poll them for patience.

### Show it

Send the PDF. If a file-sending tool is available, use it; otherwise give the absolute path to the file and say what it is.

Then say what is in it, in a few sentences. Lead with the weakest section and the most severe finding, not with the overall score. Useful things to say:

- Which sections have no score, and why — `—` means "nothing was established", not "perfect". A section can be unscored because it found nothing, because it did not apply, or because it is not a health measure at all.
- Which findings are marked as needing manual validation. Those are absences: the analyser found nothing, which is not the same as having proved nothing is there.
- What the report says it could not verify. Every run carries that list, and it is the honest boundary of the whole document.

Then **stop and ask** which findings, if any, they want taken on. Do not pre-select. Do not start editing because a finding looks easy.

## Phase 2 — apply

Only with an explicit choice from the person.

Each finding that can be acted on carries its own Claude Code prompt, written against the evidence that produced it. Use that prompt as the brief. It already says what to change, what to leave alone, and what "done" looks like.

Working rules, in the repository being analysed:

- **Branch first.** Never commit to `main`, `master` or whatever the default branch is. If the repository has no git, say so and ask before changing anything.
- **One finding at a time.** Report back after each. A batch of edits across five findings is one thing to review and five things to get wrong.
- **Respect what the prompt refuses to decide.** Several of them deliberately stop short — "do not merge two existing accounts", "decide first whether this is wanted". Those are product decisions with an owner, and the owner is not this skill.
- **Verify with what the repository already has.** Run its existing test command if it has one. Do not install dependencies, and do not invent a build step.
- **Never push.** The change is theirs to send.

## Reading the report honestly

The engine is built so that absence and failure never render the same way, and repeating that discipline when you summarise matters as much as producing it:

| What you see | What it means |
|---|---|
| A score | Findings were weighed. Lower is worse. |
| `—` in the score column | Nothing was established. Not a pass. |
| `Not applicable` | The question was asked and does not apply here. The reason says why. |
| `Completed with warnings` | It ran, and something about the run is worth knowing. Read the limitations. |
| Monetization has no score | By design. It reports opportunity, and opportunity is not damage. It is excluded from the overall figure. |

If you are asked what the score "should" be, or to summarise the report as better than it reads, do not. The number is a weighted average of the sections that produced one, and the report explains itself.

## Never

- Analyse a folder the person did not name.
- Report a finding the run did not produce, however confident you are about the codebase.
- Copy wording from one project's report into another's. Every report is written in its own product's vocabulary, on purpose.
- Send the repository's source, the report, or any finding to an external service.
- Present the analysis as a security assessment of a running system. It reads files. It makes no request to any host and executes nothing.
