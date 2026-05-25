async function daemonInfo(): Promise<{ port: number; token: string } | null> {
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const info = await daemonInfo()
  if (!info) throw new Error('Local daemon not running. Start it with: npm run daemon')
  // Route through Vite proxy — same-origin, no CORS needed
  return fetch(`/api/daemon-proxy${path}`, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined ?? {}),
      Authorization: `Bearer ${info.token}`,
      'Content-Type': 'application/json',
    },
  })
}

export const daemonApi = {
  async listWorkspaceRoots(): Promise<string[]> {
    const r = await call('/workspace-roots')
    if (!r.ok) throw new Error(`/workspace-roots failed: ${r.status}`)
    const body = await r.json() as { roots: string[] }
    return body.roots
  },
  async addWorkspaceRoot(path: string): Promise<string[]> {
    const r = await call('/workspace-roots', { method: 'POST', body: JSON.stringify({ path }) })
    if (!r.ok) {
      const text = await r.text()
      throw new Error(`POST /workspace-roots failed (${r.status}): ${text}`)
    }
    const body = await r.json() as { roots: string[] }
    return body.roots
  },
  async removeWorkspaceRoot(path: string): Promise<string[]> {
    const r = await call('/workspace-roots', { method: 'DELETE', body: JSON.stringify({ path }) })
    if (!r.ok) {
      const text = await r.text()
      throw new Error(`DELETE /workspace-roots failed (${r.status}): ${text}`)
    }
    const body = await r.json() as { roots: string[] }
    return body.roots
  },

  async runTool(toolId: string, params: Record<string, unknown>): Promise<unknown> {
    // Submit the job
    const r = await call('/jobs', {
      method: 'POST',
      body: JSON.stringify({ toolId, params }),
    })
    if (!r.ok) {
      const text = await r.text()
      throw new Error(`Tool ${toolId} failed to enqueue (${r.status}): ${text}`)
    }
    const { jobId } = await r.json() as { jobId: string }

    // Stream the SSE job events and resolve on done/failed
    return new Promise<unknown>(async (resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Tool ${toolId} timed out after 60 s`)), 60_000)
      try {
        const sseResp = await call(`/jobs/${jobId}`)
        if (!sseResp.ok || !sseResp.body) {
          clearTimeout(timer)
          reject(new Error(`Failed to open job event stream (${sseResp.status})`))
          return
        }
        const reader = sseResp.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          const lines = buf.split('\n')
          buf = lines.pop() ?? ''
          for (const line of lines) {
            if (!line.startsWith('data:')) continue
            try {
              const event = JSON.parse(line.slice(5).trim()) as any
              if (event.type === 'done') {
                clearTimeout(timer)
                reader.cancel()
                resolve(event.result)
                return
              }
              if (event.type === 'failed') {
                clearTimeout(timer)
                reader.cancel()
                reject(new Error(event.error?.message ?? 'Tool execution failed'))
                return
              }
            } catch {
              // ignore parse errors from partial SSE lines
            }
          }
        }
      } catch (err) {
        clearTimeout(timer)
        reject(err)
      }
    })
  },

  async googleOAuth_setCredentials(clientId: string, clientSecret: string): Promise<void> {
    const r = await call('/oauth/google/credentials', {
      method: 'POST',
      body: JSON.stringify({ clientId, clientSecret }),
    })
    if (!r.ok) throw new Error(`Failed to save Google credentials: ${(await r.text())}`)
  },

  async googleOAuth_getStartUrl(): Promise<string> {
    const r = await call('/oauth/google/start-url')
    if (!r.ok) throw new Error(`Failed to get Google auth URL: ${(await r.text())}`)
    const body = await r.json() as { url: string }
    return body.url
  },

  async googleOAuth_getStatus(): Promise<{ status: string; hasCredentials: boolean }> {
    const r = await call('/oauth/google/status')
    if (!r.ok) return { status: 'not_configured', hasCredentials: false }
    return r.json()
  },

  async googleOAuth_disconnect(): Promise<void> {
    const r = await call('/oauth/google/disconnect', { method: 'DELETE' })
    if (!r.ok) throw new Error(`Disconnect failed: ${(await r.text())}`)
  },
}
