// src/venture-flow/ventureFlowRunner.js
import { streamChat } from '../lib/llm/ollama.js'
import { saveItem }   from './ventureFlowStorage.js'
import { buildVentureFlowSystemPrompt } from './ventureFlowPrompt.js'
import { captureError } from '../diagnostics/errorStore.js'

// Parse the Assumptions block — handles ## or ### heading, optional bold, optional "Block" suffix.
function extractAssumptions(markdown) {
  const block = markdown.match(/#{1,4}\s*\*{0,2}Assumptions(?:\s*Block)?\*{0,2}\s*\n([\s\S]*?)(?=\n#{1,4}\s|$)/i)
  if (!block) return []
  return block[1]
    .split('\n')
    .map((l) => l.replace(/^[-*•>]\s*/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l && !l.startsWith('#') && l.length > 5)
    .slice(0, 10)
}

// Extract first 200 chars from the "1. Venture Concept Overview" section.
// Handles 1–4 hash heading levels. Skips blockquote lines (>) so assumptions
// text is never returned as the summary.
function extractShortSummary(markdown) {
  const section = markdown.match(/#{1,4}\s*1[\.\)]\s*Venture Concept Overview[\s\S]*?\n+([\s\S]*?)(?=\n#{1,4}\s|$)/i)
  if (section) {
    const text = section[1]
      .replace(/^#+.*$/gm, '')   // strip sub-headings
      .replace(/^>.*$/gm, '')    // strip blockquote lines
      .replace(/[*_`]/g, '')     // strip markdown formatting
      .trim()
    if (text.length > 10) return text.slice(0, 200) + (text.length > 200 ? '…' : '')
  }
  // Fallback: first non-empty, non-heading, non-blockquote, non-control line
  const fallback = markdown.split('\n').find(
    (l) => l.trim() && !l.startsWith('#') && !l.startsWith('>') && !l.match(/^V1_WEDGE:/i)
  )
  return fallback ? fallback.trim().replace(/[*_`]/g, '').slice(0, 200) : ''
}

// Extract the concept/product name from section 1, first bold phrase.
function extractConceptTitle(markdown) {
  const section = markdown.match(/#{1,4}\s*1[\.\)]\s*Venture Concept Overview[\s\S]*?\n+\*\*([^*\n]+)\*\*/)
  return section ? section[1].trim() : null
}

// Extract the Idea Score (0–100) from section 25. Handles:
//   **Score: NN/100**          — primary format (bold, integer)
//   Score: NN/100              — no bold
//   **Score: NN.N/100**        — decimal → rounded
//   matrix total **X.XX / 10** — multiply by 10
function extractIdeaScore(markdown) {
  // Bold integer  **Score: NN/100**
  let m = markdown.match(/\*\*Score:\s*(\d{1,3})\s*\/\s*100\*\*/i)
  if (m) { const n = parseInt(m[1], 10);   if (!isNaN(n) && n >= 0 && n <= 100) return n }

  // Plain         Score: NN/100
  m = markdown.match(/^Score:\s*(\d{1,3})\s*\/\s*100\s*$/im)
  if (m) { const n = parseInt(m[1], 10);   if (!isNaN(n) && n >= 0 && n <= 100) return n }

  // Decimal       **Score: NN.N/100**
  m = markdown.match(/\*\*Score:\s*(\d+\.\d+)\s*\/\s*100\*\*/i)
  if (m) { const n = Math.round(parseFloat(m[1])); if (!isNaN(n) && n >= 0 && n <= 100) return n }

  // Matrix total row  | **Total** | ... | **X.XX / 10** |
  m = markdown.match(/\|\s*\*{0,2}Total\*{0,2}\s*\|[\s\S]*?\|\s*\**(\d+\.?\d*)\s*\/\s*10\**\s*\|/i)
  if (m) { const n = Math.round(parseFloat(m[1]) * 10); if (!isNaN(n) && n >= 0 && n <= 100) return n }

  // None of the known formats matched — log the tail so the dev can add a new pattern.
  console.debug('[VentureFlow] extractIdeaScore: no format matched. Last 500 chars of markdown:', markdown.slice(-500))
  // When output mentions "score" but we can't parse it, capture for diagnostics.
  if (/score/i.test(markdown)) {
    captureError({
      type:    'venture-flow.score-extract',
      message: 'extractIdeaScore: unrecognised score format. Last 300 chars: ' + markdown.slice(-300),
      source:  'ventureFlowRunner.js',
    })
  }
  return null
}

/**
 * Run a Venture Flow analysis for `item`.
 *
 * @param {object}   item        VentureFlowItem from ventureFlowStorage.createItem()
 * @param {Function} onProgress  Called with a status string as analysis progresses
 * @param {AbortSignal} signal   Optional AbortSignal to cancel mid-stream
 */
export async function runVentureFlow(item, onProgress, signal) {
  if (!item?.title || !item?.problemStatement) {
    throw new Error('VentureFlowItem is missing required fields: title and problemStatement must be set.')
  }

  const systemPrompt = buildVentureFlowSystemPrompt()
  const userMessage  =
    `## Problem Title\n${item.title}\n\n## Problem Statement\n${item.problemStatement}`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user',   content: userMessage  },
  ]

  let markdown = ''
  // Real progress: detect section headings (## N. Title) as they stream.
  // We keep a rolling tail buffer so headings split across chunk boundaries
  // are still detected without re-scanning the full accumulated markdown.
  let lastSectionSeen = 0
  let tailBuf = ''

  try {
    onProgress?.('Starting analysis…')
    await saveItem({
      ...item,
      status:    'running',
      updatedAt: new Date().toISOString(),
      runLogs:   ['Starting analysis…'],
    })

    for await (const chunk of streamChat(messages, { signal, temperature: 0.4 })) {
      markdown += chunk
      // Keep last 200 chars to catch headings that span chunk boundaries.
      tailBuf = (tailBuf + chunk).slice(-200)
      const m = tailBuf.match(/##\s+(\d+)\.\s+(.+?)(?:\n|$)/)
      if (m) {
        const sectionNum = parseInt(m[1], 10)
        if (!isNaN(sectionNum) && sectionNum > lastSectionSeen) {
          lastSectionSeen = sectionNum
          onProgress?.(`Section ${sectionNum}: ${m[2].trim()}…`)
        }
      }
    }

    // Check abort before the empty-output guard — streamChat silently returns
    // nothing when aborted, so we must detect it here rather than via a thrown AbortError.
    if (signal?.aborted) {
      throw new DOMException('Cancelled by user', 'AbortError')
    }

    if (!markdown.trim()) {
      // streamChat returned nothing — Ollama is likely not running or not enabled
      throw new Error(
        'No output received from Flow AI. Make sure Ollama is running and a model is loaded (Settings → System).',
      )
    }

    // Strip the control line "V1_WEDGE: ..." from the rendered output.
    // Capture any wedge value the model outputs — not just the three predefined ones.
    const wedgeMatch    = markdown.match(/^V1_WEDGE:\s*([^\n]+)\n?/i)
    const wedge         = wedgeMatch ? wedgeMatch[1].trim().toUpperCase() : null
    const cleanMarkdown = wedgeMatch ? markdown.slice(wedgeMatch[0].length).trimStart() : markdown

    const assumptions  = extractAssumptions(cleanMarkdown)
    const shortSummary = extractShortSummary(cleanMarkdown)
    const conceptTitle = extractConceptTitle(cleanMarkdown)
    const ideaScore    = extractIdeaScore(cleanMarkdown)

    await saveItem({
      ...item,
      status:        'complete',
      markdownOutput: cleanMarkdown,
      wedge,
      shortSummary,
      conceptTitle,
      assumptions,
      ideaScore,
      toolsUsed:     ['ollama'],
      updatedAt:     new Date().toISOString(),
      runLogs:       ['Analysis complete'],
      error:         null,
    })
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Cancelled by user' : (err?.message ?? 'Unknown error')
    await saveItem({
      ...item,
      status:    err?.name === 'AbortError' ? 'draft' : 'failed',
      error:     msg,
      updatedAt: new Date().toISOString(),
      runLogs:   [msg],
    })
    throw err
  }
}
