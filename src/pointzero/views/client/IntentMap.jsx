// src/pointzero/views/client/IntentMap.jsx — the intent map (Client
// Discovery update §3.3, CD-7, UX-12, test 14): business intents → user
// intents → UI intents → the hypotheses that test them, as four columns with
// lines between what is linked. Gaps and conflicts are marked on each intent
// with an icon and a word, never colour alone. Every node is a button with
// its links in its name, so the map reads the same with a keyboard or a
// screen reader; selecting one highlights everything linked to it.

import { useLayoutEffect, useRef, useState } from 'react'
import { AlertTriangle, CircleDashed, Zap } from 'lucide-react'
import { STATUS, isPending } from '../../core/hypotheses.js'
import { connectedTo, entryTitle, INTENT_KINDS, labelOf } from '../../core/discovery.js'
import HypothesisBadge from './HypothesisBadge.jsx'

const COLUMNS = [
  { key: 'business', title: 'Business intents' },
  { key: 'user', title: 'User intents' },
  { key: 'ui', title: 'UI intents' },
  { key: 'hypotheses', title: 'Hypotheses' },
]

/** `map` is intentMap(item); `selected` an id or null; `onSelect(id)`. */
export default function IntentMap({ item, map, selected, onSelect }) {
  const box = useRef(null)
  const [lines, setLines] = useState([])
  const lit = selected ? connectedTo(map, selected) : null
  const gapsOf = (id) => map.gaps.filter((g) => g.intentId === id)
  const conflictsOf = (id) => map.conflicts.filter((c) => c.a === id || c.b === id)
  const byId = Object.fromEntries([...map.business, ...map.user, ...map.ui].map((e) => [e.id, e]))

  // Draw the links from where the nodes really are; redraw when the layout changes.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return undefined
    const draw = () => {
      const o = el.getBoundingClientRect()
      const at = (id) => el.querySelector(`[data-map-node="${id}"]`)?.getBoundingClientRect()
      setLines(map.edges.map((e) => {
        const a = at(e.from), b = at(e.to)
        if (!a || !b || !a.width) return null
        // Left node's right edge to right node's left edge; serves runs right to left.
        const [l, r] = a.left < b.left ? [a, b] : [b, a]
        return { ...e, x1: l.right - o.left, y1: l.top + l.height / 2 - o.top, x2: r.left - o.left, y2: r.top + r.height / 2 - o.top }
      }).filter(Boolean))
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(draw)
    ro.observe(el)
    return () => ro.disconnect()
  }, [map, selected]) // eslint-disable-line react-hooks/exhaustive-deps

  const describe = (e) => {
    const k = INTENT_KINDS[e.kind]
    const serves = (e.serves ?? []).map((id) => byId[id]).filter(Boolean)
    const servedBy = Object.values(byId).filter((x) => (x.serves ?? []).includes(e.id))
    const tests = map.edges.filter((x) => x.kind === 'tests' && x.from === e.id).length
    return [
      `${k.label}: ${entryTitle(item, e)}.`,
      serves.length ? `Serves ${serves.map((x) => entryTitle(item, x)).join('; ')}.` : null,
      servedBy.length ? `Served by ${servedBy.length} ${servedBy.length === 1 ? 'intent' : 'intents'}.` : null,
      tests ? `Tested by ${tests} ${tests === 1 ? 'hypothesis' : 'hypotheses'}.` : null,
      ...gapsOf(e.id).map((g) => (g.severity === 'gap' ? `Gap: ${g.text}` : `Untested: ${g.text}`)),
      conflictsOf(e.id).length ? `Marked as conflicting with ${conflictsOf(e.id).length}.` : null,
    ].filter(Boolean).join(' ')
  }

  const node = (e, kind) => {
    const isH = kind === 'hypotheses'
    const gaps = isH ? [] : gapsOf(e.id)
    const hard = gaps.some((g) => g.severity === 'gap')
    const untested = gaps.some((g) => g.severity === 'untested')
    const conflict = !isH && conflictsOf(e.id).length > 0
    const dim = lit && !lit.has(e.id)
    return (
      <li key={e.id}>
        <button
          type="button"
          data-pz-id="users.map.node"
          data-pz-entity-id={e.id}
          data-map-node={e.id}
          aria-pressed={selected === e.id}
          aria-label={isH ? `Hypothesis: ${e.statement}. ${STATUS[e.status]?.label}.` : describe(e)}
          onClick={() => onSelect(selected === e.id ? null : e.id)}
          className={`relative flex w-full flex-col gap-2 rounded-md border bg-page p-3.5 text-left shadow-card transition-[opacity,box-shadow,border-color] duration-200 ease-out-soft hover:shadow-raised ${selected === e.id ? 'border-primary ring-1 ring-primary' : hard ? 'border-park-accent' : 'border-line'} ${dim ? 'opacity-40' : ''}`}
        >
          {!isH && e.kind === 'ui' && <span className="text-caption text-ink">{e.screen}</span>}
          <span className="line-clamp-3 text-caption text-ink">{isH ? e.statement : e.text}</span>
          <span className="flex flex-wrap items-center gap-1">
            <HypothesisBadge status={isH ? e.status : labelOf(item, e).status} />
            {hard && <span className="inline-flex items-center gap-1 rounded-pill border border-park-accent bg-park-tint px-2 py-0.5 text-caption font-normal text-ink"><AlertTriangle size={12} strokeWidth={1.5} aria-hidden="true" />Gap</span>}
            {!hard && untested && <span className="inline-flex items-center gap-1 rounded-pill border border-line bg-subtle px-2 py-0.5 text-caption font-normal text-ink"><CircleDashed size={12} strokeWidth={1.5} aria-hidden="true" />Untested</span>}
            {conflict && <span className="inline-flex items-center gap-1 rounded-pill border border-drop-accent bg-drop-tint px-2 py-0.5 text-caption font-normal text-ink"><Zap size={12} strokeWidth={1.5} aria-hidden="true" />Conflict</span>}
          </span>
        </button>
      </li>
    )
  }

  return (
    <figure className="flex flex-col gap-5" data-pz-id="users.map" aria-label="Intent map">
      <div ref={box} className="relative">
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          {lines.map((l) => {
            const on = lit && lit.has(l.from) && lit.has(l.to)
            const mid = (l.x1 + l.x2) / 2
            return (
              <path key={`${l.from}-${l.to}-${l.kind}`} d={`M${l.x1} ${l.y1} C${mid} ${l.y1} ${mid} ${l.y2} ${l.x2} ${l.y2}`} fill="none"
                className={`${on ? 'stroke-primary' : l.kind === 'tests' ? 'stroke-primary-soft' : 'stroke-ink-muted'} ${lit && !on ? 'opacity-30' : ''}`}
                strokeWidth={on ? 2 : 1.25} strokeDasharray={l.kind === 'tests' ? '4 3' : undefined} />
            )
          })}
        </svg>
        <div className="relative grid gap-6 md:grid-cols-4 md:gap-12">
          {COLUMNS.map((c) => {
            const list = c.key === 'hypotheses' ? map.hypotheses.filter((h) => !isPending(h)) : map[c.key]
            return (
              <section key={c.key} aria-labelledby={`col-${c.key}`} className="flex flex-col gap-3">
                <h3 id={`col-${c.key}`} className="text-caption text-ink">{c.title} <span className="font-data font-normal">({list.length})</span></h3>
                {list.length ? <ul className="flex flex-col gap-4">{list.map((e) => node(e, c.key))}</ul> : <p className="rounded-md border border-dashed border-ink-muted px-2 py-3 text-caption font-normal text-ink">None yet.</p>}
              </section>
            )
          })}
        </div>
      </div>
      <figcaption className="flex max-w-[80ch] flex-col gap-2 text-caption font-normal text-ink">
        <span>How to read this: each column serves the one to its left; a line joins two linked intents, and a dashed line joins an intent to a hypothesis that tests it. Select an intent to see everything linked to it.</span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Legend">
          <span className="inline-flex items-center gap-1.5"><svg width="24" height="8" aria-hidden="true"><path d="M0 4H24" className="stroke-ink-muted" strokeWidth="1.25" /></svg>Serves</span>
          <span className="inline-flex items-center gap-1.5"><svg width="24" height="8" aria-hidden="true"><path d="M0 4H24" className="stroke-primary-soft" strokeWidth="1.25" strokeDasharray="4 3" /></svg>Tested by</span>
          <span className="inline-flex items-center gap-1"><AlertTriangle size={12} strokeWidth={1.5} aria-hidden="true" />Gap: something is missing a link</span>
          <span className="inline-flex items-center gap-1"><CircleDashed size={12} strokeWidth={1.5} aria-hidden="true" />Untested: no hypothesis checks it</span>
          <span className="inline-flex items-center gap-1"><Zap size={12} strokeWidth={1.5} aria-hidden="true" />Conflict: you marked it</span>
        </span>
      </figcaption>
    </figure>
  )
}
