// src/pointzero/views/help/WhatsNew.jsx — What's new (Copilot update AW-7,
// SM-9). The notes are generated at release time from the app-guide diff
// (scripts/pointzero/manifest-diff.mjs whatsnew), never written by hand.
// After an update a one-time banner says so; Help lists everything, with
// Show me on each new control. The version you have seen is remembered in
// this browser only.

import { useState } from 'react'
import { TextLink } from '../../design/components/TextLink.jsx'
import { Sparkle, X, Crosshair } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { EmptyState } from '../../design/components/Misc.jsx'
import notes from '../../manifest/whatsnew.json'
import { manifest } from '../../manifest/index.js'
import { showMe } from '../copilot/guideStore.js'

const SEEN_KEY = 'pz_whatsnew_seen'
// A first visit has nothing "new": the release you start on counts as seen (usability test, 2026-12-03).
const readSeen = () => {
  try {
    const seen = localStorage.getItem(SEEN_KEY)
    if (seen == null) { localStorage.setItem(SEEN_KEY, notes.version); return notes.version }
    return seen
  } catch { return notes.version }
}
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, notes.version) } catch { /* per-viewer only */ } }

const headline = notes.added.filter((a) => a.kind !== 'components')
const controls = notes.added.filter((a) => a.kind === 'components')
const pageTitle = (id) => manifest.pages.find((p) => p.id === id)?.title ?? 'Everywhere'

/** The one-time banner after an update. */
export function WhatsNewBanner() {
  const [seen, setSeen] = useState(readSeen)
  if (!notes.added.length || seen === notes.version) return null
  const pages = headline.filter((a) => a.kind === 'pages').map((a) => a.label)
  const dismiss = () => { markSeen(); setSeen(notes.version) }
  return (
    <div role="region" aria-label="What's new" className="border-b border-line bg-copilot-tint">
      <div className="flex w-full flex-wrap items-center gap-3 px-10 py-2">
        <Sparkle size={16} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />
        <p className="flex-1 text-body text-ink">
          PointZero has {notes.added.length} new things{pages.length ? `, including ${pages.join(', ')}` : ''}.
        </p>
        <Button pzId="whatsnew.open" variant="secondary" size="sm" to="/help#help-whats-new" onClick={dismiss}>See what's new</Button>
        <Button pzId="whatsnew.dismiss" variant="tertiary" size="icon" icon={X} aria-label="Dismiss What's new" onClick={dismiss} />
      </div>
    </div>
  )
}

/** Everything new in this release, for Help. `onTopics()` goes back to the help topics. */
export function WhatsNewList({ onTopics = null }) {
  if (!notes.added.length) {
    return (
      <EmptyState icon={Sparkle} title="Nothing new since the last release"
        action={onTopics && <Button pzId="whatsnew.empty.topics" variant="secondary" size="sm" onClick={onTopics}>Back to the topics</Button>}>
        This list fills when PointZero is updated. The help topics cover everything it does today.
      </EmptyState>
    )
  }
  const byPage = {}
  for (const c of controls) (byPage[c.page ?? 'all'] ??= []).push(c)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption font-normal text-ink-soft">Since the last release ({notes.date}); generated from the app guide.</p>
      <ul className="flex flex-col">
        {headline.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start gap-2 border-b border-line py-2 last:border-0">
            <span className="flex min-w-[14rem] flex-1 flex-col">
              <span className="text-body font-medium text-ink">{a.label}</span>
              <span className="text-body text-ink">{a.text}</span>
            </span>
            {a.kind === 'pages' && a.route && !a.route.includes(':') && (
              <TextLink pzId="whatsnew.page" href={a.route} data-pz-entity-id={a.id}>Open</TextLink>
            )}
          </li>
        ))}
      </ul>
      {Object.entries(byPage).map(([page, list]) => (
        <details key={page} className="rounded-md border border-line px-3 py-2">
          <summary data-pz-id="whatsnew.group" data-pz-entity-id={page} className="cursor-pointer text-body font-medium text-ink">New on {pageTitle(page)} ({list.length})</summary>
          <ul className="mt-1">
            {list.map((c) => (
              <li key={c.id} className="flex items-start gap-2 border-b border-line py-1.5 last:border-0">
                <span className="flex flex-1 flex-col"><span className="text-body text-ink">{c.label}</span><span className="text-caption font-normal text-ink-soft">{c.text}</span></span>
                <button type="button" data-pz-id="whatsnew.show-me" data-pz-entity-id={c.id} onClick={() => showMe(c.id)}
                  className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-sm border border-copilot px-2 text-caption text-ink-soft hover:bg-copilot-tint">
                  <Crosshair size={12} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />Show me
                </button>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  )
}
