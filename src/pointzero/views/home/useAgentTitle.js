// src/pointzero/views/home/useAgentTitle.js — asks Agent .0 for a project
// name once you stop typing the problem (core/titleSuggest.js). Runs on this
// computer's model; when it cannot answer, the start keeps the name made by
// code, and nothing is said about it.

import { useEffect, useState } from 'react'
import { streamChat } from '../../lib/llm/ollama.js'
import { titleMessages, parseTitle, TITLE_MIN_STATEMENT } from '../../core/titleSuggest.js'

const PAUSE_MS = 1200

/** { title, busy }: the last name Agent .0 proposed, and whether it is working on a new one. */
export function useAgentTitle({ statement, client, clientName, anonymize, off }) {
  const [state, setState] = useState({ title: '', busy: false })
  const enabled = !!anonymize?.enabled
  const alias = anonymize?.alias ?? ''
  useEffect(() => {
    const text = String(statement ?? '').trim()
    if (off || text.length < TITLE_MIN_STATEMENT) return undefined
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      setState((s) => ({ ...s, busy: true }))
      const anon = { enabled, alias }
      let raw = ''
      try {
        for await (const chunk of streamChat(titleMessages({ statement: text, client, clientName, anonymize: anon }), { signal: ctrl.signal, format: 'json', temperature: 0.4 })) raw += chunk
      } catch { /* the model is offline or stopped: keep the name made by code */ }
      if (ctrl.signal.aborted) return
      const title = parseTitle(raw, { clientName, anonymize: anon, statement: text })
      setState((s) => ({ title: title || s.title, busy: false }))
    }, PAUSE_MS)
    return () => { clearTimeout(timer); ctrl.abort(); setState((s) => (s.busy ? { ...s, busy: false } : s)) }
  }, [statement, client, clientName, enabled, alias, off])
  return state
}
