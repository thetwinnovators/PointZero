import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Loader2, RefreshCw, Search } from 'lucide-react'
import { fetchAll } from '../../lib/search/aggregate.js'
import { searchWikipedia } from '../../lib/search/wikipedia.js'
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
//
// ── Wikipedia is asked directly, because the broad-web lane is fragile ───────
//
// `fetchAll`'s article lane is SearXNG plus a Jina fallback, and both fail in
// ways that produce an empty list rather than an error: a self-hosted SearXNG
// whose engines are rate-limited or CAPTCHA'd answers 200 with zero results,
// and Jina returns 401 for anonymous queries from networks it has decided
// against. Measured here, both were down and every result was a video — so the
// reading list was empty for a subject with plenty of coverage.
//
// Wikipedia is a direct API with no intermediary to be blocked, and an
// encyclopedia entry is exactly the right thing to hand somebody meeting a
// subject. The aggregator is still asked, so this improves rather than replaces
// it: when the broad-web lane is working its results appear above Wikipedia's.
//
// ── It is asked about the concepts, not about the lesson ─────────────────────
//
// "Understanding the Workshop Structure Workshop Strategy for PDA Quality Audit
// Platform" is a fine query for a search engine and a hopeless one for an
// encyclopedia, which has no article by that name and returns nothing. The
// lesson's own vocabulary is what Wikipedia can answer: stakeholders, workflows,
// user journeys.
//
// And it answers even when it should not — "pain points" came back as "Mobile
// virtual network enabler" — so a result is kept only when its title shares a
// word with the term that found it. An encyclopedia article about something
// else, presented as background reading, is worse than no article.

/** How many to show. Enough to be a reading list, few enough to read. */
const MAX_LINKS = 8

/** How many of the lesson's terms to look up. Each is a request. */
const MAX_TERMS = 4

/** Words too common to make a title relevant to a term. */
const STOPWORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was'])

const stems = (text) => String(text || '')
  .toLowerCase()
  .split(/[^a-z]+/)
  .filter((w) => w.length > 3 && !STOPWORDS.has(w))
  // Crude singularisation, which is all that is needed to match "workflows"
  // against "Workflow".
  .map((w) => w.replace(/(ies|es|s)$/, ''))

/**
 * Whether an article is plausibly about the term that found it.
 *
 * Wikipedia's search returns its best guess rather than nothing, so this is
 * what stops "pain points" being answered with "Mobile virtual network
 * enabler".
 */
function isAbout(term, title) {
  const wanted = stems(term)
  if (wanted.length === 0) return false
  const got = new Set(stems(title))
  return wanted.some((w) => got.has(w))
}

/** The concepts this lesson names, which is what an encyclopedia can answer. */
function conceptsOf(lesson, course) {
  return [...new Set([
    ...Object.keys(lesson?.glossary ?? {}),
    ...(course?.keyVocabulary ?? []),
  ])].map((t) => String(t || '').trim()).filter(Boolean).slice(0, MAX_TERMS)
}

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
      // Asked together rather than one after the other: Wikipedia is fast and
      // the aggregator is not, and waiting for the slow one to fail before
      // starting the reliable one would double the time to an empty list.
      const concepts = conceptsOf(lesson, course)
      const [aggregated, ...perConcept] = await Promise.all([
        fetchAll(query, ctrl.signal).catch(() => ({ items: [], errors: [{ source: 'all' }] })),
        // One lookup per concept, each kept only if the article is about it.
        ...concepts.map((term) => searchWikipedia(term, 1, ctrl.signal)
          .then((r) => r.filter((i) => isAbout(term, i.title)))
          .catch(() => [])),
      ])
      if (ctrl.signal.aborted) return
      const encyclopedia = perConcept.flat()

      const fromWeb = (aggregated.items || []).filter((i) => i?.url && !EXCLUDED_TYPES.has(i.type))
      const seen = new Set()
      const links = [...fromWeb, ...(encyclopedia || [])]
        .filter((i) => {
          if (!i?.url || seen.has(i.url)) return false
          seen.add(i.url)
          return true
        })
        .slice(0, MAX_LINKS)

      // An empty list has two very different causes and a reader deciding
      // whether to go and search themselves needs to know which. Videos coming
      // back while nothing else does is the signature of the broad-web lane
      // being blocked rather than of a subject nobody has written about.
      const onlyVideos = (aggregated.items || []).length > 0 && fromWeb.length === 0
      setState({
        status: 'done',
        items: links,
        error: links.length > 0
          ? null
          : onlyVideos || (aggregated.errors?.length ?? 0) > 0
            ? 'The web search sources did not answer — they are rate-limited or blocked from '
              + 'this network rather than out of material on this subject.'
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
