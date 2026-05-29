import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, RefreshCw, Unplug, Plug, ExternalLink, Crosshair,
  Radio, CheckCircle, XCircle,
} from 'lucide-react'
import { useMCPIntegrations } from '../hooks/useMCPIntegrations.js'
import { getProvider, discoverTools } from '../services/mcpToolRegistry.js'
import { detectTelegramChatId } from '../services/telegramService.js'
import { useMCPTools } from '../hooks/useMCPTools.js'
import { useMCPExecutions } from '../hooks/useMCPExecutions.js'
import type { MCPIntegration, MCPToolDefinition } from '../types.js'
import { useTelegramCommands } from '../hooks/useTelegramCommands.js'
import { IntegrationStatusBadge } from '../components/IntegrationStatusBadge.js'
import * as notificationsApi from '../../notifications/notificationsApi.js'
import { ToolCatalogList } from '../components/ToolCatalogList.js'
import { ExecutionRecordList } from '../components/ExecutionRecordList.js'
import DockerMCPPanel from '../components/DockerMCPPanel.jsx'

const COMMAND_EXAMPLES = ['/summary', '/topics', '/scan', '/help']

// Isolated component so the hook only mounts on the Telegram detail page
function TelegramCommandCenter() {
  const { testConnection, polling } = useTelegramCommands()
  const [testResult, setTestResult] = useState<{ success: boolean; error?: string } | null>(null)
  const [testing, setTesting] = useState(false)

  async function handleTest() {
    setTesting(true)
    setTestResult(null)
    const result = await testConnection()
    setTestResult(result)
    setTesting(false)
  }

  return (
    <div className="mb-8">
      {/* Polling indicator + test connection */}
      <div className="p-4 rounded-lg mb-4 flex items-center justify-between gap-4 bg-teal-500/15 border border-teal-500/25">
        <div className={`flex items-center gap-2 text-[12px] ${polling ? 'text-emerald-400' : 'text-white/35'}`}>
          <Radio size={13} className={polling ? 'animate-pulse' : ''} />
          {polling
            ? 'Listening — send a message to your bot in Telegram'
            : 'Not listening (keep this page open to activate)'}
        </div>
        <button
          onClick={handleTest}
          disabled={testing}
          className="btn text-[12px] shrink-0 disabled:opacity-40"
        >
          {testing ? 'Testing…' : 'Test Connection'}
        </button>
      </div>

      {testResult !== null ? (
        <div className={`flex items-center gap-2 text-[12px] mb-4 ${testResult.success ? 'text-emerald-300' : 'text-rose-300'}`}>
          {testResult.success ? <CheckCircle size={13} /> : <XCircle size={13} />}
          {testResult.success
            ? 'Connection successful — check Telegram for the confirmation message.'
            : testResult.error ?? 'Connection failed.'}
        </div>
      ) : null}

      {/* Command reference */}
      <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-1">Commands your bot understands</h2>
      <p className="text-[11px] text-white/30 mb-3">Send these from Telegram and FlowAgent AI will reply automatically.</p>
      <div className="grid grid-cols-2 gap-1.5">
        {COMMAND_EXAMPLES.map((cmd) => (
          <div
            key={cmd}
            className="px-3 py-2 rounded-lg bg-white/[0.03] text-[12px] text-white/60 border border-white/[0.05] font-mono"
          >
            {cmd}
          </div>
        ))}
      </div>
    </div>
  )
}

// Thin guard — resolves the integration from the URL param and renders
// "not found" before any other hooks run. This prevents the hook-order error
// that occurs when useMCPTools / useMCPExecutions / useState calls below are
// counted on one render but skipped on another due to an async load delay.
export default function MCPIntegrationDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { integrations, connect, disconnect } = useMCPIntegrations()
  const integration = integrations.find((i) => i.id === id)

  if (!integration) {
    return <div className="p-6 text-white/40 text-sm">Integration not found.</div>
  }

  return (
    <IntegrationDetailInner
      integration={integration}
      connect={connect}
      disconnect={disconnect}
    />
  )
}

// All hooks live here — integration is guaranteed non-null so the hook count
// is always the same across every render of this component.
function IntegrationDetailInner({
  integration,
  connect,
  disconnect,
}: {
  integration: MCPIntegration
  connect: ReturnType<typeof useMCPIntegrations>['connect']
  disconnect: ReturnType<typeof useMCPIntegrations>['disconnect']
}) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { tools: cachedTools } = useMCPTools(id)
  const [tools, setTools] = useState<MCPToolDefinition[]>(cachedTools)
  const { records } = useMCPExecutions(id)

  const [token, setToken] = useState('')
  const [chatId, setChatId] = useState('')
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [detecting, setDetecting] = useState(false)
  const [detectMsg, setDetectMsg] = useState<string | null>(null)

  // Google Drive OAuth state
  const [gdClientId, setGdClientId] = useState('')
  const [gdClientSecret, setGdClientSecret] = useState('')
  const [gdSaving, setGdSaving] = useState(false)
  const [gdError, setGdError] = useState<string | null>(null)
  const [gdPolling, setGdPolling] = useState(false)
  const [daemonPort, setDaemonPort] = useState<number | null>(null)

  // Gmail OAuth state (reuses same Desktop app credential as Drive)
  const [gmClientId,     setGmClientId]     = useState('')
  const [gmClientSecret, setGmClientSecret] = useState('')
  const [gmSaving,       setGmSaving]       = useState(false)
  const [gmError,        setGmError]        = useState<string | null>(null)
  const [gmPolling,      setGmPolling]      = useState(false)

  // Derived flags — integration is guaranteed non-null here.
  const isTelegram    = integration.type === 'telegram'
  const isGoogleDrive = integration.type === 'google-drive'
  const isGmail       = integration.type === 'gmail'
  const isConnected   = integration.status === 'connected'

  // Incremented by DockerMCPPanel after each sync/import so discoverTools re-runs
  // even though integration.status doesn't change between Docker MCP server updates.
  const [dockerToolsKey, setDockerToolsKey] = useState(0)

  useEffect(() => {
    setToken(integration.config?.['token'] ?? '')
    setChatId(integration.config?.['chatId'] ?? '')
  }, [integration.config?.['token'], integration.config?.['chatId']])

  // Backfill: push already-stored Telegram credentials to the notifications daemon
  // on mount so Alerts → Channels reflects connected state without re-connecting.
  useEffect(() => {
    if (!isTelegram || !isConnected) return
    const t = integration.config?.['token'] as string | undefined
    const c = integration.config?.['chatId'] as string | undefined
    if (!t || !c) return
    notificationsApi.updateChannel('telegram', {
      enabled: true,
      config: { token: t, chatId: c },
    }).catch(() => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTelegram, isConnected])

  // Fetch daemon port for the Advanced redirect URI display (Google Drive only)
  useEffect(() => {
    if (!isGoogleDrive) return
    fetch('/api/daemon/info')
      .then((r) => r.json())
      .then((info: { port?: number }) => { if (info.port) setDaemonPort(info.port) })
      .catch(() => {})
  }, [isGoogleDrive])

  // Handle ?error=wrong_client_type redirected back from G5 OAuth callback
  useEffect(() => {
    if (!isGoogleDrive) return
    const params = new URLSearchParams(window.location.search)
    const errorParam = params.get('error')
    const hintParam  = params.get('hint')
    if (errorParam === 'wrong_client_type') {
      setGdError(
        hintParam
          ? decodeURIComponent(hintParam)
          : 'Google rejected the redirect — the OAuth client is likely set to "Web application" instead of "Desktop app". In Google Cloud Console: Credentials → Create Credentials → OAuth client ID → Application type: Desktop app. Then paste the new Client ID / Secret.'
      )
      // Remove the error params from the URL without a page reload
      const clean = window.location.pathname
      window.history.replaceState(null, '', clean)
    }
  }, [isGoogleDrive])

  // Auto-discover tools whenever this integration is connected, or when Docker MCP
  // servers change (dockerToolsKey increments after each sync/import).
  useEffect(() => {
    if (integration.status !== 'connected') return
    discoverTools(integration).then((discovered) => {
      if (discovered.length > 0) setTools(discovered)
    }).catch(() => {/* provider not ready — cached tools stay */})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [integration.id, integration.status, dockerToolsKey])

  const integrationId = integration.id
  const isDockerMCP   = integration.type === 'docker-mcp'
  const hasProvider = !!getProvider(integration.type)

  async function handleConnect() {
    setConnecting(true)
    setConnectError(null)
    try {
      const config = isTelegram ? { token, chatId } : undefined
      await connect(integrationId, config)
      // Sync Telegram credentials to the notifications daemon so Alerts → Channels
      // reflects the correct connected state without manual re-entry.
      if (isTelegram) {
        notificationsApi.updateChannel('telegram', {
          enabled: true,
          config: { token: token.trim(), chatId: chatId.trim() },
        }).catch(() => {})
      }
    } catch (e) {
      setConnectError((e as Error).message)
    } finally {
      setConnecting(false)
    }
  }

  function handleDisconnect() {
    disconnect(integrationId)
    setToken('')
    setChatId('')
    if (isGoogleDrive) {
      import('../services/daemonApi.js').then(({ daemonApi }) => {
        ;(daemonApi as any).googleOAuth_disconnect().catch(() => {})
      })
    }
  }

  async function handleGoogleDriveConnect() {
    if (!gdClientId.trim() || !gdClientSecret.trim()) {
      setGdError('Client ID and Client Secret are both required.')
      return
    }
    // Validate Client ID format before attempting OAuth round-trip
    const CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/
    if (!CLIENT_ID_RE.test(gdClientId.trim())) {
      setGdError(
        'Client ID format looks wrong — it should look like: ' +
        '123456789-abc.apps.googleusercontent.com. ' +
        'Check that you copied the full Client ID from the Google Cloud Console.'
      )
      return
    }
    setGdSaving(true)
    setGdError(null)
    try {
      const { daemonApi } = await import('../services/daemonApi.js')
      await (daemonApi as any).googleOAuth_setCredentials(gdClientId, gdClientSecret)
      const url = await (daemonApi as any).googleOAuth_getStartUrl()
      window.open(url, '_blank', 'noopener')
      // Poll for connected status
      setGdPolling(true)
      let attempts = 0
      const poll = setInterval(async () => {
        attempts++
        const status = await (daemonApi as any).googleOAuth_getStatus()
        if (status.status === 'connected') {
          clearInterval(poll)
          setGdPolling(false)
          connect(integrationId)
          connect('integ_gmail').catch(() => {})
        } else if (attempts > 60) {
          clearInterval(poll)
          setGdPolling(false)
          setGdError('Timed out waiting for authorization. Try again.')
        }
      }, 2000)
    } catch (err: any) {
      setGdError(err.message)
    } finally {
      setGdSaving(false)
    }
  }

  async function handleGmailConnect() {
    if (!gmClientId.trim() || !gmClientSecret.trim()) {
      setGmError('Client ID and Client Secret are both required.')
      return
    }
    const CLIENT_ID_RE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/
    if (!CLIENT_ID_RE.test(gmClientId.trim())) {
      setGmError('Client ID format looks wrong — should end in .apps.googleusercontent.com')
      return
    }
    setGmSaving(true)
    setGmError(null)
    try {
      const { daemonApi } = await import('../services/daemonApi.js')
      // Gmail reuses the Google Drive OAuth adapter — set credentials and start OAuth
      await (daemonApi as any).googleOAuth_setCredentials(gmClientId, gmClientSecret)
      const url = await (daemonApi as any).googleOAuth_getStartUrl()
      window.open(url, '_blank', 'noopener')
      setGmPolling(true)
      let attempts = 0
      const poll = setInterval(async () => {
        attempts++
        const status = await (daemonApi as any).googleOAuth_getStatus()
        if (status.status === 'connected') {
          clearInterval(poll)
          setGmPolling(false)
          connect(integrationId) // connects the gmail integration
        } else if (attempts > 60) {
          clearInterval(poll)
          setGmPolling(false)
          setGmError('Timed out waiting for authorization. Try again.')
        }
      }, 2000)
    } catch (err) {
      setGmError(err instanceof Error ? err.message : String(err))
    } finally {
      setGmSaving(false)
    }
  }

  async function handleReuseFromDrive() {
    // Navigate to the Google Drive panel to complete that connection first
    navigate('/connections/integ_google_drive')
  }

  async function handleDetectChatId() {
    if (!token.trim()) {
      setDetectMsg('Enter your bot token first.')
      return
    }
    setDetecting(true)
    setDetectMsg(null)
    const result = await detectTelegramChatId(token.trim())
    setDetecting(false)
    if (result.chatId) {
      setChatId(result.chatId)
      setDetectMsg(`✓ Chat ID detected: ${result.chatId}`)
    } else {
      setDetectMsg(result.error ?? 'Could not detect chat ID.')
    }
  }

  function toolName(toolId: string): string {
    return tools.find((t) => t.id === toolId)?.displayName ?? toolId
  }

  return (
    <div className="p-6 max-w-2xl">
      <button
        onClick={() => navigate('/connections')}
        className="flex items-center gap-1.5 text-[12px] text-white/40 hover:text-white mb-6 transition-colors"
      >
        <ArrowLeft size={13} /> Back to Connections
      </button>

      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl font-semibold text-white">{integration.name}</h1>
          {integration.description ? (
            <p className="text-[13px] text-white/45 mt-1">{integration.description}</p>
          ) : null}
        </div>
        <IntegrationStatusBadge status={integration.status} />
      </div>

      {/* Telegram setup instructions + config form (disconnected only) */}
      {isTelegram && !isConnected ? (
        <>
          <div className="mb-5 space-y-2.5">
            <p className="text-[11px] uppercase tracking-widest font-bold text-white/30">Setup instructions</p>
            {[
              {
                n: 1,
                title: 'Create a bot via BotFather',
                body: (
                  <>
                    Open Telegram and search for{' '}
                    <a
                      href="https://t.me/BotFather"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[color:var(--color-topic)] hover:underline inline-flex items-center gap-0.5"
                    >
                      @BotFather <ExternalLink size={10} />
                    </a>
                    . Send <code className="bg-white/8 px-1 py-0.5 rounded text-[11px]">/newbot</code>, follow the prompts,
                    then copy the <strong className="text-white/70">bot token</strong> (format:{' '}
                    <span className="font-mono text-white/50 text-[11px]">123456789:ABC-…</span>).
                  </>
                ),
              },
              {
                n: 2,
                title: 'Message your bot, then auto-detect your Chat ID',
                body: (
                  <>
                    Open Telegram, find your bot, and send it any message (e.g.{' '}
                    <code className="bg-white/8 px-1 py-0.5 rounded text-[11px]">/start</code>). Then paste your
                    bot token below and click <strong className="text-white/70">Detect Chat ID</strong> — FlowAgent
                    will fetch it automatically.
                  </>
                ),
              },
              {
                n: 3,
                title: 'Paste both values below and click Connect',
                body: 'FlowAgent stores these locally. Your bot token never leaves your device.',
              },
            ].map(({ n, title, body }) => (
              <div key={n} className="flex gap-3">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[color:var(--color-topic)]/15 border border-[color:var(--color-topic)]/25 text-[color:var(--color-topic)] text-[10px] font-bold flex items-center justify-center mt-0.5">
                  {n}
                </span>
                <div>
                  <p className="text-[12px] font-medium text-white/75">{title}</p>
                  <p className="text-[11px] text-white/45 mt-0.5 leading-relaxed">{body}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="glass-panel p-4 rounded-lg mb-6 space-y-3">
            <p className="text-[12px] text-white/50 font-medium">Your credentials</p>
            <div className="space-y-2">
              <div>
                <label className="text-[10px] uppercase tracking-wide text-white/30 font-medium block mb-1">Bot token</label>
                <input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="123456789:ABC-DefGhIJKlmNoPQRsTUVwxyZ"
                  className="glass-input w-full text-[13px] font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase tracking-wide text-white/30 font-medium block mb-1">Chat ID</label>
                <div className="flex gap-2">
                  <input
                    value={chatId}
                    onChange={(e) => setChatId(e.target.value)}
                    placeholder="-100123456789"
                    className="glass-input flex-1 text-[13px] font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleDetectChatId}
                    disabled={detecting || !token.trim()}
                    className="btn text-[11px] flex items-center gap-1.5 shrink-0 disabled:opacity-40"
                    title="Auto-detect chat ID from recent messages"
                  >
                    {detecting
                      ? <RefreshCw size={11} className="animate-spin" />
                      : <Crosshair size={11} />}
                    {detecting ? 'Detecting…' : 'Detect Chat ID'}
                  </button>
                </div>
                {detectMsg ? (
                  <p className={`text-[11px] mt-1.5 leading-relaxed ${detectMsg.startsWith('✓') ? 'text-emerald-400' : 'text-amber-400/90'}`}>
                    {detectMsg}
                  </p>
                ) : null}
              </div>
            </div>
            {connectError ? (
              <p className="text-[11px] text-rose-300 bg-rose-500/10 rounded-lg px-3 py-2 border border-rose-500/20">{connectError}</p>
            ) : null}
          </div>
        </>
      ) : null}

      {/* Google Drive OAuth credentials form (disconnected only) */}
      {isGoogleDrive && !isConnected ? (
        <div className="mb-6 p-4 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <h2 className="text-[12px] font-medium text-white/70 mb-3">
            Connect Google Drive (no website required)
          </h2>
          <div className="mb-5 space-y-2.5">
            <p className="text-[11px] uppercase tracking-widest font-bold text-white/30">Setup instructions</p>
            {[
              {
                n: 1,
                title: 'Create a Google Cloud project',
                body: (
                  <>
                    Open{' '}
                    <a
                      href="https://console.cloud.google.com/projectcreate"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-teal-400 hover:underline inline-flex items-center gap-0.5"
                    >
                      Google Cloud Console <ExternalLink size={10} />
                    </a>{' '}
                    and create a new project (or pick an existing one).
                  </>
                ),
              },
              {
                n: 2,
                title: 'Enable the Google Drive API',
                body: (
                  <>
                    In the left menu: <strong className="text-white/70">APIs &amp; Services → Library</strong>. Search for{' '}
                    <strong className="text-white/70">Google Drive API</strong> and click <strong className="text-white/70">Enable</strong>.
                  </>
                ),
              },
              {
                n: 3,
                title: 'Configure the OAuth consent screen',
                body: (
                  <>
                    Left menu: <strong className="text-white/70">APIs &amp; Services → OAuth consent screen</strong>. Choose{' '}
                    <strong className="text-white/70">External</strong>, fill in:
                    <ul className="mt-1 ml-3 space-y-0.5 list-disc list-inside">
                      <li>App name: <code className="text-white/60 bg-white/[0.06] px-1 rounded">FlowAgent (personal)</code></li>
                      <li>User support email: your Gmail</li>
                      <li>Developer contact email: your Gmail</li>
                    </ul>
                    <span className="block mt-1">
                      Skip the optional fields (app domain, logo, etc. — <strong className="text-white/70">not required</strong>). Click{' '}
                      <strong className="text-white/70">Save and Continue</strong> through Scopes and Test users (add your own Gmail under Test users so you can sign in).
                    </span>
                  </>
                ),
              },
              {
                n: 4,
                title: 'Create OAuth credentials — choose Desktop app',
                body: (
                  <>
                    Left menu: <strong className="text-white/70">APIs &amp; Services → Credentials → Create Credentials → OAuth client ID</strong>.
                    <p className="bg-purple-500/10 border border-purple-500/30 rounded p-2 mt-1">
                      <strong className="text-white/70">Application type: Desktop app</strong> ← this is the key choice. Do{' '}
                      <strong className="text-white/70">NOT</strong> pick "Web application" — that's the one that demands a website.
                    </p>
                    <span className="block mt-1">
                      Name: <code className="text-white/60 bg-white/[0.06] px-1 rounded">FlowAgent Local</code>. Click <strong className="text-white/70">Create</strong>.
                    </span>
                  </>
                ),
              },
              {
                n: 5,
                title: 'Copy credentials and connect',
                body: (
                  <>
                    Copy the <strong className="text-white/70">Client ID</strong> and{' '}
                    <strong className="text-white/70">Client Secret</strong> from the popup, paste them below, click{' '}
                    <strong className="text-white/70">Save &amp; Connect with Google</strong>. The daemon will open Google's consent page in your browser.
                  </>
                ),
              },
            ].map(({ n, title, body }) => (
              <div key={n} className="flex gap-3">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[color:var(--color-topic)]/15 border border-[color:var(--color-topic)]/25 text-[color:var(--color-topic)] text-[10px] font-bold flex items-center justify-center mt-0.5">
                  {n}
                </span>
                <div>
                  <p className="text-[12px] font-medium text-white/75">{title}</p>
                  <div className="text-[11px] text-white/45 mt-0.5 leading-relaxed">{body}</div>
                </div>
              </div>
            ))}
          </div>

          <details className="text-[11px] text-white/40 mb-4">
            <summary className="cursor-pointer hover:text-white/60">
              Why no website is needed
            </summary>
            <p className="mt-2 leading-relaxed">
              FlowAgent runs locally on your machine. Google's <strong className="text-white/70">Desktop app</strong>{' '}
              client type is designed exactly for this — it accepts loopback redirects
              (<code className="text-white/60 bg-white/[0.06] px-1 rounded">http://127.0.0.1:&lt;any-port&gt;/…</code>)
              per RFC 8252. The "homepage URL" field you may have seen only appears for the Web app client type.
            </p>
          </details>

          <details className="text-[10px] text-white/30 mb-3">
            <summary className="cursor-pointer hover:text-white/50">Advanced: redirect URI</summary>
            <p className="mt-1 leading-relaxed">
              The daemon listens on a dynamic port.{' '}
              {daemonPort ? (
                <>
                  Current:{' '}
                  <code className="text-white/60 bg-white/[0.06] px-1 rounded">
                    {`http://127.0.0.1:${daemonPort}/oauth/google/callback`}
                  </code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(`http://127.0.0.1:${daemonPort}/oauth/google/callback`)}
                    className="ml-2 text-teal-400 hover:text-teal-300 transition-colors"
                  >
                    Copy
                  </button>
                </>
              ) : (
                <span className="text-white/20">starting daemon…</span>
              )}
              {' '}Desktop app clients accept this automatically — you normally do not need to register it.
            </p>
          </details>

          <div className="space-y-3 mb-4">
            <div>
              <label htmlFor="gd-client-id" className="block text-[11px] text-white/40 mb-1">Client ID</label>
              <input
                id="gd-client-id"
                type="text"
                value={gdClientId}
                onChange={(e) => setGdClientId(e.target.value)}
                placeholder="123456789-abc.apps.googleusercontent.com"
                className="glass-input w-full text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="gd-client-secret" className="block text-[11px] text-white/40 mb-1">Client Secret</label>
              <input
                id="gd-client-secret"
                type="password"
                value={gdClientSecret}
                onChange={(e) => setGdClientSecret(e.target.value)}
                placeholder="GOCSPX-..."
                className="glass-input w-full text-[12px]"
              />
            </div>
          </div>
          {gdError ? (
            <p className="text-[11px] text-rose-300 bg-rose-500/10 rounded-lg px-3 py-2 border border-rose-500/20 mb-3">{gdError}</p>
          ) : null}
          {gdPolling ? (
            <p className="text-teal-400 text-[11px] mb-3">
              Waiting for Google authorization… (keep this tab open)
            </p>
          ) : null}
          <button
            onClick={handleGoogleDriveConnect}
            disabled={gdSaving || gdPolling}
            className="btn text-[12px] disabled:opacity-40"
          >
            {gdPolling ? 'Waiting…' : gdSaving ? 'Saving…' : 'Save & Connect with Google'}
          </button>
        </div>
      ) : null}

      {/* Gmail OAuth credential form (disconnected only) */}
      {isGmail && !isConnected ? (
        <div className="mb-6 p-4 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <h2 className="text-[12px] font-medium text-white/70 mb-3">
            Gmail — Google OAuth
          </h2>
          <p className="text-[11px] text-white/50 mb-3 leading-relaxed">
            Gmail uses the same <strong className="text-white/70">Desktop app</strong>{' '}
            OAuth credential as Google Drive — one credential covers all Google connectors.
          </p>
          <div className="flex items-center gap-2 mb-4">
            <button
              type="button"
              onClick={handleReuseFromDrive}
              className="btn text-[11px] flex items-center gap-1.5"
            >
              ↩ Reuse from Drive
            </button>
            <span className="text-[11px] text-white/30">or enter manually below</span>
          </div>
          <div className="space-y-3 mb-4">
            <div>
              <label htmlFor="gm-client-id" className="block text-[11px] text-white/40 mb-1">Client ID</label>
              <input
                id="gm-client-id"
                type="text"
                value={gmClientId}
                onChange={(e) => setGmClientId(e.target.value)}
                placeholder="123456789-abc.apps.googleusercontent.com"
                className="glass-input w-full text-[12px]"
              />
            </div>
            <div>
              <label htmlFor="gm-client-secret" className="block text-[11px] text-white/40 mb-1">Client Secret</label>
              <input
                id="gm-client-secret"
                type="password"
                value={gmClientSecret}
                onChange={(e) => setGmClientSecret(e.target.value)}
                placeholder="GOCSPX-..."
                className="glass-input w-full text-[12px]"
              />
            </div>
          </div>
          {gmError ? (
            <p className="text-[11px] text-rose-300 bg-rose-500/10 rounded-lg px-3 py-2 border border-rose-500/20 mb-3">{gmError}</p>
          ) : null}
          {gmPolling ? (
            <p className="text-teal-400 text-[11px] mb-3">
              Waiting for Google authorization… (keep this tab open)
            </p>
          ) : null}
          <button
            onClick={handleGmailConnect}
            disabled={gmSaving || gmPolling}
            className="btn text-[12px] disabled:opacity-40"
          >
            {gmPolling ? 'Waiting…' : gmSaving ? 'Saving…' : 'Save & Connect Gmail'}
          </button>
        </div>
      ) : null}

      {/* Connect / Disconnect */}
      {hasProvider ? (
        <div className="flex items-center gap-2 mb-8">
          {isConnected ? (
            <button onClick={handleDisconnect} className="btn flex items-center gap-2 text-rose-300 hover:text-rose-200">
              <Unplug size={14} /> Disconnect
            </button>
          ) : (
            <>
              {!isGoogleDrive && !isGmail ? (
                <button
                  onClick={handleConnect}
                  disabled={connecting || (isTelegram && (!token || !chatId))}
                  className="btn btn-primary flex items-center gap-2 disabled:opacity-40"
                >
                  {connecting ? <RefreshCw size={14} className="animate-spin" /> : <Plug size={14} />}
                  Connect
                </button>
              ) : null}
              {connectError ? (
                <p className="text-[11px] text-rose-300">{connectError}</p>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <div className="mb-8 px-4 py-3 rounded-lg bg-white/[0.04] border border-white/[0.07] text-[12px] text-white/40 flex items-center gap-2">
          <Plug size={13} className="shrink-0 opacity-50" />
          OAuth connection coming in a future update. Tool definitions are ready.
        </div>
      )}

      {/* Telegram command center — only rendered when telegram + connected */}
      {isTelegram && isConnected ? <TelegramCommandCenter /> : null}

      {/* Docker MCP server management */}
      {isDockerMCP ? (
        <div className="mb-8">
          <DockerMCPPanel onServersChange={() => setDockerToolsKey((k) => k + 1)} />
        </div>
      ) : null}

      {/* What Flow AI can do */}
      <section className="mb-8">
        <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-1">
          What Flow AI can do
        </h2>
        <p className="text-[11px] text-white/30 mb-3">
          These are the actions available to AI agents connected to your FlowAgent.
        </p>
        <ToolCatalogList tools={tools} integrationName={() => integration.name} />
      </section>

      {/* Recent executions */}
      {records.length > 0 ? (
        <section>
          <h2 className="text-[11px] uppercase tracking-wide text-white/40 mb-3">
            Recent Activity
          </h2>
          <ExecutionRecordList records={records.slice(0, 10)} toolName={toolName} />
        </section>
      ) : null}
    </div>
  )
}
