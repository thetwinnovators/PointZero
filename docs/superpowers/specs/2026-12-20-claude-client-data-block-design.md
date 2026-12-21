# Keep client data from Claude: design

Date: 2026-12-20. Status: Approved by the user on 2026-12-20, with the mockup docs/pointzero/mockups/claude-client-protection.html (approved the same day). Plan: docs/superpowers/plans/2026-12-20-claude-client-data-block.md.

## Intent

The user's concern is Claude reading client data. Claude reaches a project through the MCP connector (simulated in this version, `core/claudeConnector.js`), signed in through an invited person's account. Today nothing stops a person from connecting Claude to a project full of a client's material. PointZero should make the safe choice by itself:

- A client project with Anonymize off: Claude is kept out.
- A client project with Anonymize on: Claude may read, but only a masked view, with no raw files.
- Any other project: nothing changes.

The user decided the second rule (2026-12-20): Anonymize, set by a person, is what lets Claude in. The user approved masking people's names as well as the client name, and keeping raw files from Claude.

## Goals

1. A client project with Anonymize off can never have Claude connected. Connect Claude is unavailable, and the panel says why.
2. Turning Anonymize off in a client project with Claude connected disconnects Claude at once. The disconnect is recorded in Project activities and shown in a toast.
3. In an anonymized project, everything Claude can read comes from one masked view of the project: the client name, people's names, email addresses and phone numbers are masked, and no raw file text is included.
4. A person can see exactly what Claude would read before connecting.

## Non-goals

- Changing what .0 reads. .0 runs on this computer and nothing leaves it; its file permissions (`read` or `stored_only`) stay as they are.
- Changing what Anonymize does for web research, titles or exports.
- A real MCP server. The connector stays simulated; this design sets the rules the simulation follows and that a real server would follow later.
- Detecting every possible personal detail. The view masks what PointZero knows and what has a reliable pattern; the preview covers the rest.

## Anti-goals (a failure even if it works)

- Raw file text reaching Claude in any project, for any tool.
- A protected project silently letting Claude in because a check ran only at connect time.
- A block with no way forward. Every blocked state offers the action that resolves it (no dead ends).
- Masking that changes what is stored. The view is computed; the project itself never changes.

## Which projects it covers

Client projects only (user, 2026-12-20): projects where `isClientProject(item)` is true (`projectMode === 'client_discovery'`). That is exactly where the Anonymize switch exists (About the client, and the Home client start), so every blocked project has a way forward. Home creates client and mixed starts in this mode.

Idea projects (`projectMode === 'idea'`) are not covered, even with uploaded files or a `projectType` of `client` or `mixed` from an older start. They keep today's behaviour.

One pure function decides this, `holdsClientMaterial(item)`, so the Share panel, the auto-disconnect and the tests all use the same rule.

## Turning it on or off

The protection is optional (user, 2026-12-20: "They can turn it on or off in the settings"). One switch in Settings, MCP connector, next to the tool switches: **Protect client projects from Claude**, with the line "Claude reads a client project only when Anonymize is on, and then only a masked copy."

- On by default (my call: the safe choice for a new install, and the reason the feature exists). The user can say otherwise.
- It applies to every project, like the tool switches, and is kept in this browser the same way (`localStorage`, next to `pz_mcp_tools_off`), with a subscribe function so open Share panels update at once.
- Off: every project behaves as today. No block, no masking, no preview button.
- Turning it on while Claude is connected to a client project with Anonymize off disconnects Claude there, the next time that project is open, with the same toast and activity entry as the auto-disconnect.
- Turning it off or on is recorded in the Project activities of the open project, if one is open, so the change is visible later.
- While it is off, the Connect Claude section in a client project shows one line: "Client projects are not protected from Claude. Change this in Settings." with a tertiary link to Settings, MCP connector.

## Who may connect

`claudeAccess(item, { protect })` returns one of three states, with `protect` read from the setting:

| State | When | Claude |
|---|---|---|
| `open` | Not a client project, or the setting is off | As today |
| `masked` | Setting on, client project, Anonymize on | May connect; reads only the masked view |
| `blocked` | Setting on, client project, Anonymize off | Cannot connect; disconnected if connected |

The existing limits still apply on top: the account's permission, the "Claude can" choice, and the tool switches in Settings. They can only take away.

## The masked view

`claudeView(item, { files, people })` builds the only thing Claude's tools read in a `masked` project. It is pure and returns a copy; the stored project is never changed.

- Client name: masked with the existing `maskClient` (the alias the person chose).
- People's names: names are masked and roles stay readable (my call after the builder check). A personal name is a known person's full name (the client contact, the invited team members, interviewees, and any stakeholder entry or stakeholders-line part that reads as a name rather than a role, such as two or more capitalised words not found in the role text). Once a full name is known, its first name and surname on their own are masked too. A name paired with a role ("Jane Doe, Operations director", "Jane Doe (sponsor)") becomes "the Operations director" or "the sponsor"; a name with no role becomes "Person 1", "Person 2" and so on, stable within the project. Roles and groups ("store managers", "pharmacists") are left as they are. The view needs its own parser for this: `peopleIn` in `core/questions.js` splits "Name, Role" into two entries and drops roles in brackets, so it is not reused as is.
- Email addresses and phone numbers: replaced by pattern with "[email]" and "[phone]".
- Files: no raw text and no file notes. Each file appears only as "File 1", "File 2", with its type. What PointZero drew from the files (cards, facts, hypotheses) is included, masked like everything else. A word-for-word quote from a file counts as raw file text (my call after the builder check): conflict quotes in `core/conflicts.js` and status notes such as `A client document says otherwise: "<quote>" (<file>)` become "A quote from File 2", so the conflict and its outcome stay visible but the client's words do not.
- Comments and Project activities: masked the same way.

Every simulated tool (`list_projects`, `get_project`, `read_phase`, `search_project`) reads from this view in a `masked` project. `add_comment` and `update_card` proposals that Claude writes are stored as Claude wrote them (they contain masked labels), and wait in Review as today.

The simulation itself must keep to this too (my call after the builder check; the user's concern is what Claude reads). Today no tool reads project data: the simulated Claude in `views/team/PresenceLayer.jsx` reads the live page, quotes up to 120 characters of on-screen text in Project activities ("Highlighted text ...") and puts card headings into its Review proposals (`draftFor(kind, heading(el))`). In a `masked` project:
- every quote and heading the simulated Claude records passes through the same masking as `claudeView`;
- it never highlights, quotes or moves into Upload documents or any file panel;
- the preview dialog and the simulation share one masking function, so the preview shows what Claude would record.

Limit stated in the app: a person PointZero was never told about can still appear by name in text someone typed. The preview is how a person checks.

## Interface (needs an approved mockup)

All of it lives in the existing Connect Claude section of the Share panel, the existing MCP connector section of Settings, and one new dialog. No new page.

- `blocked`: the section shows a short reason ("This is a client project and Anonymize is off, so Claude cannot connect.") with a primary button **Turn on Anonymize**, which opens About the client where the switch is. Connect Claude is not shown.
- `masked`: Connect Claude works as today, with one line under it ("Claude reads a masked copy: names, emails and phone numbers hidden, no files.") and a tertiary button **See what Claude will read**.
- **See what Claude will read** opens a dialog with the masked view of the current project, by tab, and a count of what was masked (for example, "1 client name, 6 people, 2 emails, 4 files left out"). Footer: Connect Claude (primary) and Cancel.
- Auto-disconnect: a toast ("Claude disconnected from Kel A.'s account: Anonymize is off in this client project.") and an entry in Project activities.
- `open`: unchanged, except the one-line note in a client project while the setting is off.
- Settings, MCP connector: the **Protect client projects from Claude** switch above the tool table.

Every new control gets a `pz.json` entry. Strings follow the writing rules and stay under 45 words.

## Approaches considered

1. **One masked view at the connector edge (chosen).** Every tool reads from `claudeView`; the rule lives in one place and the preview shows exactly the same data. Cost: the view is rebuilt when a tool is called, which is cheap for one project.
2. **Mask inside each tool.** Each tool masks its own output. Rejected: four places to keep in step, and the preview could drift from what tools return.
3. **Store a masked copy of each project.** Rejected: a second copy to keep in sync with every edit, and a stale copy would leak or mislead.

## Constraints

- Project text stays on this computer. Nothing here sends data anywhere.
- Only fake data in tests. The real client project `vf_mxdo0vvl_s0q1` is never opened.
- No hex or rgb values in views; 14 px text floor; no em dashes; one .0 button per page; modal footers have a CTA and Cancel.
- The connector is simulated; labels in the app that already say so stay.

## Tests

- `holdsClientMaterial`: true for a client-discovery project, false for an idea project with uploaded files or a `client` or `mixed` type.
- `claudeAccess` for the three states, including a client project whose Anonymize is switched off and back on, and every client project returning `open` when the setting is off.
- The setting: on by default, kept across reloads, and turning it on disconnects Claude from a client project with Anonymize off.
- `claudeView`: client name, stakeholder "Name, Role" to "the Role", unknown-role people to stable numbered labels, email and phone patterns, files reduced to labels with no text or notes, and the stored project left unchanged.
- Share panel: blocked state shows the reason and Turn on Anonymize, and no Connect Claude; masked state shows the preview button.
- Auto-disconnect when Anonymize is turned off with Claude connected, with the activity entry.

## Left to the builder

- Where the auto-disconnect check runs (where the team and the project both load is the natural place).
- How interviewee names are found in the interview answers data.
- Exact email and phone patterns, as long as the tests above pass.
