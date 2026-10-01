/**
 * Which local models actually emit tool calls?
 *
 * `/api/show` reporting `tools` describes the chat template, not the
 * behaviour: qwen2.5-coder:7b reports it and writes the call out as prose in
 * message.content, which an agent loop reads as a turn that did nothing. So
 * each model is given one tool and a trivial reason to use it, and what comes
 * back is measured.
 */
import { createOllamaProvider } from '../src/flow-code-build/models/ollamaProvider.js'
import { probeToolUse } from '../src/flow-code-build/preflight/coder.js'

const CANDIDATES = process.argv.slice(2)

async function main(): Promise<void> {
  const provider = createOllamaProvider({})

  console.log('model                     tool call?   ms      detail')
  console.log('-'.repeat(78))

  for (const model of CANDIDATES) {
    const result = await probeToolUse(provider, model)
    const verdict = result.status === 'ok' ? 'YES' : 'no'
    const detail = result.status === 'ok'
      ? `called ${result.measured?.firstTool}`
      : (result.detail ?? '').replace(/\s+/g, ' ').slice(0, 92)
    console.log(`${model.padEnd(25)} ${verdict.padEnd(12)} ${String(result.ms).padStart(6)}  ${detail}`)
  }
}

void main()
