// src/pointzero/ui/DictateButton.jsx — speak instead of typing (user,
// 2026-12-02). Select the microphone, speak, select Stop: the words are added
// to the field. Speech is turned into text on this computer by a local
// whisper-base model (lib/speech); the first use downloads the model once.

import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { SPEECH_MODEL_MB } from '../lib/speech/model.js'

const MAX_MS = 5 * 60 * 1000   // a clip stops itself after five minutes
const speech = () => import('../lib/speech/dictation.js')

/** `name` (optional) is the accessible name when there are several on a page, e.g. "Dictate the answer to question 2". */
export default function DictateButton({ pzId, entityId, name, onText, disabled }) {
  const [state, setState] = useState('idle')   // idle → starting → recording → working → idle
  const [note, setNote] = useState('')
  const rec = useRef(null)
  const timer = useRef(null)
  const [supported, setSupported] = useState(true)

  useEffect(() => { speech().then((m) => setSupported(m.canDictate())).catch(() => setSupported(false)) }, [])
  useEffect(() => () => { clearTimeout(timer.current); rec.current?.cancel() }, [])

  async function start() {
    setState('starting'); setNote('')
    try {
      const m = await speech()
      rec.current = await m.startRecording()
      m.warmUp().catch(() => {})
      setState('recording')
      setNote('Listening. Select Stop when you are done.')
      timer.current = setTimeout(() => { stop() }, MAX_MS)
    } catch (e) {
      setState('idle')
      setNote(e?.name === 'NotAllowedError'
        ? 'PointZero cannot use the microphone. Allow it for this page in the browser\'s site settings, then try again.'
        : e?.name === 'NotFoundError' ? 'No microphone was found. Connect one, then try again.'
          : `The microphone did not start: ${e?.message ?? e}`)
    }
  }

  async function stop() {
    clearTimeout(timer.current)
    const r = rec.current
    rec.current = null
    if (!r) return
    setState('working')
    try {
      const m = await speech()
      setNote(m.isModelReady() ? 'Turning speech into text on this computer…' : `Getting the speech model (about ${SPEECH_MODEL_MB} MB, once)…`)
      const audio = await r.stop()
      const text = await m.transcribe(audio, {
        onProgress: ({ loaded, total }) => {
          if (!total) return
          const pct = Math.min(100, Math.round((loaded / total) * 100))
          setNote(pct >= 100 ? 'Turning speech into text on this computer…' : `Getting the speech model (about ${SPEECH_MODEL_MB} MB, once): ${pct}%`)
        },
      })
      if (text) { onText(text); setNote('') } else setNote('No speech was heard. Try again, a little closer to the microphone.')
    } catch (e) {
      setNote(`Could not turn the speech into text: ${e?.message ?? e}. Check that the PointZero server is running and can reach huggingface.co the first time.`)
    } finally {
      setState('idle')
    }
  }

  if (!supported) return null
  const recording = state === 'recording'
  return (
    <span className="flex min-w-0 items-center gap-2">
      {note && <span className="min-w-0 text-right text-caption font-normal text-ink-soft" role="status" aria-live="polite">{note}</span>}
      <Button
        pzId={pzId}
        data-pz-entity-id={entityId}
        aria-label={name ? (recording ? `Stop: ${name}` : name) : undefined}
        variant="tertiary"
        size="sm"
        icon={recording ? Square : Mic}
        loading={state === 'starting' || state === 'working'}
        aria-pressed={recording}
        onClick={recording ? stop : start}
        disabled={disabled || state === 'starting' || state === 'working'}
      >
        {recording ? 'Stop' : 'Dictate'}
      </Button>
    </span>
  )
}
