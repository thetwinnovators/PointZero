import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Loader2, RefreshCw, Search } from 'lucide-react'
import { fetchAll } from '../../lib/search/aggregate.js'
import { hostOf } from '../../lib/search/result.js'
import { lessonSearchQuery } from '../searchQuery.js'

// Reading on the lesson's subject, from the web.
//
// ── The links are found, never written ───────────────────────────────────────
//
// The obvious build is to ask the model for "five good articles on audit
// cycles", and it will happily produce five — titles, publishers and URLs that
// look exactly right and mostly do not exist. A list of plausible dead links is
// worse than no list, because every one costs a click to disprove and the whole
// section stops being trustworthy after the first.
//
// So these come from FlowAgent's own search aggregator, which is the same
// retrieval the rest of the app uses. Every link here was returned by a real
// source for a real query. The domain is shown on each one, because where
// something came from is most of how you decide whether to read it.
//
// ── Videos are next door, so this is the other half ──────────────────────────
//
// The block above finds videos. This is deliberately everything that is not a
// video: documentation, articles, references, discussion. Between them a reader
// gets both ways in.

/** How many to show. Enough to be a reading list, few enough to read. */
const MAX_LINKS = 8

/** Videos belong to the block above this one. */
const EXCLUDED_TYPES = new Set(['video'])

export default function FurtherReading({ lesson, course }) {
  const [state, setState] = useState({ status: 'idle', items: [], error: null })
  const abortRef = useRef(null)
  // The query is stable for a lesson, so a remount must not re-fetch what the
  // aggregator has already cached — it caches by query, which does that for us.
  //
  // Built by `lessonSearchQuery` rather than from `course.topic`: a topic can be
  // an entire pasted document, and searching for a document returns nothing,
  // which reads as a subject with no coverage rather than as a broken query.
  const query = lessonSearchQuery(lesson, course)

  const load = useCallback(async () => {
    if (!query) return
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setState({ status: 'loading', items: [], error: null })
    try {
      const { items, errors } = await fetchAll(query, ctrl.signal)
      const links = (items || [])
        .filter((i) => i?.url && !EXCLUDED_TYPES.has(i.type))
        .slice(0, MAX_LINKS)
      if (ctrl.signal.aborted) return
      setState({
        status: 'done',
        items: links,
        // Every source failing is a different thing from finding nothing, and a
        // reader deciding whether to search themselves needs to know which.
        error: links.length === 0 && (errors?.length ?? 0) > 0
          ? 'Every source failed to answer. This is a network or adapter problem, not an '
            + 'empty subject.'
          : null,
      })
    } catch (e) {
      if (ctrl.signal.aborted) return
      setState({ status: 'done', items: [], error: e?.message || 'The search could not run.' })
    }
  }, [query])

  useEffect(() => {
    void load()
    return () => abortRef.current?.abort()
  }, [load])

  if (!query) return null

  return (
    <div className="mb-8">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-400">
          Further reading on this subject
        </h3>
        {state.status === 'done' && (
          <button
            onClick={() => void load()}
            className="flex items-center gap-1 text-[11px] text-slate-400 transition-colors
              hover:text-slate-700"
          >
            <RefreshCw size={10} /> Search again
          </button>
        )}
      </div>

      {state.status === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 size={12} className="animate-spin" /> Looking for reading on “{lesson.title}”…
        </p>
      )}

      {state.status === 'done' && state.items.length > 0 && (
        <div className="space-y-2">
          {state.items.map((item) => (
            <a
              key={item.id || item.url}
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex w-full items-start gap-3 rounded-lg border border-slate-200
                bg-white/80 p-3.5 text-left transition-all hover:border-slate-300 hover:bg-white"
            >
              <div className="mt-0.5 flex-shrink-0 rounded-lg bg-indigo-50 p-1.5 text-indigo-500">
                <ExternalLink size={12} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium leading-snug text-slate-800">
                  {item.title || item.url}
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                  {/* Where it came from, because that is most of how somebody
                      decides whether it is worth reading. */}
                  <span className="font-medium text-slate-400">{hostOf(item.url)}</span>
                  {(item.summary || item.excerpt) && (
                    <span className="line-clamp-1">· {item.summary || item.excerpt}</span>
                  )}
                </p>
              </div>
              <span className="mt-0.5 flex-shrink-0 text-[10px] font-medium uppercase
                tracking-wide text-slate-400 transition-colors group-hover:text-slate-600">
                Open ↗
              </span>
            </a>
          ))}
        </div>
      )}

      {state.status === 'done' && state.items.length === 0 && (
        <div className="rounded-lg border border-slate-200 bg-white/60 p-3.5">
          <p className="text-xs leading-relaxed text-slate-500">
            {state.error
              ?? 'Nothing came back for this lesson. Rather than list links that were not '
                + 'found, this is empty — you can search it yourself below.'}
          </p>
          <a
            href={`https://duckduckgo.com/?q=${encodeURIComponent(query)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600
              hover:text-indigo-700"
          >
            <Search size={11} /> Search the web for “{lesson.title}”
          </a>
        </div>
      )}
    </div>
  )
}
