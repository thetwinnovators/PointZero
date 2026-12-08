# Client proposal PDF: plan for approval

Spec: `C:\Users\JenoU\Documents\PZ\POINTZERO-PROPOSAL-PDF-PROMPT.md`. Mockup: [mockup.html](mockup.html).

## Where it lives

A new **Client proposal** container on the Build page, to the right of Readiness. The two sit side by side on wide screens, and Client proposal drops under Readiness on narrow ones. Its button, **Build client proposal PDF**, opens the modal.

## What the project already has, and what is missing

| Slide | Comes from | Status |
|---|---|---|
| Cover | project name, client name (Frame), today's date, a new proposal ID | have it |
| Executive summary | `core/executiveSummary.js`, verdict | have it |
| What we heard | Frame facts, the brief (files), the user's own words; quotes only from the brief or interview notes | have it |
| The opportunity | problem definition, feasibility, competitors | have it |
| Our approach / scope / timeline | hypotheses and validation plan, PRD v1 features | have it, durations estimated (marked "Please confirm") |
| Success measures | the brief's numbers, hypotheses' measures | have it, only the numbers that exist |
| Team | project members (`core/team.js`) | **names and roles only, no experience** |
| Proof (case studies, testimonials) | nothing | **missing**: the slide is hidden until you add some |
| Investment | nothing | **missing**: no rate card or prices anywhere in the app |
| Your company's brand | the app's own brand only | **missing**: who the proposal is from |

## How it works

1. **Proposal object.** `core/proposal.js` builds one structured object from the project: client, problem, goals, phases, scope, timeline, team, pricing, proof, assumptions. Every field carries where it came from (project, AI, or you). The slides, the review checklist and the PDF all read this one object. It is saved with the project as a draft, with the last 10 versions and their timestamps.
2. **Generation.** Agent .0 writes each slide's copy through the local model, the same way PRD and Build do today. It writes one slide at a time, so you see progress and can stop at any point. Nothing goes to the cloud. If there's no model, the slides are filled from the project's own text, with nothing invented.
3. **No invented facts.** A name, number, quote or price only appears if it exists in the project or you typed it. If something is missing, the deck uses neutral wording and the gap becomes a Review item. The copy check strips em dashes and emojis.
4. **Review panel.** It has three groups:
   - **Blockers:** a missing price, or no client contact.
   - **Please confirm:** estimates, paraphrases and assumptions.
   - **Quality checks:** placeholder text, more than 60 words on a slide, totals that don't add up, dates out of order.

   Each item links to its slide and field. **Approve and export PDF** stays off until the blockers are fixed and every Please confirm item is confirmed. Approving records who, when and which version, then locks the proposal. **Edit again** starts a new version.
5. **PDF.** The modal's slide components are rendered as print HTML and printed by the existing server route (`/export/html-pdf`, Playwright), set to 16:9 landscape, one slide per page:
   - text stays selectable, with the embedded Public Sans fonts already used for the report PDF
   - title and metadata set, plus bookmarks
   - file name `<Client>-Proposal-<ID>-v<n>.pdf`
   - the PDF is saved with the project so it can be downloaded again
   - it is never emailed
6. **Editing.** You can edit any text inline on the slide. Phases, options, team and deliverables have small forms to add, remove and reorder. Each slide also has Regenerate (with an optional instruction), Undo/Redo, Reset and Hide, and you can reorder slides. Autosave shows "Saved".
7. **Accessibility.** The modal is the app's existing Dialog: focus is trapped, and pressing Escape with unsaved edits asks first. It goes full screen on phones and honours reduced motion. The logs record events only, never the proposal text.

## Files

- **New:**
  - `core/proposal.js` (object, validation, review checklist, price totals)
  - `core/proposalPrompts.js`
  - `views/proposal/ProposalCard.jsx`
  - `views/proposal/ProposalModal.jsx`
  - `views/proposal/slides/*.jsx`
  - `views/proposal/ReviewPanel.jsx`
  - `views/proposal/proposalPrint.js`
  - `proposal.pz.json`
- **Changed:**
  - `views/sprint/BuildPhase.jsx` (the container beside Readiness)
  - the server's `htmlPdf.ts` (16:9 page size option)
  - the Build manifest
- **Tests:**
  - **Units:** object building, totals, validation, the approval gate, a price change reaching every slide.
  - **Components:** modal focus and Escape, inline edit, Review panel, Approve off and on.
  - **PDF:** a sample deck from made-up fixture data. Checks page count, fonts, no placeholders, every slide fits.

## Done looks like

- The feature works, with all gates passing.
- A sample PDF is made from a made-up client.
- A short summary says where each slide's data comes from.
- Nothing is committed.
