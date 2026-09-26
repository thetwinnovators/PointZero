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
