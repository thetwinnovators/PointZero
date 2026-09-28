// The whole course as a lesson plan, without the quizzes.
//
// ── Why this is more than a button ───────────────────────────────────────────
//
// Lesson bodies are written the first time a lesson is opened, so a course you
// have only skimmed is four titles and nothing under them. A plain download on
// that course hands back a document of empty sections that looks like a
// failure, and the reader has no way to tell whether the export broke or the
// course was never written.
//
// So it says which, before spending anything: how many lessons exist, how many
// have been written, and the choice between writing the rest first — about a
// minute each on a local model — or taking what is there. Either way the PDF is
// honest about the gap; this is about not surprising anyone with it.

import { useState } from 'react'
import { Download, Loader2, FileText } from 'lucide-react'
import { useStoreActions } from '../../store/useStore.js'
import { OLLAMA_CONFIG } from '../../lib/llm/ollamaConfig.js'
import { generateLessonContent } from '../courseGenerator.js'
import { downloadCoursePdf } from '../lessonPdfApi.js'

const isWritten = (l) => typeof l?.explanation === 'string' && l.explanation.trim().length > 0

export default function CourseDownload({ course }) {
  const { updateLesson, updateCourse } = useStoreActions()
  const [phase, setPhase] = useState('idle')   // idle | choosing | writing | building
  const [progress, setProgress] = useState(null) // { at, of, title }
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)

  const lessons = [...(course.lessons ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const missing = lessons.filter((l) => !isWritten(l))
  const busy = phase === 'writing' || phase === 'building'

  /**
   * Build from what we were handed, not from a later render.
   *
   * Generation writes to the store, and the parent re-renders with the new
   * lessons — but this function is already running with the `course` it closed
   * over. Merging the patches here is what stops a course being exported with
   * the bodies it had a minute ago.
   */
  async function build(patches) {
    setPhase('building')
    const merged = patches
      ? { ...course, lessons: lessons.map((l) => (patches[l.id] ? { ...l, ...patches[l.id] } : l)) }
      : { ...course, lessons }
    await downloadCoursePdf(merged)
  }

  async function downloadWhatExists() {
    setError(null)
    try { await build(null) } catch (err) {
      setError(`Could not build the PDF — ${err?.message ?? err}`)
    } finally { setPhase('idle') }
  }

  async function writeThenDownload() {
    setError(null)
    setNote(null)
    setPhase('writing')
    const patches = {}
    const failed = []

    for (let i = 0; i < missing.length; i++) {
      const lesson = missing[i]
      setProgress({ at: i + 1, of: missing.length, title: lesson.title })
      try {
        const content = await generateLessonContent(
          course.title, lesson.title, lesson.objectives,
          lesson.order, lessons.length, course.goal, course.source,
        )
        if (content) {
          patches[lesson.id] = content
          updateLesson(course.id, lesson.id, content)
        } else {
          failed.push(lesson.title)
        }
      } catch {
        failed.push(lesson.title)
      }
    }

    if (course.status === 'draft' && Object.keys(patches).length > 0) {
      updateCourse(course.id, { status: 'in_progress' })
    }
    // Said plainly rather than swallowed: the PDF will show those lessons as
    // empty, and the reader deserves to know why before they open it.
    if (failed.length) {
      setNote(`${failed.length} lesson${failed.length === 1 ? '' : 's'} could not be written — `
        + `${failed.join(', ')}. ${failed.length === 1 ? 'It appears' : 'They appear'} in the PDF `
        + 'as empty. Check Ollama is running, then try again.')
    }

    setProgress(null)
    try { await build(patches) } catch (err) {
      setError(`Could not build the PDF — ${err?.message ?? err}`)
    } finally { setPhase('idle') }
  }

  function start() {
    setError(null)
    setNote(null)
    if (missing.length === 0) { downloadWhatExists(); return }
    setPhase('choosing')
  }

  if (lessons.length === 0) return null

  return (
    <div className="mb-8">
      <button
        onClick={phase === 'choosing' ? () => setPhase('idle') : start}
        disabled={busy}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold border border-slate-200 bg-white/70 text-slate-700 hover:border-teal-300 hover:bg-teal-50/40 transition-all disabled:opacity-60 disabled:cursor-wait"
      >
        {busy
          ? <><Loader2 size={14} className="animate-spin" />
            {phase === 'writing' && progress
              ? `Writing lesson ${progress.at} of ${progress.of}…`
              : 'Building the PDF…'}</>
          : <><Download size={14} /> Download the lesson plan</>}
      </button>
      {!busy && phase !== 'choosing' && (
        <p className="mt-1.5 text-xs text-slate-500">
          All {lessons.length} lessons as one PDF. No quizzes — those stay in the app.
        </p>
      )}

      {phase === 'writing' && progress && (
        <p className="mt-2 text-xs text-slate-500 max-w-md">
          {progress.title} — Flow AI writes each lesson once, and it is kept. About a minute each.
        </p>
      )}

      {phase === 'choosing' && (
        <div className="mt-3 p-4 rounded-lg border border-amber-200 bg-amber-50/60 max-w-xl">
          <p className="text-sm text-slate-800 flex items-start gap-2">
            <FileText size={14} className="mt-0.5 flex-shrink-0 text-amber-600" />
            <span>
              <strong>{missing.length} of {lessons.length} lessons have not been written yet.</strong>{' '}
              Flow AI writes a lesson the first time it is opened — about a minute each on your
              own machine. Unwritten lessons print as empty.
            </span>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {OLLAMA_CONFIG.enabled && (
              <button
                onClick={writeThenDownload}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white shadow-sm hover:opacity-90 transition-opacity"
                style={{ background: 'linear-gradient(135deg, #0d9488 0%, #6366f1 100%)' }}
              >
                Write the {missing.length} missing, then download
              </button>
            )}
            <button
              onClick={downloadWhatExists}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-700 hover:border-slate-400 transition-all"
            >
              Download the {lessons.length - missing.length} already written
            </button>
          </div>
        </div>
      )}

      {note  && <p className="mt-2 text-xs text-amber-700 max-w-xl">{note}</p>}
      {error && <p className="mt-2 text-xs text-amber-700 max-w-xl">{error}</p>}
    </div>
  )
}
