# PointZero usability

The "understandable without asking" commitment (Client Discovery update §5)
and how it is checked.

| File | What it is |
|------|-----------|
| `issues.md` | The numbered usability issue list: the D0 baseline review of every screen, and every issue since. |
| `test-kit.md` | How to run the sessions with people: five-second test, unassisted tasks, Copilot dependency check, SUS, first-click, think-aloud. |
| `terminology-baseline.json` | Known uses of words the terminology file says to avoid; may only go down. |
| `../../../src/pointzero/manifest/terminology.json` | One name per concept, for the UI, Help, Copilot and reports. |

Automated checks:

- `npm run check:pointzero-terms`: one name per concept.
- `npm run check:pointzero-design`: palette, corners, weights, contrast, no thick left borders.
- `src/pointzero/views/__tests__/usabilityRules.test.jsx`: one main heading, at most one primary button, every control named, on every screen.
- `src/pointzero/views/__tests__/unassistedTasks.test.jsx`: the core tasks done with no Copilot and no help.

The design rule (§5.2): every screen is understandable without Copilot, Help or
a tour. Copilot accelerates; it never rescues.
