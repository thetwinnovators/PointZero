# Protect client projects from Claude: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the simulated Claude connector out of client projects with Anonymize off, and give it only a masked copy when Anonymize is on, behind one Settings switch that is on by default.

**Architecture:** Two pure core modules carry the rules: `core/claudeProtect.js` (the setting, `claudeAccess`, and which connected accounts must be dropped) and `core/claudeView.js` (one masker shared by the preview dialog and the simulated Claude, plus the masked view). The views only read those: Settings gets a checkbox, the Share panel's Connect Claude section gets three states and a preview dialog, ClientWorkspace runs the auto-disconnect, and PresenceLayer masks what the simulated Claude records.

**Tech Stack:** React 18, react-router, Vitest, @testing-library/react, Tailwind tokens. App code in `src/pointzero`.

**Spec:** `docs/superpowers/specs/2026-12-20-claude-client-data-block-design.md`. **Approved mockup:** `docs/pointzero/mockups/claude-client-protection.html`. Where the two differ in wording, the mockup wins (it was approved later).

All paths below are relative to `src/pointzero/` unless they start with `docs/`. Run tests from the worktree root: `C:\Users\JenoU\Documents\PointZero\.claude\worktrees\pointzero-first-time-fixes`.

## Global Constraints

- Covers client projects only: `isClientProject(item)` (`projectMode === 'client_discovery'`). Idea projects keep today's behaviour, even with uploaded files or a `client`/`mixed` `projectType`.
- Setting key `pz_mcp_protect_clients` in `localStorage`, value `"off"` when turned off; missing or anything else means on. On by default.
- The stored project is never changed by masking. Masking builds copies.
- No raw file text and no file notes ever reach the view or the simulated Claude's records in a masked project.
- No hex or rgb values in views. 14 px text floor (exceptions: chip 13, card label 12, source link 11 bold). Sentence case. No em dashes. No emojis.
- Writing rules for every string: none of ensure, enable, foster, comprehensive (any form); no sentence starting with "By"; no "A & B" pairs except exact app tab names; a capital letter after a colon; 45 words per string at most.
- Every new `pzId` / `data-pz-id` gets an entry in the right `*.pz.json`; the manifest test must stay green.
- Modals: CTA (primary) and Cancel in the Dialog footer.
- ".0" is the agent's name, never "Copilot", in any new string.
- Only fake data in tests. Never open the real client project `vf_mxdo0vvl_s0q1`.
- Git: do not commit unless the user asks in this session. When asked, stage only the files a task lists. Never push to `origin` (FM-AI).

## Review Focus

1. **Anonymize on with the alias left empty.** Claude reads "the client" in place of the name, and the preview counts 1 client name. Test in Task 2.
2. **Anonymize on with no client name.** State is `masked`, nothing breaks, the client-name count is 0. Test in Task 2.
3. **Claude connected through two accounts when the project becomes blocked.** Both are dropped, with one activity entry each. Test in Task 1.
4. **A stakeholders line with only roles** ("Operations director (sponsor), store managers, pharmacists"). Nothing in it is masked. Test in Task 2.
5. **A file name inside other text**, such as a fact's source note `From "02_Request_for_Service.docx", chosen over a conflicting figure`. The name becomes "File 1". Test in Task 2.

---

### Task 1: The setting and who may connect

**Files:**
- Create: `core/claudeProtect.js`
- Test: `core/__tests__/claudeProtect.test.js`

**Interfaces:**
- Consumes: `isClientProject` from `core/clientDiscovery.js`; `aliasOf` from the same file; `setClaude` from `core/claudeConnector.js`.
- Produces:
  - `PROTECT_KEY = 'pz_mcp_protect_clients'`
  - `protectClients(): boolean`
  - `setProtectClients(on: boolean): boolean` (returns the new value, tells subscribers)
  - `subscribeProtect(fn: (on: boolean) => void): () => void`
  - `holdsClientMaterial(item): boolean`
  - `claudeAccess(item, { protect = protectClients() } = {}): 'open' | 'masked' | 'blocked'`
  - `dropBlockedClaude(item, members, { protect = protectClients() } = {}): { members, dropped: Member[] }`

- [ ] **Step 1: Write the failing tests**

```js
import { describe, it, expect, beforeEach } from 'vitest'
import { PROTECT_KEY, protectClients, setProtectClients, subscribeProtect, holdsClientMaterial, claudeAccess, dropBlockedClaude } from '../claudeProtect.js'

const client = (anon) => ({ id: 'p1', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: anon, alias: 'HamCom' } })
const idea = { id: 'p2', projectMode: 'idea', projectType: 'mixed' }

beforeEach(() => localStorage.clear())

describe('the setting', () => {
  it('is on by default and kept across reads', () => {
    expect(protectClients()).toBe(true)
    setProtectClients(false)
    expect(localStorage.getItem(PROTECT_KEY)).toBe('off')
    expect(protectClients()).toBe(false)
    setProtectClients(true)
    expect(protectClients()).toBe(true)
  })
  it('tells subscribers', () => {
    const seen = []
    const off = subscribeProtect((on) => seen.push(on))
    setProtectClients(false); off(); setProtectClients(true)
    expect(seen).toEqual([false])
  })
})

describe('holdsClientMaterial', () => {
  it('is true for a client-discovery project only', () => {
    expect(holdsClientMaterial(client(false))).toBe(true)
    expect(holdsClientMaterial(idea)).toBe(false)
    expect(holdsClientMaterial({ projectMode: 'idea', projectType: 'client' })).toBe(false)
  })
})

describe('claudeAccess', () => {
  it('gives the three states', () => {
    expect(claudeAccess(idea, { protect: true })).toBe('open')
    expect(claudeAccess(client(true), { protect: true })).toBe('masked')
    expect(claudeAccess(client(false), { protect: true })).toBe('blocked')
  })
  it('follows Anonymize off and back on', () => {
    const p = client(true)
    expect(claudeAccess({ ...p, anonymize: { enabled: false } }, { protect: true })).toBe('blocked')
    expect(claudeAccess({ ...p, anonymize: { enabled: true, alias: '' } }, { protect: true })).toBe('masked')
  })
  it('is open for every project when the setting is off', () => {
    expect(claudeAccess(client(false), { protect: false })).toBe('open')
    expect(claudeAccess(client(true), { protect: false })).toBe('open')
  })
  it('reads the stored setting by default', () => {
    expect(claudeAccess(client(false))).toBe('blocked')
    setProtectClients(false)
    expect(claudeAccess(client(false))).toBe('open')
  })
})

describe('dropBlockedClaude', () => {
  const team = [
    { id: 'a', name: 'Kel A.', role: 'edit', claude: true },
    { id: 'b', name: 'Sarika K.', role: 'comment', claude: true, claudeRole: 'view' },
    { id: 'c', name: 'Nazli U.', role: 'view' },
  ]
  it('drops every connected account in a blocked project', () => {
    const { members, dropped } = dropBlockedClaude(client(false), team, { protect: true })
    expect(dropped.map((m) => m.id)).toEqual(['a', 'b'])
    expect(members.some((m) => m.claude || m.claudeRole)).toBe(false)
    expect(members).toHaveLength(3)
  })
  it('drops nothing when masked, open, or the setting is off', () => {
    expect(dropBlockedClaude(client(true), team, { protect: true }).dropped).toEqual([])
    expect(dropBlockedClaude(idea, team, { protect: true }).dropped).toEqual([])
    expect(dropBlockedClaude(client(false), team, { protect: false }).dropped).toEqual([])
  })
  it('returns the same members array when nothing is dropped', () => {
    expect(dropBlockedClaude(client(true), team, { protect: true }).members).toBe(team)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pointzero/core/__tests__/claudeProtect.test.js`
Expected: FAIL, cannot resolve `../claudeProtect.js`.

- [ ] **Step 3: Implement `core/claudeProtect.js`**

Follow the `toolsOff` pattern in `core/claudeConnector.js` (try/catch around storage, a `Set` of listeners). `claudeAccess`: `open` if `!protect || !holdsClientMaterial(item)`, else `masked` if `aliasOf(item)` is non-null, else `blocked`. `dropBlockedClaude` disconnects with `setClaude(members, id, false)` for each `m.claude` member when access is `blocked`. Header comment quotes the user: "make this feature optional to the user . They can turn it on or off in the settings".

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pointzero/core/__tests__/claudeProtect.test.js`
Expected: PASS, 10 tests.

---

### Task 2: The masker and the masked view

**Files:**
- Create: `core/claudeView.js`
- Test: `core/__tests__/claudeView.test.js`

**Interfaces:**
- Consumes: `maskClient`, `aliasOf`, `INTAKE_FIELDS` from `core/clientDiscovery.js`; `register` from `core/hypotheses.js`; `conflictsOf` from `core/conflicts.js`; `threadsOf` from `core/comments.js`; `SECTIONS` from `core/discovery.js`; `OWNER` from `core/team.js`.
- Produces:
  - `peopleOf(item, members = []): { name: string, role: string | null }[]` (deduplicated by name, in order: stakeholders line, stakeholder entries `item.stakeholders[].name`, interviewees when the interview answers data holds a person's name (how to find them is left to you, per the spec), OWNER, team members)
  - `maskerFor(item, { files = [], members = [] } = {}): Masker` where
    `Masker = { mask(text: string): string, segments(text: string): { text: string, masked: boolean }[], files: { id, label, type }[], people: { name, label }[], counts(): { client: number, people: number, emails: number, phones: number, files: number } }`
  - `claudeView(item, { files = [], members = [], activities = [] } = {}): { project, files, comments, activities, counts }`
  - `previewSections(view): { key: string, label: string, lines: string[] }[]`

The algorithms the tests do not fully pin, decided here:

- **Names vs roles.** Split the stakeholders line on `;` and new lines, then on commas. A part is a *name* when it matches `^[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]*\.?){1,2}$` and none of its words is a role word (`Director, Manager, Officer, Head, Lead, Chief, VP, President, Operations, Team, Board, Owner, Sponsor, Planner, Supervisor`, case-insensitive). "Name (role)" gives that name with the bracket as its role. A name followed by a part that is not a name takes that part as its role, and the part is consumed. Everything else is a role or group and is left alone. Team members and OWNER are always names, with no role.
- **Labels.** A person with a role is `the <role as written>`; without one, `Person N`, counting only people without a role, in `peopleOf` order, starting at 1 (in the test data: Tom Reyes 1, Mat K. 2, Kel A. 3). At the start of a sentence the label is capitalised (same rule as `maskClient`).
- **Order of replacement in `mask`.** Client name (via `maskClient`), then file names (longest first; the name with and without its extension), then full names (longest first), then first names and surnames of known full names on their own (whole words, 3+ letters, never an initial like "A."), then emails, then phones, then file quotes. Possessives survive ("Kel A.'s" becomes "Person 1's").
- **Emails:** `/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g` to `[email]`.
- **Phones:** a run of digits, spaces, `(`, `)`, `.`, `-` with a leading `+`, or with 10 or more digits; never commas, so `1,270,578` and `2024-2026` stay. To `[phone]`.
- **File quotes:** after file names are labelled, `“…” (File N)` and `"…" (File N)` (up to 600 characters inside) become `a quote from File N`.
- **Files** are labelled `File 1`, `File 2` in the order given; `type` is the upper-case extension or `FILE`.
- **The view** deep-copies `item` with every string passed through `mask`, then for each conflict side that has a `file`: drop `quote`, set `value` to `a quote from File N` and `file` to its label. `files` holds only `{ label, type }`. `comments` is `threadsOf(item)` masked. `activities` is the given list with `title`, `body` and `who` masked.
- **Preview sections**, in order, leaving out empty ones: `Define` (each intake field as `Label: value`, client name left out), one section per `SECTIONS` entry with entries, labelled by its `title` (each entry's first non-empty of `text`, `title`, `name`, `label`), `Hypotheses & validation plan` (each hypothesis text), `Conflicts` (each `about`, then its sides' values), `Comments and activities`. This replaces the mockup's phase-tab labels with section titles, because sections do not map one-to-one to phases; the layout stays as approved.

- [ ] **Step 1: Write the failing tests**

```js
import { describe, it, expect } from 'vitest'
import { peopleOf, maskerFor, claudeView, previewSections } from '../claudeView.js'

const base = () => ({
  id: 'p1', projectMode: 'client_discovery',
  anonymize: { enabled: true, alias: 'HamCom' },
  clientProfile: { clientName: 'Harlan & Cole', stakeholders: 'Jane Doe, Operations director; Ravi Patel (sponsor), store managers, Tom Reyes', problemYours: "Harlan & Cole ships late. Jane says Harlan & Cole's planners are stretched." },
  hypotheses: [{ id: 'h1', text: 'Call Jane Doe on +44 161 555 0100 or jane.doe@harlan.example', status: 'assumed' }],
  conflicts: [{ id: 'c1', kind: 'hypothesis', key: 'h1', about: 'Plant count', state: 'open', sides: [{ label: 'Brief', value: 'Three plants' }, { label: 'Doc', value: 'Four plants', quote: 'We run four plants', file: '02_Request_for_Service.docx' }] }],
  notes: 'From "02_Request_for_Service.docx", chosen over a conflicting figure. A client document says otherwise: "We run four plants" (02_Request_for_Service.docx). Revenue 1,270,578 in 2024-2026.',
})
const files = [{ id: 'f1', name: '02_Request_for_Service.docx', notes: 'RAW NOTES' }, { id: 'f2', name: 'plants.xlsx' }]
const members = [{ id: 'a', name: 'Kel A.', role: 'edit' }]

describe('peopleOf', () => {
  it('pairs names with roles and leaves roles alone', () => {
    expect(peopleOf(base(), members)).toEqual([
      { name: 'Jane Doe', role: 'Operations director' },
      { name: 'Ravi Patel', role: 'sponsor' },
      { name: 'Tom Reyes', role: null },
      { name: 'Mat K.', role: null },
      { name: 'Kel A.', role: null },
    ])
  })
  it('finds no one in a line of roles only', () => {
    const item = { clientProfile: { stakeholders: 'Operations director (sponsor), store managers, pharmacists' } }
    expect(peopleOf(item).filter((p) => p.name !== 'Mat K.')).toEqual([])
  })
})

describe('maskerFor', () => {
  const m = () => maskerFor(base(), { files, members })
  it('masks the client name, people, first names and possessives', () => {
    expect(m().mask("Harlan & Cole ships late. Jane says Harlan & Cole's planners are stretched."))
      .toBe("HamCom ships late. The Operations director says HamCom's planners are stretched.")
    expect(m().mask("Kel A.'s note for Tom Reyes")).toBe("Person 3's note for Person 1")
  })
  it('masks emails and phones but not money or year ranges', () => {
    expect(m().mask('Call +44 161 555 0100, (614) 555-0142 or jane.doe@harlan.example'))
      .toBe('Call [phone], [phone] or [email]')
    expect(m().mask('Revenue 1,270,578 in 2024-2026, 81% on time')).toBe('Revenue 1,270,578 in 2024-2026, 81% on time')
  })
  it('turns file names and file quotes into labels', () => {
    expect(m().mask('From "02_Request_for_Service.docx", chosen over a conflicting figure'))
      .toBe('From "File 1", chosen over a conflicting figure')
    expect(m().mask('A client document says otherwise: "We run four plants" (02_Request_for_Service.docx)'))
      .toBe('A client document says otherwise: a quote from File 1')
    expect(m().files).toEqual([{ id: 'f1', label: 'File 1', type: 'DOCX' }, { id: 'f2', label: 'File 2', type: 'XLSX' }])
  })
  it('marks masked parts in segments', () => {
    expect(m().segments('Harlan & Cole and Kel A.')).toEqual([
      { text: 'HamCom', masked: true }, { text: ' and ', masked: false }, { text: 'Person 3', masked: true },
    ])
  })
  it('uses "the client" when the alias is empty, and copes with no client name', () => {
    const blank = { ...base(), anonymize: { enabled: true, alias: '' } }
    expect(maskerFor(blank).mask('Harlan & Cole ships late')).toBe('The client ships late')
    const noName = { ...base(), clientProfile: { stakeholders: '' } }
    const k = maskerFor(noName)
    expect(k.mask('Nothing to hide')).toBe('Nothing to hide')
    expect(k.counts().client).toBe(0)
  })
})

describe('claudeView', () => {
  it('leaves the stored project unchanged', () => {
    const item = base(); const before = structuredClone(item)
    claudeView(item, { files, members })
    expect(item).toEqual(before)
  })
  it('holds no raw file text, notes, quotes or real names', () => {
    const v = claudeView(base(), { files, members, activities: [{ title: 'Highlighted text', body: '“Jane Doe at Harlan & Cole”', who: 'Kel A.' }] })
    const all = JSON.stringify(v)
    for (const s of ['RAW NOTES', 'We run four plants', '02_Request_for_Service', 'Harlan', 'Jane', 'Doe', 'Kel A.', 'jane.doe@', '555 0100']) expect(all).not.toContain(s)
    expect(v.files).toEqual([{ label: 'File 1', type: 'DOCX' }, { label: 'File 2', type: 'XLSX' }])
    expect(v.project.conflicts[0].sides[1]).toMatchObject({ value: 'a quote from File 1', file: 'File 1' })
    expect(v.project.conflicts[0].sides[1].quote).toBeUndefined()
    expect(v.counts).toMatchObject({ client: 1, emails: 1, phones: 1, files: 2 })
  })
  it('gives preview sections with Define first', () => {
    const s = previewSections(claudeView(base(), { files, members }))
    expect(s[0].label).toBe('Define')
    expect(s.map((x) => x.label)).toContain('Hypotheses & validation plan')
    expect(s.flatMap((x) => x.lines).join(' ')).not.toContain('Harlan')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/pointzero/core/__tests__/claudeView.test.js`
Expected: FAIL, cannot resolve `../claudeView.js`.

- [ ] **Step 3: Implement `core/claudeView.js`** with the rules above. Pure, no React, no storage. `counts()` counts distinct client-name masks as 1 when any happened (0 when there is no name), people as the number of known people, emails and phones as replacements made across all `mask` calls on that masker, files as `files.length`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/pointzero/core/__tests__/claudeView.test.js`
Expected: PASS.

---

### Task 3: The switch in Settings

**Files:**
- Modify: `views/settings/McpSettings.jsx` (new block between the `<dl>` and "Tools it offers")
- Modify: `views/settings/settings.pz.json` (component `settings.mcp.protect`)
- Test: `views/settings/__tests__/mcpProtect.test.jsx` (create the folder if missing)

**Interfaces:**
- Consumes: `protectClients`, `setProtectClients`, `subscribeProtect` from Task 1.

- [ ] **Step 1: Write the failing test**

```jsx
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import McpSettings from '../McpSettings.jsx'
import { protectClients } from '../../../core/claudeProtect.js'

beforeEach(() => localStorage.clear())

it('shows the switch on by default and turns protection off', () => {
  render(<MemoryRouter><McpSettings /></MemoryRouter>)
  const box = screen.getByRole('checkbox', { name: /Protect client projects from Claude/ })
  expect(box).toBeChecked()
  fireEvent.click(box)
  expect(protectClients()).toBe(false)
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/pointzero/views/settings/__tests__/mcpProtect.test.jsx`
Expected: FAIL, no checkbox with that name.

- [ ] **Step 3: Add the block.** A `<div data-pz-id="settings.mcp.protect.section">` with `<h3>Client projects</h3>` and `<Checkbox pzId="settings.mcp.protect" label="Protect client projects from Claude" description="Claude reads a client project only when Anonymize is on, and then only a masked copy, with names, emails and phone numbers hidden and no files. Applies to every client project." />`, state from `useState(protectClients)` plus `useEffect(() => subscribeProtect(setOn), [])`. Add both ids to `settings.pz.json` with `appearsOn: ["page.settings"]`.

- [ ] **Step 4: Run the test and the manifest test**

Run: `npx vitest run src/pointzero/views/settings/__tests__/mcpProtect.test.jsx src/pointzero/manifest`
Expected: PASS.

---

### Task 4: Connect Claude states and the preview dialog

**Files:**
- Create: `views/team/ClaudePreview.jsx`
- Create: `views/team/claudeHooks.js`
- Modify: `views/team/TeamBar.jsx` (props `item = null`, `files = []`, `onTurnOnAnonymize`; the `team.claude` section around lines 294 to 360)
- Modify: `views/sprint/workspace.pz.json` (new components below)
- Test: `views/team/__tests__/claudeStates.test.jsx`

**Interfaces:**
- Consumes: Task 1 (`claudeAccess`, `subscribeProtect`, `protectClients`), Task 2 (`claudeView`, `previewSections`, `maskerFor`).
- Produces:
  - `useProtectClients(): boolean` in `views/team/claudeHooks.js` (state + subscription)
  - `useProjectFiles(projectId): { id, name }[]` in the same file (`listAttachments(projectId)`, `[]` on error or while loading)
  - `<ClaudePreview open item members files onClose onConnect />`, default export of `views/team/ClaudePreview.jsx`
  - `TeamBar` and `TeamPanel` accept `item`, `files`, `onTurnOnAnonymize`; with `item` null the section is exactly as today.

The copy, from the approved mockup:
- Blocked notice (warning tone, lock icon): title "Claude cannot connect to this client project." body "Anonymize is off, so Claude would read the client's name and files. Turn on Anonymize and Claude can read a masked copy instead." Buttons: **Turn on Anonymize** (`team.claude.blocked.anonymize`, primary, calls `onClose()` then `onTurnOnAnonymize()`), **Protection settings** (`team.claude.blocked.settings`, tertiary, `to="/settings#settings-mcp"`). The account and "Claude can" fields, Connect Claude, Choose tools and connector settings are not rendered. Wrapper `team.claude.blocked`.
- Masked note (info tone, shield icon), under the connect row: "Claude reads a masked copy of this project, with {alias} in place of the client's name, people's names, emails and phone numbers hidden, and no files." With no client name: "Claude reads a masked copy of this project, with people's names, emails and phone numbers hidden, and no files." Button **See what Claude will read** (`team.claude.preview.open`, tertiary, eye icon). Wrapper `team.claude.masked`.
- Protection off, client project only: "Client projects are not protected from Claude, so it reads this project as it is." with **Change in Settings** (`team.claude.unprotected.settings`, tertiary, gear icon, `to="/settings#settings-mcp"`). Wrapper `team.claude.unprotected`.
- Dialog `team.claude.preview`, title "What Claude will read", subtitle "A masked copy of {projectTitle(item)}, built just now. The project itself does not change." Chips: "{n} client name", "{n} people", "{n} emails", "{n} phone number(s)", "{n} files left out", skipping zeros, singular for 1. Left list of `previewSections` labels with "{n} items", right pane the chosen section's lines rendered from `maskerFor(...).segments` with masked parts shaded (`bg-primary-soft` for people and client, `bg-subtle text-ink-soft` for file labels). Footer note "Names PointZero was never told about can still appear in typed text. Check before you connect." Footer buttons **Cancel** (`team.claude.preview.cancel`) and **Connect Claude** (`team.claude.preview.connect`, primary; connects the account picked in the panel with its "Claude can" choice, then closes).

- [ ] **Step 1: Write the failing tests**

```jsx
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import TeamBar from '../TeamBar.jsx'
import { setProtectClients } from '../../../core/claudeProtect.js'

const team = [{ id: 'a', name: 'Kel A.', role: 'edit', colour: 'teal' }]
const client = (on) => ({ id: 'p1', title: 'HamCom scheduling', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: on, alias: 'HamCom' } })
const open = (item, extra = {}) => {
  render(<MemoryRouter><TeamBar projectId="p1" members={team} onSave={() => {}} item={item} files={[]} {...extra} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /^Share/ }))
  return screen.getByRole('dialog')
}

beforeEach(() => { localStorage.clear() })

describe('Connect Claude in a client project', () => {
  it('blocked: reason and Turn on Anonymize, no Connect Claude', () => {
    const onTurnOnAnonymize = vi.fn()
    const d = open(client(false), { onTurnOnAnonymize })
    expect(within(d).getByText('Claude cannot connect to this client project.')).toBeTruthy()
    expect(within(d).queryByRole('button', { name: 'Connect Claude' })).toBeNull()
    fireEvent.click(within(d).getByRole('button', { name: 'Turn on Anonymize' }))
    expect(onTurnOnAnonymize).toHaveBeenCalled()
  })
  it('masked: Connect Claude and the preview button, which opens the dialog', () => {
    const d = open(client(true))
    expect(within(d).getByRole('button', { name: 'Connect Claude' })).toBeTruthy()
    fireEvent.click(within(d).getByRole('button', { name: 'See what Claude will read' }))
    const preview = screen.getByRole('dialog', { name: 'What Claude will read' })
    expect(within(preview).getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(within(preview).queryByText(/Harlan/)).toBeNull()
  })
  it('protection off: the note and today\'s controls', () => {
    setProtectClients(false)
    const d = open(client(false))
    expect(within(d).getByText(/Client projects are not protected from Claude/)).toBeTruthy()
    expect(within(d).getByRole('button', { name: 'Connect Claude' })).toBeTruthy()
  })
  it('an idea project shows today\'s section', () => {
    const d = open({ id: 'p2', projectMode: 'idea' })
    expect(within(d).queryByText(/not protected/)).toBeNull()
    expect(within(d).queryByText(/masked copy/)).toBeNull()
  })
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/pointzero/views/team/__tests__/claudeStates.test.jsx`
Expected: FAIL, no "Claude cannot connect" text.

- [ ] **Step 3: Implement** `claudeHooks.js`, `ClaudePreview.jsx` (use `Dialog` from `design/components/Dialog.jsx` with its `footer`, the chip from `design/components/Tag.jsx` or `Badge.jsx`, whichever the design system uses for 13 px pills), and the three states in `TeamBar.jsx`, computed with `claudeAccess(item, { protect: useProtectClients() })`. Add every new id above to `views/sprint/workspace.pz.json` with the same `appearsOn` as `team.claude.connect` plus the client pages that already list `team.claude`.

- [ ] **Step 4: Run the tests and the manifest test**

Run: `npx vitest run src/pointzero/views/team src/pointzero/manifest`
Expected: PASS.

---

### Task 5: Auto-disconnect and the way to Anonymize

**Files:**
- Modify: `views/team/claudeHooks.js` (add `useClaudeGuard`)
- Modify: `views/client/ClientWorkspace.jsx` (around lines 114 and 235: load files, run the guard, pass `item`, `files`, `onTurnOnAnonymize` to `TeamBar`, and `item`, `files` to `PresenceLayer`)
- Modify: `views/client/FramePhase.jsx` (focus the Anonymize checkbox on `?focus=anonymize`)
- Test: `views/team/__tests__/claudeGuard.test.jsx`

**Interfaces:**
- Consumes: `dropBlockedClaude` (Task 1), `useProtectClients`, `useProjectFiles` (Task 4), `recordTeam` from `core/teamActivity.js`, `showToast` from `ui/toastStore.js`.
- Produces: `useClaudeGuard(item, members, saveMembers): void`.

Behaviour: an effect on `[item?.anonymize?.enabled, protect, members]` calls `dropBlockedClaude(item, members, { protect })`; when `dropped` is not empty it calls `saveMembers(members)` once, and for each dropped member records `{ actor: 'team', who: m.name, colour: m.colour, photo: m.photo, via: 'claude', where: 'Share', title: 'Claude disconnected', body: \`Anonymize was turned off in this client project, so PointZero disconnected Claude from ${m.name}'s account.\` }` and shows a toast `{ severity: 'success', title: \`Claude disconnected from ${m.name}'s account\`, body: \`Anonymize is off in this client project, so Claude cannot read it. ${m.name}'s own access is unchanged.\`, durationMs: 6000 }`. This one effect covers Anonymize turned off, and protection turned on while away (it runs when the project opens).

`onTurnOnAnonymize` in ClientWorkspace is `() => goTo('frame', null, { focus: 'anonymize' })`. FramePhase, when `params.get('focus') === 'anonymize'`, scrolls `[data-pz-id="frame.anonymize"]` into view, focuses its input, and removes `focus` from the URL.

The Settings switch is on its own page, so no project is open when it changes; its effect shows in the Share panel note and in this disconnect entry. That replaces the spec's "recorded in the open project" line.

- [ ] **Step 1: Write the failing tests**

```jsx
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
vi.mock('../../../ui/toastStore.js', () => ({ showToast: vi.fn() }))
import { showToast } from '../../../ui/toastStore.js'
import { useClaudeGuard } from '../claudeHooks.js'
import { loadTeamActivity } from '../../../core/teamActivity.js'
import { setProtectClients } from '../../../core/claudeProtect.js'

const team = [{ id: 'a', name: 'Kel A.', role: 'edit', claude: true }, { id: 'b', name: 'Nazli U.', role: 'view', claude: true }]
const item = (on) => ({ id: 'g1', projectMode: 'client_discovery', clientProfile: { clientName: 'X Co' }, anonymize: { enabled: on, alias: 'Alias' } })

beforeEach(() => { localStorage.clear(); vi.clearAllMocks() })

it('disconnects every Claude account when Anonymize goes off', () => {
  const save = vi.fn()
  const { rerender } = renderHook(({ p }) => useClaudeGuard(p, team, save), { initialProps: { p: item(true) } })
  expect(save).not.toHaveBeenCalled()
  rerender({ p: item(false) })
  expect(save).toHaveBeenCalledTimes(1)
  expect(save.mock.calls[0][0].some((m) => m.claude)).toBe(false)
  expect(loadTeamActivity('g1').filter((e) => e.title === 'Claude disconnected')).toHaveLength(2)
  expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Claude disconnected from Kel A.'s account" }))
})

it('does nothing when protection is off', () => {
  setProtectClients(false)
  const save = vi.fn()
  renderHook(() => useClaudeGuard(item(false), team, save))
  expect(save).not.toHaveBeenCalled()
})
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/pointzero/views/team/__tests__/claudeGuard.test.jsx`
Expected: FAIL, `useClaudeGuard` is not exported.

- [ ] **Step 3: Implement** `useClaudeGuard` and the ClientWorkspace and FramePhase changes.

- [ ] **Step 4: Run the guard tests and the client workspace tests**

Run: `npx vitest run src/pointzero/views/team src/pointzero/views/__tests__/workspace.test.jsx src/pointzero/views/client`
Expected: PASS.

---

### Task 6: The simulated Claude keeps to the masked view

**Files:**
- Modify: `views/team/PresenceLayer.jsx` (props `item = null`, `files = []`; `note` near line 168, `suggest` near line 174, target pickers near lines 56 to 60)
- Modify: `views/sprint/AttachmentsPanel.jsx` (add `data-pz-files` on its outermost element)
- Test: `views/team/__tests__/presenceMask.test.js`

**Interfaces:**
- Consumes: `claudeAccess` (Task 1), `maskerFor` (Task 2), `useProtectClients` (Task 4).
- Produces: `claudeRecordFilter(item, { protect, files, members }): { text(s: string): string, allows(el: Element): boolean }`, exported from `views/team/PresenceLayer.jsx`, so the rule can be tested without the animation.

Behaviour: when `claudeAccess(item, { protect }) === 'masked'` and the teammate is Claude (`viaClaude.current`), `note` bodies and titles and `suggest` targets pass through `text`, and `allows(el)` is false for any element inside `[data-pz-files]`, so the target pickers skip it and Claude never moves to, highlights or quotes it. In every other case `text` returns its input and `allows` is always true. People who are not Claude are not filtered.

- [ ] **Step 1: Write the failing test**

```js
import { it, expect } from 'vitest'
import { claudeRecordFilter } from '../PresenceLayer.jsx'

const item = { id: 'p1', projectMode: 'client_discovery', clientProfile: { clientName: 'Harlan & Cole' }, anonymize: { enabled: true, alias: 'HamCom' } }

it('masks what Claude records and keeps it out of file panels', () => {
  const f = claudeRecordFilter(item, { protect: true, files: [{ id: 'f1', name: 'brief.pdf' }], members: [] })
  expect(f.text('“Harlan & Cole runs brief.pdf”')).toBe('“HamCom runs File 1”')
  document.body.innerHTML = '<div data-pz-files><p id="in">x</p></div><p id="out">y</p>'
  expect(f.allows(document.getElementById('in'))).toBe(false)
  expect(f.allows(document.getElementById('out'))).toBe(true)
})

it('changes nothing when open', () => {
  const f = claudeRecordFilter({ ...item, projectMode: 'idea' }, { protect: true, files: [], members: [] })
  expect(f.text('Harlan & Cole')).toBe('Harlan & Cole')
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/pointzero/views/team/__tests__/presenceMask.test.js`
Expected: FAIL, `claudeRecordFilter` is not exported.

- [ ] **Step 3: Implement** the filter and wire it into `note`, `suggest` and the target pickers for Claude teammates only.

- [ ] **Step 4: Run the team tests**

Run: `npx vitest run src/pointzero/views/team`
Expected: PASS.

---

### Task 7: Whole check

**Files:** none new.

- [ ] **Step 1: Run the full PointZero suite**

Run: `npm run test:pointzero`
Expected: Every test passes, the same count as before plus the new ones.

- [ ] **Step 2: Build**

Run: `npx vite build`
Expected: Builds with no errors.

- [ ] **Step 3: Check it in the sandbox app on localhost:5180** in a temporary browser tab, on the HamCom demo project `vf_mxg7cq9y_7f02` (sandbox copy only; ask before changing it):
  - Anonymize on: the Share panel shows the masked note; the preview shows HamCom, no "Harlan", files as File N.
  - Turn Anonymize off with Claude connected through an account: Claude is disconnected, the toast and the activity entry appear, and the panel shows the blocked notice; Turn on Anonymize lands on the checkbox.
  - Settings, MCP connector: turn protection off; the panel shows the unprotected note. Turn it back on.
  - Restore Anonymize on and any team changes afterwards. Close the tab.

- [ ] **Step 4: Scan new strings against the writing rules**

Run: `grep -nE "ensur|enabl|foster|comprehensive|—" src/pointzero/core/claudeProtect.js src/pointzero/core/claudeView.js src/pointzero/views/team/ClaudePreview.jsx src/pointzero/views/team/claudeHooks.js`
Expected: No output.
