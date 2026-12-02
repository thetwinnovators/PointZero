// Dictation (user, 2026-12-02): Dictate starts the microphone, Stop turns the
// clip into text locally and hands it to the field; a refused microphone says
// how to allow it.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const speech = vi.hoisted(() => ({
  startRecording: vi.fn(),
  transcribe: vi.fn(),
  warmUp: vi.fn(async () => {}),
  isModelReady: vi.fn(() => false),
  canDictate: vi.fn(() => true),
}))
vi.mock('../../lib/speech/dictation.js', () => speech)

import DictateButton from '../DictateButton.jsx'

beforeEach(() => { vi.clearAllMocks(); speech.canDictate.mockReturnValue(true) })

describe('DictateButton', () => {
  it('records, then adds the words it heard', async () => {
    const stop = vi.fn(async () => new Float32Array(16000))
    speech.startRecording.mockResolvedValue({ stop, cancel: vi.fn() })
    speech.transcribe.mockImplementation(async (_a, { onProgress }) => { onProgress({ loaded: 40, total: 80 }); return 'Patients ring the pharmacy.' })
    const onText = vi.fn()
    render(<DictateButton pzId="test.dictate" onText={onText} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }))
    const stopBtn = await screen.findByRole('button', { name: 'Stop' })
    expect(stopBtn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/Listening/)).toBeTruthy()
    expect(speech.warmUp).toHaveBeenCalled()

    fireEvent.click(stopBtn)
    await waitFor(() => expect(onText).toHaveBeenCalledWith('Patients ring the pharmacy.'))
    expect(stop).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Dictate' })).toBeTruthy()
  })

  it('takes its own name when there are several, e.g. one per interview answer', async () => {
    speech.startRecording.mockResolvedValue({ stop: vi.fn(), cancel: vi.fn() })
    render(<DictateButton pzId="test.dictate" entityId="2" name="Dictate the answer to question 2" onText={vi.fn()} />)
    const btn = await screen.findByRole('button', { name: 'Dictate the answer to question 2' })
    expect(btn.getAttribute('data-pz-entity-id')).toBe('2')
    fireEvent.click(btn)
    expect(await screen.findByRole('button', { name: 'Stop: Dictate the answer to question 2' })).toBeTruthy()
  })

  it('says how to allow the microphone when it is refused', async () => {
    speech.startRecording.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    render(<DictateButton pzId="test.dictate" onText={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }))
    expect(await screen.findByText(/Allow it for this page/)).toBeTruthy()
  })

  it('is not shown where the browser cannot record', async () => {
    speech.canDictate.mockReturnValue(false)
    render(<DictateButton pzId="test.dictate" onText={vi.fn()} />)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull())
  })
})
