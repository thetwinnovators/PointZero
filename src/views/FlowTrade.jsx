import { useState, useEffect, useCallback } from 'react'
import { TrendingUp, WifiOff, AlertTriangle, BarChart2, Copy, Check, RefreshCw, Terminal, List, Bot } from 'lucide-react'
import { ProviderStatusBadge } from '../flow-trade/ProviderStatusBadge.jsx'
import { KillSwitchButton } from '../flow-trade/KillSwitchButton.jsx'
import HowItWorks from '../components/ui/HowItWorks.jsx'
import { PageProgressBar } from '../components/ui/PageProgressBar.jsx'
import { WatchlistPanel } from '../flow-trade/WatchlistPanel.jsx'
import { SignalFeed } from '../flow-trade/SignalFeed.jsx'
import { RiskDashboard } from '../flow-trade/RiskDashboard.jsx'
import { flowTradeApi } from '../flow-trade/api.js'
import { FlowTradeSSEProvider, useFlowTradeEvent } from '../flow-trade/FlowTradeSSEContext.jsx'
import { useDailyStockReport } from '../flow-trade/useDailyStockReport.js'
import { StockTicker } from '../flow-trade/StockTicker.jsx'
import { TAIdeaCard } from '../flow-trade/TAIdeaCard.jsx'
import Pagination from '../components/ui/Pagination.jsx'
import { FlowTradeAISettings } from '../flow-trade/FlowTradeAISettings.jsx'
import { startTAAgent, stopTAAgent } from '../flow-trade/ai/taAgentController.js'
import { useTAStore } from '../flow-trade/ai/taStore.js'

function useStatus() {
  const [status, setStatus] = useState(null)

  const check = useCallback(async () => {
    try {
      const s = await flowTradeApi.getStatus()
      setStatus({ online: true, ...s })
    } catch {
      setStatus({ online: false })
    }
  }, [])

  // F2-F4: removed 10 s polling — SSE status_change already notifies on every state
  // transition. Keep initial fetch so status is populated before first SSE event.
  useEffect(() => { check() }, [check])

  const handleSSE = useCallback((event) => {
    // Handle both single events and batched payloads (F2-F3 coalescing)
    if (event.type === 'batch') {
      if (event.events.some((e) => e.type === 'status_change')) check()
      return
    }
    if (event.type === 'status_change') check()
  }, [check])

  useFlowTradeEvent(handleSSE)

  return { status, refresh: check }
}

function CopyableCommand({ cmd }) {
  const [copied, setCopied] = useState(false)
  function doCopy() {
    try { navigator.clipboard.writeText(cmd) } catch {
      const el = document.createElement('textarea')
      el.value = cmd; el.style.cssText = 'position:fixed;opacity:0'
      document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el)
    }
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div
      className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2.5 cursor-text"
      style={{
        background: 'rgba(0,0,0,0.35)',
        border: '1px solid rgba(52,211,153,0.18)',
        boxShadow: 'inset 0 1px 0 rgba(52,211,153,0.06)',
      }}
    >
      <Terminal size={11} className="text-emerald-500/60 flex-shrink-0" />
      <code className="flex-1 text-[12px] font-mono text-emerald-300/80 select-all tracking-wide">{cmd}</code>
      <button
        onClick={doCopy}
        className="flex-shrink-0 p-1 rounded text-white/25 hover:text-emerald-400 transition-colors"
        title="Copy command"
      >
        {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      </button>
    </div>
  )
}

function CheckAgainButton({ onCheck }) {
  const [checking, setChecking] = useState(false)
  async function handle() {
    setChecking(true)
    await onCheck()
    setChecking(false)
  }
  return (
    <button
      onClick={handle}
      disabled={checking}
      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-all disabled:opacity-50"
      style={{
        background: checking
          ? 'rgba(99,102,241,0.12)'
          : 'linear-gradient(135deg, rgba(99,102,241,0.18) 0%, rgba(139,92,246,0.14) 100%)',
        border: '1px solid rgba(139,92,246,0.30)',
        color: checking ? 'rgba(167,139,250,0.7)' : 'rgba(196,181,253,0.9)',
        boxShadow: checking ? 'none' : '0 0 12px rgba(139,92,246,0.15)',
      }}
    >
      <RefreshCw size={11} className={checking ? 'animate-spin' : ''} />
      {checking ? 'Checking…' : 'Check connection'}
    </button>
  )
}

function ReconnectButton({ onReconnect, label = 'Reconnect feed' }) {
  const [state, setState] = useState('idle') // 'idle' | 'connecting' | 'error'
  async function handle() {
    setState('connecting')
    try {
      await onReconnect()
      setState('idle')
    } catch {
      setState('error')
      setTimeout(() => setState('idle'), 3000)
    }
  }
  const isError      = state === 'error'
  const isConnecting = state === 'connecting'
  return (
    <button
      onClick={handle}
      disabled={isConnecting}
      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[12px] font-medium transition-all disabled:opacity-50"
      style={{
        background: isError
          ? 'rgba(239,68,68,0.12)'
          : isConnecting
          ? 'rgba(52,211,153,0.08)'
          : 'linear-gradient(135deg, rgba(52,211,153,0.16) 0%, rgba(16,185,129,0.12) 100%)',
        border: `1px solid ${isError ? 'rgba(239,68,68,0.30)' : 'rgba(52,211,153,0.28)'}`,
        color: isError
          ? 'rgba(252,165,165,0.9)'
          : isConnecting
          ? 'rgba(110,231,183,0.6)'
          : 'rgba(110,231,183,0.9)',
        boxShadow: !isError && !isConnecting ? '0 0 12px rgba(52,211,153,0.12)' : 'none',
      }}
    >
      <RefreshCw size={11} className={isConnecting ? 'animate-spin' : ''} />
      {isConnecting ? 'Connecting…' : isError ? 'Failed — try again' : label}
    </button>
  )
}

function OfflineShell({ message, icon: Icon, children }) {
  return (
    <div className="flex flex-col items-center justify-center flex-1 gap-5 text-center p-12">
      <div
        className="rounded-full p-4"
        style={{
          background: 'radial-gradient(circle, rgba(239,68,68,0.12) 0%, rgba(239,68,68,0.04) 60%)',
          border: '1px solid rgba(239,68,68,0.18)',
          boxShadow: '0 0 24px rgba(239,68,68,0.08)',
        }}
      >
        <Icon size={26} className="text-red-400/60" />
      </div>
      <div>
        <div className="text-[15px] font-semibold text-white/70 mb-1">{message}</div>
        {children}
      </div>
    </div>
  )
}

function FlowTrade() {
  const { status, refresh } = useStatus()
  useDailyStockReport()
  const [isBlocked,        setIsBlocked]        = useState(false)
  const [killSwitchActive, setKillSwitchActive] = useState(false)
  const [refreshTick,      setRefreshTick]      = useState(0)
  const [watchlistSymbols, setWatchlistSymbols] = useState(null)
  const [rightTab, setRightTab] = useState('risk') // right panel default: Risk
  const [mainTab,  setMainTab]  = useState('signals')    // main content: 'signals' | 'trendline'
  const [trendPage, setTrendPage] = useState(1)          // Trendline Analysis pagination
  const handleWatchlistChange = useCallback((wl) => {
    setWatchlistSymbols(new Set(wl.filter((e) => e.active).map((e) => e.symbol)))
  }, [])

  // AI trendline/SMC agent — reactive settings, generated ideas, approval queue.
  const { settings: aiSettings, ideas: aiIdeas, approvalQueue: aiApprovalQueue } = useTAStore()

  // Trendline Analysis tab — combined AI cards (approval queue first), paginated.
  const TREND_PAGE_SIZE = 9
  const trendlineCards = [
    ...aiApprovalQueue.map((idea, i) => ({ key: `q-${idea.tradePlan?.clientOrderId ?? i}`, idea, mode: 'approval' })),
    ...aiIdeas.map((idea, i) => ({ key: idea.tradePlan?.clientOrderId ?? `idea-${i}`, idea, mode: aiSettings.mode })),
  ]
  const trendPageCount = Math.max(1, Math.ceil(trendlineCards.length / TREND_PAGE_SIZE))
  const trendSafePage  = Math.min(trendPage, trendPageCount)
  const trendPageCards = trendlineCards.slice((trendSafePage - 1) * TREND_PAGE_SIZE, trendSafePage * TREND_PAGE_SIZE)

  // Start/stop the agent with the active watchlist whenever a live mode is selected.
  useEffect(() => {
    const symbols = Array.from(watchlistSymbols ?? [])
    if (symbols.length && aiSettings.mode !== 'off') {
      startTAAgent(symbols)
      return () => stopTAAgent()
    }
    stopTAAgent()
    return undefined
  }, [aiSettings.mode, watchlistSymbols])

  const handleRefresh = useCallback(() => {
    window.location.reload()
  }, [])

  const handleReconnect = useCallback(async () => {
    await flowTradeApi.reconnect()
    await refresh()
  }, [refresh])

  useEffect(() => {
    if (!status?.online) return
    flowTradeApi.getDailyRisk()
      .then((r) => setIsBlocked(r?.blocked === 1))
      .catch(() => {})
    flowTradeApi.getKillSwitch()
      .then((r) => setKillSwitchActive(r?.active === true))
      .catch(() => {})
  }, [status?.online])

  const handleSSE = useCallback((event) => {
    if (event.type === 'risk_blocked')           setIsBlocked(true)
    if (event.type === 'risk_unblocked')         setIsBlocked(false)
    if (event.type === 'positions_reset')        setIsBlocked(false)
    if (event.type === 'kill_switch_activated')  setKillSwitchActive(true)
    if (event.type === 'kill_switch_deactivated') setKillSwitchActive(false)
  }, [])

  useFlowTradeEvent(handleSSE)

  return (
    <div className="flex flex-col h-full relative">
      <PageProgressBar loading={status === null} />
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap px-5 py-4 border-b border-white/[0.06]" data-fm-feature="flow-trade-toolbar" data-fm-region="ticker-search">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
            <TrendingUp size={20} className="text-[color:var(--color-topic)]" /> Flow Trade
          </h1>
          <div className="text-[11px] text-white/35 mt-0.5">paper day-trading workspace</div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {status && (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className={`h-1.5 w-1.5 rounded-full ${
                  !status.online
                    ? 'bg-white/20'
                    : status.feedConnected
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                }`} />
                <span className={
                  !status.online
                    ? 'text-white/30'
                    : status.feedConnected
                    ? 'text-emerald-400/80'
                    : 'text-amber-400/80'
                }>
                  {!status.online
                    ? 'daemon offline'
                    : status.feedConnected
                    ? 'feed connected'
                    : 'feed disconnected'}
                </span>
              </div>
              {status.online && !status.feedConnected && !status.setupRequired && (
                <ReconnectButton onReconnect={handleReconnect} />
              )}
            </div>
          )}
          {status?.online && (
            <>
              <ProviderStatusBadge />
              <KillSwitchButton
                active={killSwitchActive}
                onToggle={setKillSwitchActive}
              />
            </>
          )}
          <button
            onClick={handleRefresh}
            title="Refresh page"
            className="p-1.5 rounded-lg text-white/25 hover:text-white/60 hover:bg-white/[0.06] transition-colors"
          >
            <RefreshCw size={13} />
          </button>
          <HowItWorks
            pageKey="flow-trade"
            title="How Flow Trade works"
            oneLiner="Stock signals, watchlists, and a daily risk report — built for learning, not for execution."
            steps={[
              { icon: List,          title: 'Add to watchlist', body: 'Search for tickers and save them to your watchlist for tracking.' },
              { icon: TrendingUp,    title: 'Read signals',     body: 'Flow AI surfaces buy/sell signals and momentum scores from market data.' },
              { icon: AlertTriangle, title: 'Review risk',      body: 'The risk dashboard flags overweight positions and unusual volatility.' },
              { icon: Check,         title: 'Decide',           body: 'Research decisions with AI help — FlowAgent never executes trades.' },
            ]}
            caveats={[
              'Not financial advice. FlowAgent does not execute trades. Always validate with your broker and a licensed advisor before risking capital.',
              'Signal quality depends on data freshness — check the last-updated timestamp.',
            ]}
          />
        </div>
      </div>

      {/* Stock ticker — always attempts to fetch from Yahoo Finance proxy;
           independent of whether the FlowTrade daemon is online. Returns null
           until at least one quote arrives so it doesn't flash an empty strip. */}
      <StockTicker watchlistSymbols={watchlistSymbols} />

      {/* Body */}
      {status === null ? (
        <div className="flex items-center justify-center flex-1">
          <div className="text-[12px] text-white/25">Connecting…</div>
        </div>
      ) : !status.online ? (
        <OfflineShell message="Flow Trade daemon is offline" icon={WifiOff}>
          <div className="text-[12px] text-white/35 mt-1 max-w-[380px] leading-relaxed">
            The daemon isn&apos;t running. Follow these steps to start it:
          </div>
          <div className="mt-5 text-left max-w-[440px] space-y-4">
            {/* Step 1 */}
            <div className="flex gap-3 items-start">
              <span
                className="flex-shrink-0 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center mt-0.5"
                style={{ background: 'rgba(99,102,241,0.18)', border: '1px solid rgba(99,102,241,0.35)', color: 'rgba(165,180,252,0.9)' }}
              >1</span>
              <div className="flex-1">
                <div className="text-[12px] font-medium text-white/60 mb-0.5">Navigate to the daemon folder</div>
                <CopyableCommand cmd="cd C:\Users\JenoU\Desktop\FlowAgent\daemon" />
              </div>
            </div>
            {/* Connector line */}
            <div className="ml-3 w-px h-3 bg-white/[0.06]" />
            {/* Step 2 */}
            <div className="flex gap-3 items-start">
              <span
                className="flex-shrink-0 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center mt-0.5"
                style={{ background: 'rgba(52,211,153,0.14)', border: '1px solid rgba(52,211,153,0.30)', color: 'rgba(110,231,183,0.9)' }}
              >2</span>
              <div className="flex-1">
                <div className="text-[12px] font-medium text-white/60 mb-0.5">Start the daemon</div>
                <CopyableCommand cmd="npm start" />
              </div>
            </div>
            {/* Connector line */}
            <div className="ml-3 w-px h-3 bg-white/[0.06]" />
            {/* Step 3 */}
            <div className="flex gap-3 items-start">
              <span
                className="flex-shrink-0 w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center mt-0.5"
                style={{ background: 'rgba(139,92,246,0.16)', border: '1px solid rgba(139,92,246,0.32)', color: 'rgba(196,181,253,0.9)' }}
              >3</span>
              <div className="flex-1">
                <div className="text-[12px] font-medium text-white/60 mb-2">Check the connection</div>
                <CheckAgainButton onCheck={refresh} />
              </div>
            </div>
          </div>
        </OfflineShell>
      ) : status.setupRequired ? (
        <OfflineShell message="Alpaca credentials not configured" icon={AlertTriangle}>
          <div className="text-[12px] text-white/30 mt-2 max-w-[360px] leading-relaxed">
            Create <code className="font-mono text-white/50">~/.flowagent/alpaca-paper.json</code> with your Alpaca paper trading API key and secret, then click <strong className="text-white/45">Retry connection</strong>.
          </div>
          <pre className="mt-3 text-left text-[11px] bg-white/[0.04] border border-white/[0.08] rounded-lg px-4 py-3 font-mono text-white/40 leading-relaxed">
{`{
  "key": "PK...",
  "secret": "..."
}`}
          </pre>
          <div className="mt-4">
            <ReconnectButton onReconnect={handleReconnect} label="Retry connection" />
          </div>
        </OfflineShell>
      ) : (
        <div className="flex flex-1 min-h-0">
          {/* Main content — tabbed: Signals | Trendline Analysis */}
          <div className="flex-1 min-w-0 overflow-y-auto p-4">
            <div className="flex items-center gap-1 mb-4 border-b border-white/[0.08]">
              {[
                { id: 'signals',   label: 'Signals' },
                { id: 'trendline', label: 'Trendline Analysis', count: aiIdeas.length + aiApprovalQueue.length },
              ].map(({ id, label, count }) => (
                <button
                  key={id}
                  onClick={() => setMainTab(id)}
                  className={`relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
                    mainTab === id ? 'text-white' : 'text-white/50 hover:text-white/80'
                  }`}
                >
                  {label}
                  {count > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-semibold bg-[color:var(--color-creator)]/20 text-[color:var(--color-creator)]">
                      {count}
                    </span>
                  )}
                  {mainTab === id && (
                    <span className="absolute bottom-[-1px] left-0 right-0 h-0.5 rounded-t-sm bg-[color:var(--color-creator)]" />
                  )}
                </button>
              ))}
            </div>

            {/* Signals tab — kept mounted (hidden) so its feed state survives tab switches */}
            <div className={mainTab === 'signals' ? '' : 'hidden'}>
              <SignalFeed isBlocked={isBlocked} refreshTick={refreshTick} watchlistSymbols={watchlistSymbols} />
            </div>

            {/* Trendline Analysis tab — AI idea cards (paginated) */}
            <div className={mainTab === 'trendline' ? '' : 'hidden'}>
              {trendlineCards.length > 0 ? (
                <>
                  <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                    {trendPageCards.map(({ key, idea, mode }) => (
                      <TAIdeaCard key={key} idea={idea} mode={mode} />
                    ))}
                  </div>
                  {trendPageCount > 1 && (
                    <Pagination
                      page={trendSafePage}
                      pageCount={trendPageCount}
                      total={trendlineCards.length}
                      pageSize={TREND_PAGE_SIZE}
                      onChange={setTrendPage}
                    />
                  )}
                </>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-center gap-5 px-6">
                  <div
                    className="flex h-14 w-14 items-center justify-center rounded-2xl"
                    style={{ background: 'radial-gradient(circle, rgba(139,92,246,0.15) 0%, rgba(139,92,246,0.04) 70%)', border: '1px solid rgba(139,92,246,0.22)' }}
                  >
                    <Bot size={22} className="text-violet-400/70" />
                  </div>
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="text-[15px] font-semibold text-white/70">
                      {aiSettings.mode === 'off' ? 'AI agent is off' : 'Waiting for the first scan…'}
                    </div>
                    <div className="text-[12px] text-white/40 max-w-[300px] leading-relaxed">
                      {aiSettings.mode === 'off'
                        ? 'Switch to Analyst, Approval-gated, or Autopilot in the AI tab to start receiving trendline reads.'
                        : 'The agent scans your watchlist on each candle close and posts SMC / trendline analyses here. Results appear within the first scan interval.'}
                    </div>
                  </div>
                  {aiSettings.mode === 'off' ? (
                    <div className="flex flex-col items-center gap-2">
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-white/25">Available modes</div>
                      <div className="flex flex-wrap justify-center gap-2">
                        {[
                          { label: 'Analyst', desc: 'Read-only ideas' },
                          { label: 'Approval-gated', desc: 'You approve each trade' },
                          { label: 'Autopilot', desc: 'Fully autonomous' },
                        ].map(({ label, desc }) => (
                          <div key={label} className="flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg border border-white/[0.08] bg-white/[0.03]">
                            <span className="text-[11px] font-medium text-white/60">{label}</span>
                            <span className="text-[10px] text-white/30">{desc}</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-white/30 mt-1">Open the <span className="text-white/50 font-medium">AI</span> tab in the right panel to activate.</p>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-violet-500/20 bg-violet-500/[0.06]">
                      <div className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse" />
                      <span className="text-[11px] text-violet-300/70">Agent active · mode: <span className="font-medium capitalize">{aiSettings.mode}</span></span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right panel — Risk + Watchlist tabs (Insights-card look) */}
          <div className="flex w-80 flex-shrink-0 flex-col border-l border-[rgba(255,255,255,0.08)] bg-[rgba(255,255,255,0.02)]">
            <div className="flex shrink-0 border-b border-[rgba(255,255,255,0.08)]" style={{ background: 'rgba(255,255,255,0.03)' }}>
              {[
                { id: 'risk', label: 'Risk', icon: BarChart2 },
                { id: 'watchlist', label: 'Watchlist', icon: List, count: watchlistSymbols?.size ?? 0 },
                { id: 'ai', label: 'AI', icon: Bot },
              ].map(({ id, label, icon: Icon, count }) => (
                <button
                  key={id}
                  onClick={() => setRightTab(id)}
                  className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-3 py-3 text-sm font-medium transition-colors ${
                    rightTab === id
                      ? 'border-[color:var(--color-creator)] text-white'
                      : 'border-transparent text-[rgba(255,255,255,0.55)] hover:text-white'
                  }`}
                >
                  <Icon size={14} />
                  {label}
                  {count > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[10px] font-semibold bg-[color:var(--color-creator)]/20 text-[color:var(--color-creator)]">
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className={rightTab === 'risk' ? '' : 'hidden'}>
                <RiskDashboard refreshTick={refreshTick} />
              </div>
              <div className={rightTab === 'watchlist' ? 'h-full' : 'hidden'}>
                <WatchlistPanel onWatchlistChange={handleWatchlistChange} />
              </div>
              <div className={rightTab === 'ai' ? 'h-full' : 'hidden'}>
                <FlowTradeAISettings />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// Wrap with the SSE provider so the entire page shares one connection.
const _FlowTradeInner = FlowTrade
export default function FlowTradeWithSSE(props) {
  return (
    <FlowTradeSSEProvider>
      <_FlowTradeInner {...props} />
    </FlowTradeSSEProvider>
  )
}
