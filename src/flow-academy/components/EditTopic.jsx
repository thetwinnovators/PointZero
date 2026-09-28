import { useState } from 'react'
import { AlertTriangle, Check, Loader2, RefreshCw, X } from 'lucide-react'
import { useStoreActions } from '../../store/useStore.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { generateCourseSyllabus } from '../courseGenerator.js'
import { computePercentComplete } from '../quizEngine.js'

// Changing the topic of a course that already exists.
//
// ── Two different things wear the same word ──────────────────────────────────
//
// "Update the topic" can mean "I typed it wrong, fix the words" or "I asked for
// the wrong thing, give me the right course". Those have opposite consequences:
// one keeps every lesson and every quiz you passed, the other throws them away
// and spends a minute rebuilding. Guessing between them is how somebody loses an
// afternoon of progress to a typo fix.
//
// So both are offered by name, with what each costs written next to it, and the
// destructive one is never the default.
//
// ── A renamed course still teaches the old topic ─────────────────────────────
//
// The lessons were written from the topic as it was. Renaming does not rewrite
// them, and pretending otherwise would leave a course called one thing and
// teaching another. The rename path says so before it happens.

export default function EditTopic({ course, open, onClose, onRebuilt }) {
  const { updateCourse } = useStoreActions()
  const [draft, setDraft] = useState(course.topic || course.title || '')
  const [goal, setGoal] = useState(course.goal || '')
  const [busy, setBusy] = useState(null)      // 'rename' | 'rebuild' | null
  const [error, setError] = useState(null)

  if (!open) return null

  const original = (course.topic || course.title || '').trim()
  const next = draft.trim()
  const changed = next !== original || (goal || '').trim() !== (course.goal || '').trim()
  const pct = computePercentComplete(course)
  const passed = course.lessons.filter((l) => l.status === 'passed').length

  async function rename() {
    if (!next) return
    setBusy('rename')
    setError(null)
    try {
      updateCourse(course.id, {
        // The title changes; `topic` does not.
        //
        // They are different facts. `topic` is what was asked for — the thing
        // the lessons were generated from, sometimes a thousand words of pasted
        // plan — and `title` is what the course is called. Writing the new short
        // name into both was overwriting the record of the request with a label
        // for it, so a course renamed once could no longer say what it had been
        // built to answer. Only a rebuild changes the topic, because only then
        // is it genuinely a new ask.
        title: next,
        goal: goal.trim(),
        // The lessons below were written before this rename, so the heading and
        // the contents can now disagree. Recorded so the page can say so.
        renamedAt: new Date().toISOString(),
        generatedFromTopic: course.generatedFromTopic || original,
      })
      onClose()
    } catch (e) {
      setError(e.message || 'The course could not be renamed.')
    } finally {
      setBusy(null)
    }
  }

  async function rebuild() {
    if (!next) return
    if (!OLLAMA_CONFIG.enabled) {
      setError('Ollama is not enabled. Turn it on in Settings and make sure the Docker container '
        + 'is running — rebuilding a course needs the model.')
      return
    }
    setBusy('rebuild')
    setError(null)
    try {
      // The attached document survives a rebuild: changing the topic is not a
      // reason to stop teaching from the file the course was made from.
      const data = await generateCourseSyllabus(next, goal.trim(), course.source)
      if (!data) {
        setError('Could not generate a course from that topic. The old course has not been '
          + 'changed — make sure Ollama is running and a model is pulled, then try again.')
        return
      }
      // Replaced only once the new syllabus is in hand. A failed rebuild must
      // leave the course somebody already has exactly as it was.
      updateCourse(course.id, {
        topic: next,
        title: String(data.title || next),
        goal: goal.trim(),
        summary: String(data.summary || ''),
        estimatedDurationMinutes: Number(data.estimatedDurationMinutes) || 45,
        objectives: Array.isArray(data.objectives) ? data.objectives : [],
        keyVocabulary: Array.isArray(data.keyVocabulary) ? data.keyVocabulary : [],
        lessons: Array.isArray(data.lessons) ? data.lessons : [],
        status: 'in_progress',
        completedAt: null,
        renamedAt: null,
        generatedFromTopic: null,
        rebuiltAt: new Date().toISOString(),
      })
      onRebuilt?.()
      onClose()
    } catch {
      setError('Something went wrong rebuilding the course. The old one has not been changed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55
        px-4 py-10"
      role="dialog"
      aria-modal="true"
      aria-labelledby="academy-edit-topic-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="academy-edit-topic-title" className="text-[15px] font-bold text-slate-900">
              Change what this course is about
            </h2>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-slate-500">
              Below is what you typed on the Flow Academy page — the request this course was
              built from. Currently called “{course.title}”.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busy)}
            aria-label="Cancel"
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100
              hover:text-slate-900 disabled:opacity-40"
          >
            <X size={15} />
          </button>
        </div>

        <label htmlFor="academy-topic" className="mb-1 block text-[11px] font-semibold uppercase
          tracking-widest text-slate-500">
          Topic
        </label>
        <textarea
          id="academy-topic"
          autoFocus
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={Boolean(busy)}
          className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-[13.5px]
            text-slate-900 focus:border-teal-400 focus:outline-none disabled:opacity-60"
        />

        <label htmlFor="academy-goal" className="mb-1 mt-3 block text-[11px] font-semibold
          uppercase tracking-widest text-slate-500">
          Your goal <span className="font-normal normal-case tracking-normal">(optional)</span>
        </label>
        <input
          id="academy-goal"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          disabled={Boolean(busy)}
          placeholder="What you want to be able to do afterwards"
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] text-slate-900
            placeholder:text-slate-400 focus:border-teal-400 focus:outline-none disabled:opacity-60"
        />

        {error && (
          <p
            className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[12.5px]
              leading-relaxed text-rose-700"
            role="alert"
          >
            <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />
            <span>{error}</span>
          </p>
        )}

        {/* ── The two things "update the topic" can mean ── */}
        <div className="mt-5 space-y-2">
          <button
            type="button"
            onClick={rename}
            disabled={!next || !changed || Boolean(busy)}
            className="flex w-full items-start gap-3 rounded-lg border border-slate-200 p-3
              text-left transition-colors hover:border-slate-300 hover:bg-slate-50
              disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <span className="mt-0.5 flex-shrink-0 text-slate-400">
              {busy === 'rename' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-slate-900">
                Rename the course to this
              </span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-slate-500">
                Changes only what it is called. All {course.lessons.length} lessons, your progress,
                and the original request above stay exactly as they are — so the course still
                teaches what it taught before.
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={rebuild}
            disabled={!next || Boolean(busy)}
            className="flex w-full items-start gap-3 rounded-lg border border-teal-200 bg-teal-50/50
              p-3 text-left transition-colors hover:border-teal-300 hover:bg-teal-50
              disabled:opacity-40"
          >
            <span className="mt-0.5 flex-shrink-0 text-teal-600">
              {busy === 'rebuild'
                ? <Loader2 size={15} className="animate-spin" />
                : <RefreshCw size={15} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-slate-900">
                {busy === 'rebuild' ? 'Rebuilding the course…' : 'Ask for this instead, and rebuild'}
              </span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-slate-500">
                Treats the text above as a new request and writes a fresh syllabus from it.
                {passed > 0
                  ? ` This replaces all ${course.lessons.length} lessons, including the `
                    + `${passed} ${passed === 1 ? 'quiz' : 'quizzes'} you have passed — ${pct}% `
                    + 'progress will be lost.'
                  : ' This replaces the current lessons.'}
                {' '}The old course stays exactly as it is if anything goes wrong.
              </span>
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
