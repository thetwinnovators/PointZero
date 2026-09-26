// src/lib/flowAI/landmarks.js
//
// Things inside a page, as opposed to the pages themselves.
//
// The feature list answers "where is Token Flow" — a destination in the left
// rail. It could not answer "where can I restart the daemon", because the
// answer is a panel on the System page, or "show me your Flow Trade
// strategies", because the answer is a tab inside Flow Trade. Both got sent to
// a page and left to hunt, which is the thing this was built to stop.
//
// ── Every entry must be anchored in the markup ───────────────────────────────
//
// A landmark carries a selector, and that selector must match something that
// actually renders. Matching on text or on a class would break the first time
// somebody rewords a heading or Tailwind reshuffles a className, and it would
// break silently — the glow would simply stop appearing. So each one points at
// a `data-fm-landmark` attribute placed deliberately, and a test asserts every
// entry here has its attribute somewhere in the source.

/** @typedef {{ key: string, name: string, route: string, selector: string,
 *   aliases: string[], what: string }} Landmark */

/** @type {Landmark[]} */
export const LANDMARKS = [
  {
    key: 'daemon-controls',
    name: 'Daemon controls',
    route: '/system',
    selector: '[data-fm-landmark="daemon-controls"]',
    aliases: [
      'restart the daemon', 'restart daemon', 'start the daemon', 'start daemon',
      'stop the daemon', 'stop daemon', 'daemon controls', 'daemon control',
    ],
    what: 'Start and stop the FlowAgent daemon, on the System page.',
  },
  {
    key: 'flow-trade-strategies',
    name: 'Flow Trade strategies',
    route: '/flow-trade',
    selector: '[data-fm-landmark="flow-trade-strategies"]',
    aliases: ['flow trade strategies', 'trade strategies', 'strategies tab', 'my strategies'],
    what: 'The Strategies tab in Flow Trade: which strategies are proven, proving or retired.',
  },
  {
    key: 'flow-trade-journal',
    name: 'Trade journal',
    route: '/flow-trade',
    selector: '[data-fm-landmark="flow-trade-journal"]',
    aliases: ['trade journal', 'trading journal', 'my trades'],
    what: 'The Trade journal tab in Flow Trade.',
  },
  {
    key: 'flow-trade-patterns',
    name: 'Flow Trade patterns',
    route: '/flow-trade',
    selector: '[data-fm-landmark="flow-trade-patterns"]',
    aliases: ['flow trade patterns', 'candlestick patterns', 'patterns tab'],
    what: 'The Patterns tab in Flow Trade.',
  },
  {
    key: 'flow-trade-readiness',
    name: 'Flow Trade readiness',
    route: '/flow-trade',
    selector: '[data-fm-landmark="flow-trade-readiness"]',
    aliases: ['autopilot readiness', 'flow trade readiness', 'readiness tab'],
    what: 'The Readiness tab in Flow Trade: whether autopilot has earned its place.',
  },
  {
    key: 'flow-trade-settings',
    name: 'Flow Trade settings',
    route: '/flow-trade',
    selector: '[data-fm-landmark="flow-trade-settings"]',
    aliases: ['flow trade settings', 'trading settings', 'watchlist'],
    what: 'The Settings tab in Flow Trade.',
  },

  // ── Flow Reports ──
  {
    key: 'import-responses',
    name: 'Import responses',
    route: '/flow-reports',
    selector: '[data-fm-landmark="import-responses"]',
    aliases: [
      'import responses', 'upload a response', 'upload response', 'upload my response',
      'upload the response.md', 'response.md', 'import a response document',
    ],
    what: 'Upload a Markdown document that answers a report — it becomes a response on each finding it names. Open a report first.',
  },
  {
    key: 'score-history',
    name: 'Score history',
    route: '/flow-reports',
    selector: '[data-fm-landmark="score-history"]',
    aliases: ['score history', 'previous runs', 'past runs', 'run history'],
    what: 'Every run of this report, newest first, with the score each produced. Open a report first.',
  },
  {
    key: 'score-trend',
    name: 'Score trend',
    route: '/flow-reports',
    selector: '[data-fm-landmark="score-trend"]',
    aliases: ['score trend', 'score graph', 'score chart'],
    what: 'The scores of every run drawn as a line, oldest first. Open a report first.',
  },
  {
    key: 'report-settings',
    name: 'Analysis settings',
    route: '/flow-reports',
    selector: '[data-fm-landmark="report-settings"]',
    aliases: ['analysis settings', 'report settings', 'scan settings', 'include docs'],
    what: 'What the next run reads: tests, documentation, dependency manifests, generated files. Open a report first.',
  },

  // ── Token Flow ──
  {
    key: 'token-flow-upload',
    name: 'Upload a file to Token Flow',
    route: '/token-flow',
    selector: '[data-fm-landmark="token-flow-upload"]',
    aliases: ['upload a file to token flow', 'upload text', 'load a file', 'upload a document to count'],
    what: 'Read a text file from this machine instead of pasting it. It is read in the browser and never leaves the machine.',
  },

  // ── Knowledge Base ──
  {
    key: 'knowledge-base-saved',
    name: 'Saved items',
    route: '/memory',
    selector: '[data-fm-landmark="knowledge-base-saved"]',
    aliases: ['saved items', 'my saved items', 'saved articles'],
    what: 'Everything saved, in the Knowledge Base.',
  },
  {
    key: 'knowledge-base-memory',
    name: 'Memory entries',
    route: '/memory',
    selector: '[data-fm-landmark="knowledge-base-memory"]',
    aliases: ['memory entries', 'what you remember', 'my memory'],
    what: 'What FlowAgent has remembered, in the Knowledge Base.',
  },
  {
    key: 'knowledge-base-sources',
    name: 'Source preferences',
    route: '/memory',
    selector: '[data-fm-landmark="knowledge-base-sources"]',
    aliases: ['source preferences', 'my sources', 'preferred sources'],
    what: 'Which sources are preferred when gathering, in the Knowledge Base.',
  },
  {
    key: 'knowledge-base-followed',
    name: 'Followed topics',
    route: '/memory',
    selector: '[data-fm-landmark="knowledge-base-followed"]',
    aliases: ['followed topics', 'topics I follow'],
    what: 'The topics being followed, in the Knowledge Base.',
  },

  // ── Workflows ──
  {
    key: 'workflows-scheduled',
    name: 'Scheduled workflows',
    route: '/workflows',
    selector: '[data-fm-landmark="workflows-scheduled"]',
    aliases: ['scheduled workflows', 'schedule a workflow', 'scheduled tab'],
    what: 'Workflows set to run on a schedule.',
  },
  {
    key: 'workflows-executions',
    name: 'Workflow executions',
    route: '/workflows',
    selector: '[data-fm-landmark="workflows-executions"]',
    aliases: ['workflow executions', 'workflow runs', 'executions tab'],
    what: 'What the workflows have actually run, and what happened.',
  },
  {
    key: 'workflows-calendar',
    name: 'Workflow calendar',
    route: '/workflows',
    selector: '[data-fm-landmark="workflows-calendar"]',
    aliases: ['workflow calendar', 'calendar tab'],
    what: 'The workflow schedule as a calendar.',
  },

  // ── Venture Flow ──
  {
    key: 'venture-flow-compare',
    name: 'Compare ventures',
    route: '/venture-flow',
    selector: '[data-fm-landmark="venture-flow-compare"]',
    aliases: ['compare ventures', 'compare ideas', 'venture comparison'],
    what: 'Venture ideas side by side.',
  },
  {
    key: 'venture-flow-submit',
    name: 'New analysis',
    route: '/venture-flow',
    selector: '[data-fm-landmark="venture-flow-submit"]',
    aliases: ['new analysis', 'new venture', 'submit an idea', 'add a venture idea'],
    what: 'Start a new venture analysis.',
  },
  {
    key: 'venture-flow-intel',
    name: 'Problem Intelligence',
    route: '/venture-flow',
    selector: '[data-fm-landmark="venture-flow-intel"]',
    aliases: ['problem intelligence'],
    what: 'The Problem Intelligence tab in Venture Flow.',
  },

  // ── Flow Globe ──
  {
    key: 'flow-globe-flights',
    name: 'Flights',
    route: '/globe',
    selector: '[data-fm-landmark="flow-globe-flights"]',
    aliases: ['flights', 'flight search', 'book a flight'],
    what: 'Flight search in Flow Globe.',
  },
  {
    key: 'flow-globe-places',
    name: 'My Places',
    route: '/globe',
    selector: '[data-fm-landmark="flow-globe-places"]',
    aliases: ['my places', 'saved places'],
    what: 'Places saved in Flow Globe.',
  },
  {
    key: 'flow-globe-directions',
    name: 'Directions',
    route: '/globe',
    selector: '[data-fm-landmark="flow-globe-directions"]',
    aliases: ['directions'],
    what: 'Directions in Flow Globe.',
  },
]

/** Longest alias first, so "restart the daemon" is not matched as "daemon" by a
 *  shorter entry that happens to appear earlier in the list. */
const MATCHERS = LANDMARKS
  .flatMap((l) => [
    { landmark: l, phrase: l.name.toLowerCase() },
    ...l.aliases.map((a) => ({ landmark: l, phrase: a.toLowerCase() })),
  ])
  .sort((a, b) => b.phrase.length - a.phrase.length)

/**
 * The landmark a question names, or null.
 *
 * Checked before features, because a landmark's phrase is the more specific of
 * the two: "Flow Trade strategies" contains "Flow Trade", and sending somebody
 * to the Flow Trade dashboard when they asked for strategies is the failure
 * this exists to fix.
 */
export function landmarkFromQuery(query) {
  const text = String(query || '').toLowerCase()
  if (!text.trim()) return null
  return MATCHERS.find((m) => text.includes(m.phrase))?.landmark ?? null
}
