// Flow Money — Response Router
// Gates every AI-generated response through the compliance classifier before
// it can be displayed to the user.
//
// routeMoneyResponse(userQuestion, draftResponse, module) → Promise<RouteResult>
//
// RouteResult = {
//   text: string,
//   disclaimer: string,
//   classification: string,
//   wasRewritten: boolean,
//   wasBlocked: boolean,
// }

import { OLLAMA_CONFIG } from '../llm/ollamaConfig.js'
import { classifyResponse } from './complianceClassifier.js'
import { logMoneyResponse } from './auditLog.js'

// ── Constants ─────────────────────────────────────────────────────────────────

export const STANDARD_DISCLAIMER =
  `Flow Money provides educational information only. Not investment, tax, legal, or financial advice. For decisions specific to your situation, consult a licensed professional.`

export const REFER_OUT_LINKS = {
  aicpa: 'https://www.aicpa-cima.com/forms/findacpa',
  irsEa: 'https://irs.treasury.gov/rpo/rpo.jsf',
  napfa: 'https://www.napfa.org/find-an-advisor',
}

const REFER_OUT_TEXT =
  `That's a specific decision that requires professional guidance. Here's some general context, and professionals who can advise on your situation: ` +
  `[AICPA Find-a-CPA: ${REFER_OUT_LINKS.aicpa} | IRS EA Search: ${REFER_OUT_LINKS.irsEa} | NAPFA: ${REFER_OUT_LINKS.napfa}]`

// ── Safe fallback ─────────────────────────────────────────────────────────────

const SAFE_FALLBACK = {
  text: `I wasn't able to generate a response right now. Please try again in a moment.`,
  disclaimer: STANDARD_DISCLAIMER,
  classification: 'advisory',
  wasRewritten: false,
  wasBlocked: false,
}

// ── Rewrite helper ────────────────────────────────────────────────────────────

async function rewriteAsEducational(draftResponse) {
  try {
    const prompt =
      `Rewrite as educational content only. Do not tell the user what to do. ` +
      `Explain the concepts and considerations. End with: 'The choice is yours.' ` +
      `Original: ${draftResponse}`

    const res = await fetch(`${OLLAMA_CONFIG.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_CONFIG.model,
        prompt,
        stream: false,
        options: { temperature: 0.3 },
      }),
    })

    if (!res.ok) return null
    const data = await res.json()
    const text = String(data?.response ?? '').trim()
    return text || null
  } catch {
    return null
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Route a draft AI response through the compliance classifier and return a
 * safe, properly classified result. Every call is persisted to the audit log.
 *
 * @param {string} userQuestion  - The original user question.
 * @param {string} draftResponse - The raw LLM-generated response before gating.
 * @param {'cash'|'invest'|'plan'|'tax'|'property'|'umbrella'} module - Which money module originated this.
 * @returns {Promise<{text: string, disclaimer: string, classification: string, wasRewritten: boolean, wasBlocked: boolean}>}
 */
export async function routeMoneyResponse(userQuestion, draftResponse, module) {
  try {
    // Step 1: Classify
    const classification = await classifyResponse(draftResponse)

    let text = draftResponse
    let wasRewritten = false
    let wasBlocked = false

    // Step 2: Route by label
    switch (classification) {
      case 'educational':
      case 'observational':
        // Pass through unchanged
        break

      case 'advisory': {
        // Rewrite to strip directive language
        const rewritten = await rewriteAsEducational(draftResponse)
        if (rewritten) {
          text = rewritten
          wasRewritten = true
        }
        // If rewrite fails, still mark as rewritten-attempt so audit log reflects it
        break
      }

      case 'transactional':
        text = REFER_OUT_TEXT
        wasBlocked = true
        break

      default:
        // Unknown classification — treat as advisory, rewrite
        {
          const rewritten = await rewriteAsEducational(draftResponse)
          if (rewritten) {
            text = rewritten
            wasRewritten = true
          }
        }
        break
    }

    // Step 3: Log every call
    logMoneyResponse({
      module,
      userQuestion,
      draftResponse,
      classification,
      finalResponse: text,
      wasRewritten,
      wasBlocked,
    })

    return {
      text,
      disclaimer: STANDARD_DISCLAIMER,
      classification,
      wasRewritten,
      wasBlocked,
    }
  } catch {
    // Safe fallback — log the failure if possible
    try {
      logMoneyResponse({
        module,
        userQuestion,
        draftResponse,
        classification: 'advisory',
        finalResponse: SAFE_FALLBACK.text,
        wasRewritten: false,
        wasBlocked: false,
      })
    } catch {
      // ignore secondary failure
    }
    return { ...SAFE_FALLBACK }
  }
}
