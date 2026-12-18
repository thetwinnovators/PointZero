// prototype/pointzero/dictation.js — dictation is not in the prototype.
// The real one downloads a speech model to this computer the first time; a
// single file cannot carry it, so the Dictate button reports it unavailable.

export const isModelReady = () => false
export async function warmUp() {}
export async function transcribe() { throw new Error('Dictation is not in this prototype. It works in the full app.') }
export async function startRecording() { throw Object.assign(new Error('Dictation is not in this prototype. It works in the full app.'), { name: 'NotSupportedError' }) }
export const canDictate = () => false
