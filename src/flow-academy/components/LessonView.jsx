import { useEffect, useMemo, useState } from 'react'
import { Highlight, themes } from 'prism-react-renderer'
import {
  Loader2, BookOpen, Target, Lightbulb, RotateCcw, Play, FileText,
  ChevronLeft, ChevronRight, Download, HelpCircle,
} from 'lucide-react'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { generateLessonContent, generateLessonStudy } from '../courseGenerator.js'
import { downloadLessonPdf } from '../lessonPdfApi.js'
import VideoPlayerModal from '../../components/content/VideoPlayerModal.jsx'
import ArticleReader from '../../components/content/ArticleReader.jsx'
import FurtherReading from './FurtherReading.jsx'
import { lessonSearchQuery } from '../searchQuery.js'

// ── Glossary tooltip ──────────────────────────────────────────────────────────
// Wraps a recognised term in a dashed underline; shows its definition on hover.
function GlossaryTerm({ term, definition }) {
  const [visible, setVisible] = useState(false)
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
    >
      <span className="border-b border-dashed border-indigo-300/60 cursor-help">
        {term}
      </span>
      {visible && (
        <span
          className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-56 p-3 rounded-lg text-xs text-white/90 leading-relaxed z-50 pointer-events-none"
          style={{
            background: 'rgba(12,14,26,0.97)',
            boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
            border: '1px solid rgba(99,102,241,0.18)',
          }}
        >
          <span className="block font-semibold text-teal-300 mb-1">{term}</span>
          {definition}
          {/* downward arrow */}
          <span
            className="absolute top-full left-1/2 -translate-x-1/2 w-0 h-0"
            style={{ borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '5px solid rgba(12,14,26,0.97)' }}
          />
        </span>
      )}
    </span>
  )
}

// ── Escape helper for building term-match regex ───────────────────────────────
function escapeRe(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ── Inline code style ─────────────────────────────────────────────────────────
const INLINE_CODE_STYLE = { background: 'rgba(99,102,241,0.08)', borderColor: 'rgba(99,102,241,0.18)', color: '#4338ca' }
const INLINE_CODE_CLASS = 'px-1.5 py-0.5 rounded-md font-mono text-[0.85em] border'

// Detects code-like tokens in plain prose that the AI didn't wrap in backticks:
//   • .method() / .method(args)  — dot-notation calls  e.g. .items(), .keys()
//   • snake_case identifiers     — e.g. my_dict, squared_numbers
// Split uses a capture group so odd-indexed segments are the matched tokens.
const AUTO_CODE_RE = /(\.[a-zA-Z_]\w*\([^)]{0,30}\)|[a-z_][a-z0-9]*(?:_[a-z0-9]+)+)/

function InlineCode({ children, codeKey }) {
  return (
    <code key={codeKey} className={INLINE_CODE_CLASS} style={INLINE_CODE_STYLE}>
      {children}
    </code>
  )
}

// ── Inline backtick → <code> renderer + optional glossary highlighting ────────
// glossary: { [term.toLowerCase()]: definition } — pass {} to skip highlighting.
// usedTerms: Set shared across all calls for this lesson (first-occurrence only).
function renderText(text, glossary = {}, usedTerms = new Set()) {
  const terms = Object.keys(glossary)

  // Level 1 — split on explicit backtick code spans
  const backtickParts = String(text).split(/(`[^`\n]+`)/)

  return backtickParts.flatMap((part, i) => {
    // Explicit backtick code — never scan further inside
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return [<InlineCode key={`bt${i}`}>{part.slice(1, -1)}</InlineCode>]
    }

    // Level 2 — scan prose for glossary terms (first occurrence only)
    let glossaryParts
    if (terms.length) {
      const sorted  = [...terms].sort((a, b) => b.length - a.length)
      const pattern = new RegExp(`(\\b(?:${sorted.map(escapeRe).join('|')})\\b)`, 'gi')
      glossaryParts = part.split(pattern)
    } else {
      glossaryParts = [part]
    }

    return glossaryParts.flatMap((sp, j) => {
      const gkey  = `${i}-${j}`
      const lower = sp.toLowerCase()
      const def   = glossary[lower]

      // Glossary term — render tooltip, skip further scanning
      if (def && !usedTerms.has(lower)) {
        usedTerms.add(lower)
        return [<GlossaryTerm key={gkey} term={sp} definition={def} />]
      }

      // Level 3 — auto-detect code patterns in remaining plain prose
      // (.method(), snake_case_identifiers) that AI forgot to backtick-wrap
      const codeParts = sp.split(AUTO_CODE_RE)
      if (codeParts.length <= 1) return [<span key={gkey}>{sp}</span>]

      return codeParts.map((cp, k) => {
        if (!cp) return null
        const ck = `${gkey}-${k}`
        // Odd indices are the captured code tokens
        return k % 2 === 1
          ? <InlineCode key={ck}>{cp}</InlineCode>
          : <span key={ck}>{cp}</span>
      }).filter(Boolean)
    })
  })
}

// ── Dark code block with line numbers ─────────────────────────────────────────
const LESSON_THEME = {
  ...themes.vsDark,
  plain: { ...themes.vsDark.plain, backgroundColor: '#1a1d2e' },
}

function CodeBlock({ code, language }) {
  const lang = language || 'python'
  return (
    <div className="rounded-lg overflow-hidden font-mono text-sm" style={{ background: '#1a1d2e' }}>
      {/* macOS-style header */}
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-white/[0.05]">
        <div className="flex gap-1.5">
          <div className="w-3 h-3 rounded-full" style={{ background: '#ff5f57' }} />
          <div className="w-3 h-3 rounded-full" style={{ background: '#febc2e' }} />
          <div className="w-3 h-3 rounded-full" style={{ background: '#28c840' }} />
        </div>
        {language && (
          <span className="text-[10px] uppercase tracking-widest font-medium" style={{ color: 'rgba(255,255,255,0.2)' }}>
            {language}
          </span>
        )}
      </div>
      {/* Highlighted lines */}
      <Highlight theme={LESSON_THEME} code={String(code || '').trimEnd()} language={lang}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <div className="overflow-x-auto p-4">
            <table className="border-collapse w-full">
              <tbody>
                {tokens.map((line, i) => (
                  <tr key={i} className="leading-7" {...getLineProps({ line })}>
                    <td
                      className="pr-5 text-right select-none align-top w-8"
                      style={{ color: 'rgba(255,255,255,0.18)', fontVariantNumeric: 'tabular-nums', fontSize: '11px', minWidth: '2rem' }}
                    >
                      {i + 1}
                    </td>
                    <td className="align-top whitespace-pre">
                      {line.map((token, key) => (
                        <span key={key} {...getTokenProps({ token })} />
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Highlight>
    </div>
  )
}

// ── Legacy example parser ─────────────────────────────────────────────────────
// Old lessons stored examples as plain strings with code embedded inline.
// This extracts code blocks by heuristic so they always render as CodeBlock.

function isCodeLine(line) {
  const t = line.trim()
  if (!t) return false
  if (t.startsWith('#')) return true   // comment
  // Common code keywords at start of line
  if (/^(def |elif |else:|for |while |try:|except|import |from |return |class |print\(|with |if [a-z_])/.test(t)) return true
  // Assignment: lowercase_name = ...
  if (/^[a-z_]\w*\s*(\[.*\])?\s*=(?!=)/.test(t)) return true
  // Function call as statement: name(...)
  if (/^[a-z_]\w*\s*\(/.test(t)) return true
  // Indented (continuation lines inside a block)
  if (/^(\s{2,}|\t)/.test(line) && t.length > 0) return true
  return false
}

function parseExampleText(raw) {
  // Strip leading "Example N:" / "Example N." prefix the AI sometimes adds
  const text = raw.replace(/^Example\s+\d+[:.]\s*/i, '').trim()
  const blocks = text.split(/\n{2,}/)
  const segments = []
  for (const block of blocks) {
    if (!block.trim()) continue
    const lines     = block.split('\n')
    const nonEmpty  = lines.filter((l) => l.trim())
    const codeLikes = nonEmpty.filter(isCodeLine)
    const isCode    = nonEmpty.length > 0 && codeLikes.length / nonEmpty.length >= 0.5
    segments.push({ type: isCode ? 'code' : 'prose', content: block.trim() })
  }
  return segments
}

// Stop words that don't help with relevance matching
const STOP_WORDS = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'have', 'will', 'your', 'how', 'what', 'into', 'they', 'not', 'its', 'been'])

function useRelatedItems(course, lesson) {
  const saves = useStoreSelector(s => s.saves)
  return useMemo(() => {
    const allSaves = Object.values(saves || {})
    if (!allSaves.length) return []

    const tokenize = (str) =>
      String(str || '').toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !STOP_WORDS.has(w))

    const topicKws  = new Set(tokenize(course.topic))
    const courseKws = new Set(tokenize(course.title))

    // Lesson-specific keywords: title + objectives + summary + (if generated)
    // explanation text and glossary terms. The richer the pool, the more precise
    // the match — so this improves automatically once a lesson has been generated.
    const lessonKws = new Set([
      ...tokenize(lesson.title),
      ...(lesson.objectives || []).flatMap(tokenize),
      ...(lesson.summary ? tokenize(lesson.summary) : []),
      // Post-generation: explanation text provides rich domain-specific vocabulary
      ...(lesson.explanation ? tokenize(lesson.explanation).filter((w) => w.length > 4) : []),
      // Glossary keys are precise terms explicitly defined in this lesson
      ...(lesson.glossary ? Object.keys(lesson.glossary).flatMap(tokenize) : []),
    ])
    // Strip broad topic/course terms so they can't inflate the lesson score
    for (const kw of topicKws)  lessonKws.delete(kw)
    for (const kw of courseKws) lessonKws.delete(kw)

    if (!topicKws.size && !lessonKws.size) return []

    return allSaves
      .map(({ item }) => {
        if (!item?.title) return null
        const haystack = `${item.title} ${item.summary || item.excerpt || ''}`.toLowerCase()

        let lessonScore = 0
        let broadScore  = 0
        for (const kw of lessonKws) if (haystack.includes(kw)) lessonScore += 3
        for (const kw of topicKws)  if (haystack.includes(kw)) broadScore  += 2
        for (const kw of courseKws) if (haystack.includes(kw)) broadScore  += 1

        // Hard gates:
        // 1. Must hit at least 3 lesson-specific keywords (lessonScore >= 9) — raised
        //    from 6 to prevent tangential content from passing on generic terms.
        // 2. Must also match the course topic with at least 2 hits (broadScore >= 4)
        //    so content from unrelated domains can't slip through on shared vocabulary.
        if (lessonScore < 9) return null
        if (broadScore  < 4) return null
        return { item, score: lessonScore + broadScore }
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ item }) => item)
  }, [saves, course.topic, course.title, lesson.title, lesson.objectives, lesson.summary, lesson.explanation, lesson.glossary])
}

/**
 * Previous and next, by position in the syllabus.
 *
 * Both are plain links to a neighbouring lesson. Nothing here consults
 * `status`: the quiz records what you scored, it does not decide where you may
 * go, and a reader who wants to see how lesson 4 ends before starting lesson 3
 * is allowed to.
 */
export function LessonNav({ course, lesson, onOpenLesson }) {
  const ordered = [...course.lessons].sort((a, b) => a.order - b.order)
  const at = ordered.findIndex((l) => l.id === lesson.id)
  const prev = at > 0 ? ordered[at - 1] : null
  const next = at >= 0 && at < ordered.length - 1 ? ordered[at + 1] : null
  if (!prev && !next) return null

  const side = 'flex-1 min-w-0 flex items-center gap-2.5 p-3.5 rounded-lg border border-slate-200 '
    + 'bg-white/70 hover:border-teal-300 hover:bg-teal-50/40 transition-all text-left'

  return (
    <div className="mt-3 flex items-stretch gap-3">
      {prev ? (
        <button onClick={() => onOpenLesson(prev.id)} className={side}>
          <ChevronLeft size={15} className="text-slate-400 flex-shrink-0" />
          <span className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">Previous</span>
            <span className="block text-sm font-medium text-slate-800 truncate">{prev.order + 1}. {prev.title}</span>
          </span>
        </button>
      ) : <div className="flex-1" />}
      {next ? (
        <button onClick={() => onOpenLesson(next.id)} className={`${side} justify-end text-right`}>
          <span className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-widest text-slate-400">Next</span>
            <span className="block text-sm font-medium text-slate-800 truncate">{next.order + 1}. {next.title}</span>
          </span>
          <ChevronRight size={15} className="text-slate-400 flex-shrink-0" />
        </button>
      ) : <div className="flex-1" />}
    </div>
  )
}

export default function LessonView({ course, lesson, onTakeQuiz, onOpenLesson }) {
  const { updateLesson, updateCourse } = useStoreActions()
  const [generating, setGenerating] = useState(false)
  const [genError, setGenError] = useState(null)
  const relatedItems = useRelatedItems(course, lesson)
  const [openVideo, setOpenVideo]     = useState(null)
  const [openArticle, setOpenArticle] = useState(null)
  const [pdfBusy, setPdfBusy]         = useState(false)
  const [pdfError, setPdfError]       = useState(null)
  const [studyBusy, setStudyBusy]     = useState(false)
  const [studyError, setStudyError]   = useState(null)

  // ── A lesson written before these sections existed ────────────────────────
  //
  // The deep dives, the questions and the practical steps were added after
  // courses had already been generated, and a lesson written on the Thursday
  // has an explanation, a glossary and a passed quiz with no `questions` key at
  // all. Nothing regenerates it: the effect below only runs when there is no
  // explanation, so an old lesson keeps its old shape for ever and the sections
  // are silently absent with no way to tell that from "the model had nothing to
  // say".
  //
  // Absent is said, not hidden, and filling it in is offered rather than done —
  // it is two model calls and about half a minute, and nobody should have that
  // happen to them for opening a page.
  const missingStudy = Boolean(lesson.explanation)
    && !(lesson.questions?.length)
    && !(lesson.termDetails?.length)
    && !(lesson.steps?.length)

  async function fillInStudy() {
    if (!OLLAMA_CONFIG.enabled) {
      setStudyError('Ollama is not enabled. Turn it on in Settings and make sure it is running.')
      return
    }
    setStudyBusy(true)
    setStudyError(null)
    try {
      const patch = await generateLessonStudy(
        course.title, lesson.title, lesson.explanation,
        Object.keys(lesson.glossary || {}), course.goal,
      )
      // Nothing is written on an empty answer. Six empty arrays would look like
      // a lesson that had been filled in and had nothing to add, and would hide
      // the offer to try again.
      if (!patch) {
        setStudyError('The model returned nothing this time. The lesson is unchanged — try again.')
        return
      }
      // Merged, never replaced: the explanation, examples, glossary, quiz and
      // whatever score has been earned are untouched.
      updateLesson(course.id, lesson.id, patch)
    } catch {
      setStudyError('Something went wrong. The lesson is unchanged — try again.')
    } finally {
      setStudyBusy(false)
    }
  }

  // The daemon renders the file; the browser only asks for it and saves it.
  // Failures here are almost always "the daemon is not running", which is worth
  // saying in those words rather than as a status code.
  async function downloadPdf() {
    setPdfBusy(true)
    setPdfError(null)
    try {
      await downloadLessonPdf(course, lesson)
    } catch (err) {
      setPdfError(`Could not build the PDF — ${err?.message ?? err}`)
    } finally {
      setPdfBusy(false)
    }
  }

  function openItem(item) {
    if (item.type === 'video') setOpenVideo(item)
    else setOpenArticle(item)
  }

  // Lazy-generate lesson content the first time the lesson is opened.
  useEffect(() => {
    if (lesson.explanation) return
    if (!OLLAMA_CONFIG.enabled) return

    let cancelled = false

    async function generate() {
      setGenerating(true)
      setGenError(null)
      try {
        const content = await generateLessonContent(
          course.title,
          lesson.title,
          lesson.objectives,
          lesson.order,
          course.lessons.length,
          course.goal,
          course.source,
        )
        if (cancelled) return
        if (!content) {
          setGenError('Could not generate lesson content. Make sure Ollama is running and a model is pulled, then try again.')
          return
        }
        updateLesson(course.id, lesson.id, content)
        if (course.status === 'draft') updateCourse(course.id, { status: 'in_progress' })
      } catch {
        if (!cancelled) setGenError('Something went wrong. Go back and try opening this lesson again.')
      } finally {
        if (!cancelled) setGenerating(false)
      }
    }

    generate()
    return () => { cancelled = true }
  }, [lesson.id])

  function handleRetry() {
    setGenError(null)
    if (!OLLAMA_CONFIG.enabled) return
    setGenerating(true)
    generateLessonContent(
      course.title, lesson.title, lesson.objectives, lesson.order, course.lessons.length, course.goal,
      course.source,
    ).then((content) => {
      if (!content) { setGenError('Still could not generate. Check Ollama is running.'); setGenerating(false); return }
      updateLesson(course.id, lesson.id, content)
      if (course.status === 'draft') updateCourse(course.id, { status: 'in_progress' })
      setGenerating(false)
    }).catch(() => { setGenError('Something went wrong. Try again.'); setGenerating(false) })
  }

  // ── States ────────────────────────────────────────────────────────────────────

  if (!OLLAMA_CONFIG.enabled && !lesson.explanation) {
    return (
      <div className="max-w-2xl py-12 text-center">
        <p className="text-sm text-amber-700 mb-2 font-medium">Ollama is not enabled.</p>
        <p className="text-xs text-slate-500">
          Enable Ollama in Settings and make sure the Docker container is running to generate lesson content.
        </p>
      </div>
    )
  }

  if (generating) {
    return (
      <div className="max-w-2xl flex flex-col items-center justify-center py-24 gap-5">
        <div className="relative flex items-center justify-center w-16 h-16">
          <div
            className="absolute inset-0 rounded-full bg-teal-100 animate-ping"
            style={{ animationDuration: '1.8s' }}
          />
          <div className="absolute inset-0 rounded-full border border-teal-200" />
          <Loader2 size={30} className="animate-spin text-teal-600" />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold text-slate-800">Writing your lesson…</p>
          <p className="text-xs text-slate-500 mt-1">
            Flow AI is crafting a beginner-friendly explanation just for you.
          </p>
        </div>
      </div>
    )
  }

  if (genError) {
    return (
      <div className="max-w-2xl py-12 text-center">
        <p className="text-sm text-amber-700 mb-4">{genError}</p>
        <button
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 transition-colors"
          onClick={handleRetry}
        >
          <RotateCcw size={13} /> Retry
        </button>
      </div>
    )
  }

  if (!lesson.explanation) return null

  // Split explanation on double-newlines; fall back to single newlines if the
  // model only used \n between paragraphs (common with smaller local models).
  const paragraphs = lesson.explanation.includes('\n\n')
    ? lesson.explanation.split('\n\n').filter(Boolean)
    : lesson.explanation.split('\n').filter(Boolean)

  // Glossary lookup + shared set so each term is only highlighted on first use.
  const glossary  = lesson.glossary || {}
  const usedTerms = new Set()

  // Primary language for inline code blocks detected in the explanation text.
  const primaryLanguage = lesson.examples?.find(e => e?.language)?.language || 'python'

  // ── Lesson content ────────────────────────────────────────────────────────────

  return (
    <div className="max-w-2xl">
      {/* Lesson header */}
      <div className="mb-7 flex items-start justify-between gap-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-1.5">
            Lesson {lesson.order + 1} of {course.lessons.length}
          </p>
          <h2 className="text-2xl font-bold text-slate-900">{lesson.title}</h2>
        </div>
        {/* The whole lesson as a file. Rendered by the daemon so it comes out
            the same on every machine, in the design Flow Reports and Venture
            Flow use. */}
        <div className="flex-shrink-0 text-right">
          <button
            onClick={downloadPdf}
            disabled={pdfBusy}
            title="The lesson, its examples, the quiz and the answer key as a PDF"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white/70 text-slate-700 hover:border-teal-300 hover:bg-teal-50/40 transition-all disabled:opacity-50 disabled:cursor-wait"
          >
            {pdfBusy
              ? <><Loader2 size={13} className="animate-spin" /> Building the PDF…</>
              : <><Download size={13} /> Download as PDF</>}
          </button>
          {pdfError && (
            <p className="mt-1.5 text-[11px] text-amber-600 max-w-[46ch]">{pdfError}</p>
          )}
        </div>
      </div>

      {/* What you will learn */}
      {lesson.objectives.length > 0 && (
        <div className="mb-7 p-5 rounded-lg bg-teal-50 border border-teal-100">
          <h3 className="text-xs font-semibold text-teal-700 uppercase tracking-widest mb-3 flex items-center gap-1.5">
            <Target size={11} /> What you will learn
          </h3>
          <ul className="space-y-2">
            {lesson.objectives.map((obj, i) => (
              <li key={i} className="text-sm text-slate-700 flex items-start gap-2.5">
                <span className="text-teal-500 font-bold flex-shrink-0 mt-0.5">·</span> {obj}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="lesson-prose">
        {/* Main explanation — each paragraph is either prose or a code block */}
        <div className="mb-7 space-y-4">
          {paragraphs.flatMap((para, i) => {
            // Run the same heuristic used for legacy example strings so code
            // blocks embedded in explanation text are lifted out and highlighted.
            const segments = parseExampleText(para)
            return segments.map((seg, j) =>
              seg.type === 'code'
                ? <CodeBlock key={`${i}-${j}`} code={seg.content} language={primaryLanguage} />
                : <p key={`${i}-${j}`}>{renderText(seg.content, glossary, usedTerms)}</p>
            )
          })}
        </div>

        {/* Examples — description + optional dark code block */}
        {lesson.examples && lesson.examples.length > 0 && (
          <div className="mb-7">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-1.5" style={{ fontFamily: 'var(--font-sans)' }}>
              <Lightbulb size={11} /> Examples
            </h3>
            <div className="space-y-4">
              {lesson.examples.map((ex, i) => {
                let description, code, language

                if (typeof ex === 'object' && ex !== null) {
                  // New structured format
                  description = String(ex.description || '').replace(/^Example\s+\d+[:.]\s*/i, '').trim()
                  code        = ex.code ? String(ex.code).trim() : null
                  language    = ex.language || null
                } else {
                  // Legacy plain-string format — extract embedded code blocks by heuristic
                  const segments   = parseExampleText(String(ex))
                  const proseParts = segments.filter((s) => s.type === 'prose').map((s) => s.content)
                  const codeParts  = segments.filter((s) => s.type === 'code').map((s) => s.content)
                  description = proseParts.join(' ').trim()
                  code        = codeParts.length ? codeParts.join('\n\n') : null
                  language    = null
                }

                return (
                  <div key={i} className="rounded-lg border border-indigo-100 overflow-hidden">
                    {/* Description strip — regular weight; container already provides separation */}
                    <div className="px-5 py-4 bg-indigo-50">
                      <p className="text-sm leading-relaxed text-slate-700">
                        <span
                          className="font-bold text-indigo-600 mr-2"
                          style={{ fontFamily: 'var(--font-sans)' }}
                        >
                          Example {i + 1}.
                        </span>
                        {renderText(description, glossary, usedTerms)}
                      </p>
                    </div>
                    {/* Dark code block */}
                    {code && (
                      <div className="p-3 border-t border-indigo-100" style={{ background: '#f8f9fc' }}>
                        <CodeBlock code={code} language={language} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}


        {/* ── Each term, beyond its one-line definition ──
            The glossary tooltip gives the pin-down while reading; this is the
            paragraph for somebody who wants to actually understand the term
            rather than get past it. Absent on lessons written before the field
            existed, which is why it is guarded rather than assumed. */}
        {Array.isArray(lesson.termDetails) && lesson.termDetails.length > 0 && (
          <div className="mb-9">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase
              tracking-widest text-slate-400" style={{ fontFamily: 'var(--font-sans)' }}>
              <Lightbulb size={11} /> Each of these, in more detail
            </h3>
            <div className="space-y-3">
              {lesson.termDetails.map((d, i) => (
                <div key={`${d.term}-${i}`} className="border-l-2 border-slate-200 pl-4">
                  <p className="text-sm font-semibold text-slate-800">{d.term}</p>
                  {glossary[String(d.term).toLowerCase()] && (
                    <p className="mt-0.5 text-xs italic text-slate-400">
                      {glossary[String(d.term).toLowerCase()]}
                    </p>
                  )}
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {renderText(d.detail, glossary, usedTerms)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Questions to consider ──
            Not the quiz, which checks recall and has one right option. These
            start with why or what happens if, and they carry their answers —
            a question with no answer, in a lesson nobody can ask, is a dead end
            rather than an exercise. Collapsed so the question can be sat with
            before the answer is read. */}
        {Array.isArray(lesson.questions) && lesson.questions.length > 0 && (
          <div className="mb-9">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase
              tracking-widest text-slate-400" style={{ fontFamily: 'var(--font-sans)' }}>
              <HelpCircle size={11} /> Questions to consider
            </h3>
            <div className="space-y-2">
              {lesson.questions.map((q, i) => (
                <details
                  key={`${i}-${String(q.question).slice(0, 20)}`}
                  className="group rounded-lg border border-slate-200 bg-white/70 p-4"
                >
                  <summary className="flex cursor-pointer list-none items-start gap-3 text-sm
                    font-semibold text-slate-800 marker:hidden">
                    <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center
                      rounded-full border border-teal-300 text-[11px] text-teal-600">
                      {i + 1}
                    </span>
                    <span className="flex-1">{q.question}</span>
                    <ChevronRight
                      size={14}
                      className="mt-0.5 flex-shrink-0 text-slate-300 transition-transform
                        group-open:rotate-90"
                    />
                  </summary>
                  <p className="mt-2.5 pl-8 text-sm leading-relaxed text-slate-600">
                    {renderText(q.answer, glossary, usedTerms)}
                  </p>
                </details>
              ))}
            </div>
          </div>
        )}

        {/* ── Where those sections would be, when the lesson predates them ── */}
        {missingStudy && (
          <div className="mb-9 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-4">
            <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase
              tracking-widest text-slate-400" style={{ fontFamily: 'var(--font-sans)' }}>
              <HelpCircle size={11} /> Questions to consider
            </h3>
            <p className="text-[13px] leading-relaxed text-slate-500">
              This lesson was written before this section existed, so it has none — along with the
              term deep dives and the step-by-step. Filling them in asks the model twice, takes
              about half a minute, and adds to the lesson without touching the explanation, the
              glossary or your quiz score.
            </p>
            {studyError && (
              <p className="mt-2 text-[12.5px] leading-relaxed text-rose-600" role="alert">
                {studyError}
              </p>
            )}
            <button aria-label="Fill in these sections"
              type="button"
              onClick={fillInStudy}
              disabled={studyBusy}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-300
                bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-700 transition-colors
                hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
            >
              {studyBusy
                ? <><Loader2 size={13} className="animate-spin" /> Writing them…</>
                : <><Lightbulb size={13} /> Fill in these sections</>}
            </button>
          </div>
        )}

        {/* Quick recap */}
        {lesson.recap && (
          <div className="mb-9 p-5 rounded-lg border border-slate-200 bg-slate-50">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-2.5 flex items-center gap-1.5" style={{ fontFamily: 'var(--font-sans)' }}>
              <BookOpen size={11} /> Quick recap
            </h3>
            <p>{renderText(lesson.recap, glossary, usedTerms)}</p>
          </div>
        )}
      </div>

      {/* Related from your FlowAgent — only shown when there are strong matches */}
      {relatedItems.length > 0 && (
        <div className="mb-8">
          <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-3">
            Related from your FlowAgent
          </h3>
          <div className="space-y-2">
            {relatedItems.map((item) => (
              <button
                key={item.id}
                onClick={() => openItem(item)}
                className="w-full text-left flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white transition-all group"
              >
                <div className={`mt-0.5 flex-shrink-0 p-1.5 rounded-lg ${
                  item.type === 'video' ? 'bg-pink-50 text-pink-500' : 'bg-indigo-50 text-indigo-500'
                }`}>
                  {item.type === 'video'
                    ? <Play size={12} className="fill-current" />
                    : <FileText size={12} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-800 truncate leading-snug">{item.title}</p>
                  {(item.summary || item.excerpt) && (
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{item.summary || item.excerpt}</p>
                  )}
                </div>
                <span className="text-[10px] font-medium text-slate-400 group-hover:text-slate-600 flex-shrink-0 mt-0.5 uppercase tracking-wide transition-colors">
                  {item.type === 'video' ? 'Watch' : 'Read'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search YouTube for topic videos */}
      <div className="mb-8">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-widest mb-3">
          Find videos on this topic
        </h3>
        <a
          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(lessonSearchQuery(lesson, course))}`}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full text-left flex items-center gap-3 p-3.5 rounded-lg border border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white transition-all group"
        >
          <div className="flex-shrink-0 p-1.5 rounded-lg bg-red-50 text-red-500">
            <Play size={12} className="fill-current" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-800 leading-snug">Search YouTube: "{lesson.title}"</p>
            <p className="text-xs text-slate-500 mt-0.5">Opens YouTube search for this lesson topic</p>
          </div>
          <span className="text-[10px] font-medium text-slate-400 group-hover:text-slate-600 flex-shrink-0 mt-0.5 uppercase tracking-wide transition-colors">
            Open ↗
          </span>
        </a>
      </div>

      <FurtherReading lesson={lesson} course={course} />

      {/* Take quiz CTA */}
      {lesson.quiz && (
        <button
          onClick={onTakeQuiz}
          className="w-full py-3.5 rounded-lg text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 flex items-center justify-center gap-2"
          style={{ background: 'linear-gradient(135deg, #0d9488 0%, #6366f1 100%)' }}
        >
          Take the lesson quiz — {lesson.quiz.questions.length} questions
        </button>
      )}

      {/* Move between lessons without going back to the syllabus first. The
          quiz is beside these, not in front of them — reading on is a decision
          the reader makes, not something the quiz grants. */}
      {onOpenLesson && <LessonNav course={course} lesson={lesson} onOpenLesson={onOpenLesson} />}

      {/* Content modals — rendered via portal at document.body */}
      {openVideo   && <VideoPlayerModal item={openVideo}   onClose={() => setOpenVideo(null)} />}
      {openArticle && <ArticleReader    item={openArticle} onClose={() => setOpenArticle(null)} />}
    </div>
  )
}
