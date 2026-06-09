/**
 * Research activities — run inside the Temporal worker.
 *
 * Each function is a single, retriable I/O step. All network calls live here;
 * the workflow (researchTopic.ts) only orchestrates them.
 */

// ── Dependency injection ────────────────────────────────────────────────────
export interface ResearchDeps {
  emitEvent(event: { type: string; data?: unknown }): void
}

// ── Shared types ─────────────────────────────────────────────────────────────
export interface SearchResult {
  title:   string
  url:     string
  snippet: string
}

export interface ArticleContent {
  url:  string
  text: string
}

// ── Activity interface (used by proxyActivities in the workflow) ──────────────
export interface ResearchActivities {
  searchSearXNG(query: string):                               Promise<SearchResult[]>
  fetchArticleContent(url: string):                           Promise<ArticleContent | null>
  summariseWithOllama(query: string, articles: ArticleContent[]): Promise<string>
  emitResearchEvent(type: string, data: unknown):             Promise<void>
}

// ── Pick the best available Ollama model ─────────────────────────────────────
const PREFERRED_MODELS = ['llama3.2:3b', 'llama3.2', 'llama3', 'llama2', 'mistral']
let _cachedModel: string | null = null

async function resolveOllamaModel(): Promise<string> {
  if (_cachedModel) return _cachedModel
  try {
    const resp = await fetch('http://127.0.0.1:11434/api/tags', {
      signal: AbortSignal.timeout(5_000),
    })
    if (!resp.ok) return PREFERRED_MODELS[0] ?? 'llama3.2:3b'
    const data = await resp.json() as { models?: { name: string }[] }
    const names = (data.models ?? []).map((m) => m.name)
    for (const pref of PREFERRED_MODELS) {
      const prefix = pref.split(':')[0] ?? pref
      const found = names.find((n) => n === pref || n.startsWith(prefix))
      if (found) { _cachedModel = found; return found }
    }
    // Fall back to whatever is installed first
    const first = names[0]
    if (first) { _cachedModel = first; return first }
  } catch { /* Ollama unreachable — try with default */ }
  return PREFERRED_MODELS[0] ?? 'llama3.2:3b'
}

// ── Factory ───────────────────────────────────────────────────────────────────
export function createResearchActivities(deps: ResearchDeps): ResearchActivities {
  const { emitEvent } = deps

  return {
    /** Query local SearXNG instance. Returns up to 8 results. */
    async searchSearXNG(query: string): Promise<SearchResult[]> {
      const url = `http://127.0.0.1:8888/search?q=${encodeURIComponent(query)}&format=json&categories=general`
      const resp = await fetch(url, { signal: AbortSignal.timeout(15_000) })
      if (!resp.ok) throw new Error(`SearXNG ${resp.status} — is the container running?`)
      const data = await resp.json() as { results?: any[] }
      return (data.results ?? [])
        .filter((r: any) => r.url && r.title)
        .slice(0, 8)
        .map((r: any) => ({
          title:   String(r.title   ?? ''),
          url:     String(r.url     ?? ''),
          snippet: String(r.content ?? r.snippet ?? ''),
        }))
    },

    /** Fetch clean article text via Jina Reader. Returns null on failure so
     *  the workflow can gracefully skip bad URLs. */
    async fetchArticleContent(url: string): Promise<ArticleContent | null> {
      try {
        const jinaUrl = `https://r.jina.ai/${url}`
        const resp = await fetch(jinaUrl, {
          headers: {
            Accept: 'text/plain',
            'X-Return-Format': 'text',
            'User-Agent': 'FlowMap-Research/1.0',
          },
          signal: AbortSignal.timeout(30_000),
        })
        if (!resp.ok) return null
        const raw = await resp.text()
        const text = raw.slice(0, 3_500).trim()
        if (text.length < 50) return null   // skip empty / blocked pages
        return { url, text }
      } catch {
        return null
      }
    },

    /** Summarise the fetched articles using the local Ollama instance. */
    async summariseWithOllama(query: string, articles: ArticleContent[]): Promise<string> {
      const model = await resolveOllamaModel()

      const articlesText = articles
        .map((a, i) => `### Source ${i + 1}\nURL: ${a.url}\n\n${a.text}`)
        .join('\n\n---\n\n')

      const messages = [
        {
          role: 'system',
          content:
            `You are a research analyst. Summarise the following sources about "${query}" into ` +
            'a clear, structured markdown report. Cover: key facts, main insights, any contrasting views, ' +
            'and a brief conclusion. Be informative and concise. Use ## headings.',
        },
        { role: 'user', content: articlesText },
      ]

      const resp = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: { temperature: 0.3, num_ctx: 8192, num_predict: 1200 },
        }),
        signal: AbortSignal.timeout(7 * 60_000),   // 7 min — 1 min headroom vs 8 min Temporal timeout
      })

      if (!resp.ok) {
        const body = await resp.text().catch(() => '')
        throw new Error(`Ollama ${resp.status}: ${body.slice(0, 200)}`)
      }

      const data = await resp.json() as { message?: { content?: string }; error?: string }
      if (data.error) throw new Error(`Ollama: ${data.error}`)
      return data.message?.content ?? ''
    },

    /** Emit a typed SSE event back to the frontend through the SseHub. */
    async emitResearchEvent(type: string, data: unknown): Promise<void> {
      emitEvent({ type, data })
    },
  }
}
