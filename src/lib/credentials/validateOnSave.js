// src/lib/credentials/validateOnSave.js
// Generic key-validation registry for API connections.
// Each validator returns { valid: boolean, reason?: string, detail?: string }
// Call validateAndSave(provider, creds) in any Card's save handler.

async function validateElevenKey(creds) {
  const key = creds.key?.trim()
  if (!key) return { valid: false, reason: 'API key is required' }
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/user', {
      headers: { 'xi-api-key': key },
    })
    if (r.status === 401) return { valid: false, reason: 'Invalid API key — check it on elevenlabs.io' }
    if (!r.ok) return { valid: false, reason: `Validation failed (HTTP ${r.status})` }
    const data = await r.json()
    return { valid: true, detail: `${data.subscription?.tier ?? 'free'} plan` }
  } catch {
    return { valid: false, reason: 'Could not reach ElevenLabs — check your network connection' }
  }
}

async function validateHiggsfieldKey(creds) {
  const keyId  = creds.keyId?.trim()
  const secret = creds.keySecret?.trim()
  if (!keyId || !secret) return { valid: false, reason: 'Both Key ID and Key Secret are required' }
  // Higgsfield doesn't publish a free auth-check endpoint; validate format only.
  // A key ID looks like a UUID or short alphanumeric; secrets are long.
  if (keyId.length < 4 || secret.length < 8) {
    return { valid: false, reason: 'Key ID or Secret appears too short — double-check the values' }
  }
  // Attempt a lightweight check against their auth endpoint.
  try {
    const r = await fetch('https://api.higgsfield.ai/v1/auth/check', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${keyId}:${secret}`,
        'Content-Type': 'application/json',
      },
    })
    // If endpoint doesn't exist (404/405) we fall through to format-valid
    if (r.status === 401 || r.status === 403) {
      return { valid: false, reason: 'Higgsfield rejected the credentials — verify your Key ID and Secret' }
    }
  } catch {
    // Network error — can't reach Higgsfield; accept the key (user may be offline)
    return { valid: true, detail: 'Saved (could not reach Higgsfield to verify)' }
  }
  return { valid: true }
}

async function validateFalKey(creds) {
  const key = creds.key?.trim()
  if (!key) return { valid: false, reason: 'API key is required' }
  // fal.ai keys start with "fal_" in newer accounts, but older keys may differ.
  // Attempt a lightweight auth check.
  try {
    const r = await fetch('https://fal.run/fal-ai/fast-sdxl', {
      method: 'HEAD',
      headers: { 'Authorization': `Key ${key}` },
    })
    if (r.status === 401 || r.status === 403) {
      return { valid: false, reason: 'Fal.ai rejected the key — verify it at fal.ai/dashboard/keys' }
    }
    // 404/405/other = endpoint exists but key format accepted
  } catch {
    return { valid: true, detail: 'Saved (could not reach Fal.ai to verify)' }
  }
  return { valid: true }
}

const VALIDATORS = {
  elevenlabs:  validateElevenKey,
  higgsfield:  validateHiggsfieldKey,
  falai:       validateFalKey,
}

/**
 * Validate credentials and call the provided save function if valid.
 * Returns { valid, detail?, reason? }
 */
export async function validateBeforeSave(provider, creds) {
  const validator = VALIDATORS[provider]
  if (!validator) return { valid: true }  // unknown provider — skip validation
  return validator(creds)
}
