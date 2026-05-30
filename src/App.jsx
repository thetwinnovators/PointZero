import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { mark } from './lib/perf.js'
import LeftRail from './components/layout/LeftRail.jsx'
import TopBar from './components/layout/TopBar.jsx'
import ConfirmProvider from './components/ui/ConfirmProvider.jsx'
import { ApprovalDialogProvider } from './components/ui/ApprovalDialog.jsx'
import BackToTop from './components/ui/BackToTop.jsx'
// Heavy components — lazy-loaded so they don't add to the main bundle parse cost.
// QuickChatLauncher pulls in voice/TTS/MCP code; FlowCreatePanel pulls in media libs.
const QuickChatLauncher = lazy(() => import('./components/flow/QuickChatLauncher.jsx'))
const FlowCreatePanel   = lazy(() => import('./components/create/FlowCreatePanel.jsx'))
import { resumeInterruptedJobs } from './lib/mediaGeneration.js'
import { loadConnectionsFromServer } from './lib/connectionsSync.js'
import { seedSystemWorkflowsToDaemon } from './views/workflows/workflowSeed.js'
import RouteLoadingBar from './components/ui/RouteLoadingBar.jsx'
import RouteErrorBoundary from './components/RouteErrorBoundary.jsx'
import PageTransition from './components/layout/PageTransition.jsx'
import RouteSuspenseFallback from './components/layout/RouteSuspenseFallback.jsx'
import DaemonOfflineBanner from './components/layout/DaemonOfflineBanner.jsx'
import CanvasBackdrop from './components/layout/CanvasBackdrop.jsx'
import { DaemonStatusProvider } from './context/DaemonStatusContext.jsx'
import { RouteContextProvider } from './context/RouteContextProvider.jsx'
import { useStore, useStoreSelector } from './store/useStore.js'
import { useIngestionWorker } from './flow-ai/hooks/useIngestionWorker.js'
import { useMemoryIndex } from './memory-index/useMemoryIndex.js'
import { localMCPStorage } from './mcp/storage/localMCPStorage.js'
import { startPolling, stopPolling, isPolling } from './mcp/services/telegramPollingService.js'
import { processTelegramCommand } from './mcp/services/telegramBotResponder.js'
import ToastContainer from './notifications/ToastContainer.jsx'
import AutoFixToast from './components/diagnostics/AutoFixToast.jsx'
import { initAutoFixWatcher } from './diagnostics/autoFixWatcher.js'
import useWakeWord from './lib/voice/useWakeWord.js'
import { WAKE_WORD_CONFIG } from './lib/voice/wakeWordConfig.js'
import { warmupOllama } from './lib/llm/ollama.js'

// ─── Lazy route chunks ────────────────────────────────────────────────────────
// Each view is fetched on first visit and cached for the session. This splits
// the 815 KB monolith into ~18 separate on-demand chunks, dramatically
// reducing initial JS parse time and deferring bytes the user may never need.
const Discover               = lazy(() => import('./views/Discover.jsx'))
const Search                 = lazy(() => import('./views/Search.jsx'))
const Topics                 = lazy(() => import('./views/Topics.jsx'))
const Topic                  = lazy(() => import('./views/Topic.jsx'))
const FlowAgent                = lazy(() => import('./views/FlowAgent.jsx'))
const Education              = lazy(() => import('./views/Education.jsx'))
const Memory                 = lazy(() => import('./views/Memory.jsx'))
const Documents              = lazy(() => import('./views/Documents.jsx'))
const Document               = lazy(() => import('./views/Document.jsx'))
const Chat                   = lazy(() => import('./views/Chat.jsx'))
const Signals                = lazy(() => import('./views/Signals.jsx'))
const MCPIntegrationsPage    = lazy(() => import('./mcp/pages/MCPIntegrationsPage.jsx'))
const MCPIntegrationDetailPage = lazy(() => import('./mcp/pages/MCPIntegrationDetailPage.jsx'))
const MCPToolCatalogPage     = lazy(() => import('./mcp/pages/MCPToolCatalogPage.jsx'))
const MCPExecutionLogPage    = lazy(() => import('./mcp/pages/MCPExecutionLogPage.jsx'))
const MCPToolDetailPage      = lazy(() => import('./mcp/pages/MCPToolDetailPage.jsx'))
const MCPUseCasesPage        = lazy(() => import('./mcp/pages/MCPUseCasesPage.jsx'))
const CodeAcademy            = lazy(() => import('./views/CodeAcademy.jsx'))
const VentureFlow            = lazy(() => import('./views/VentureFlow.jsx'))
const VentureFlowDetail      = lazy(() => import('./views/VentureFlowDetail.jsx'))
const VentureFlowPrint       = lazy(() => import('./views/VentureFlowPrint.jsx'))
const Workflows              = lazy(() => import('./views/Workflows.jsx'))
const ContentDrafts          = lazy(() => import('./views/ContentDrafts.jsx'))
const OperatorWorkspace      = lazy(() => import('./views/OperatorWorkspace.jsx'))
const OperatorShell          = lazy(() => import('./views/OperatorShell.jsx'))
const FlowTrade              = lazy(() => import('./views/FlowTrade.jsx'))
const GlobeView              = lazy(() => import('./views/GlobeView.jsx'))
const TerminalControlView    = lazy(() => import('./views/TerminalControlView.jsx'))
const OperatorSettings       = lazy(() => import('./views/OperatorSettings.jsx'))
const FlowCreatePage         = lazy(() => import('./views/FlowCreate.jsx'))
const SystemPanelPage        = lazy(() => import('./views/SystemPanel.jsx'))
const SitemapPage            = lazy(() => import('./views/Sitemap.jsx'))
const Alerts                 = lazy(() => import('./views/Alerts.jsx'))
const FlowTask               = lazy(() => import('./views/FlowTask.jsx'))
const SmartPastePopover      = lazy(() => import('./components/smart-paste/SmartPastePopover.jsx'))

// Money Flow
const MoneyFlowPlanWeek  = lazy(() => import('./views/moneyFlow/MoneyFlowPlanWeek.jsx'))
const MoneyTransactionsLanding = lazy(() => import('./views/moneyFlow/MoneyTransactionsLanding.jsx'))
const Money401kLanding   = lazy(() => import('./views/moneyFlow/Money401kLanding.jsx'))
const MoneyDebtLanding   = lazy(() => import('./views/moneyFlow/MoneyDebtLanding.jsx'))
const MoneyFlowSettings  = lazy(() => import('./views/moneyFlow/MoneyFlowSettings.jsx'))
const MoneyFlowOnboardingV2 = lazy(() => import('./views/moneyFlow/MoneyFlowOnboardingV2.jsx'))
const MoneyBudgetLanding   = lazy(() => import('./views/moneyFlow/MoneyBudgetLanding.jsx'))
const MoneyExpensesLanding = lazy(() => import('./views/moneyFlow/MoneyExpensesLanding.jsx'))
const MoneyCalendarLanding = lazy(() => import('./views/moneyFlow/MoneyCalendarLanding.jsx'))
const MoneyInvestLanding   = lazy(() => import('./views/moneyFlow/MoneyInvestLanding.jsx'))
const MoneyPropertyLanding = lazy(() => import('./views/moneyFlow/MoneyPropertyLanding.jsx'))
const MoneyFlowNotFound    = lazy(() => import('./views/moneyFlow/MoneyFlowNotFound.jsx'))
const MoneyOverview    = lazy(() => import('./views/money/MoneyOverview.jsx'))
const FlowCash         = lazy(() => import('./views/money/cash/FlowCash.jsx'))
const CashTransactions = lazy(() => import('./views/money/cash/CashTransactions.jsx'))
const CashBudgets      = lazy(() => import('./views/money/cash/CashBudgets.jsx'))
const CashSubscriptions= lazy(() => import('./views/money/cash/CashSubscriptions.jsx'))
const CashGoals        = lazy(() => import('./views/money/cash/CashGoals.jsx'))
const CashAccounts     = lazy(() => import('./views/money/cash/CashAccounts.jsx'))
const FlowInvest       = lazy(() => import('./views/money/invest/FlowInvest.jsx'))
const InvestAccounts   = lazy(() => import('./views/money/invest/InvestAccounts.jsx'))
const InvestAllocation = lazy(() => import('./views/money/invest/InvestAllocation.jsx'))
const InvestConcepts   = lazy(() => import('./views/money/invest/InvestConcepts.jsx'))
const InvestCalculators= lazy(() => import('./views/money/invest/InvestCalculators.jsx'))
const InvestEarnings   = lazy(() => import('./views/money/invest/InvestEarnings.jsx'))
const Flow401k         = lazy(() => import('./views/money/invest/k401/Flow401k.jsx'))
const K401Profile      = lazy(() => import('./views/money/invest/k401/K401Profile.jsx'))
const K401Calculators  = lazy(() => import('./views/money/invest/k401/K401Calculators.jsx'))
const K401Strategies   = lazy(() => import('./views/money/invest/k401/K401Strategies.jsx'))
const K401YearEnd      = lazy(() => import('./views/money/invest/k401/K401YearEnd.jsx'))
const FlowPlan         = lazy(() => import('./views/money/plan/FlowPlan.jsx'))
const PlanGoals        = lazy(() => import('./views/money/plan/PlanGoals.jsx'))
const PlanScenarios    = lazy(() => import('./views/money/plan/PlanScenarios.jsx'))
const MoneyGoalsLanding  = lazy(() => import('./views/moneyFlow/MoneyGoalsLanding.jsx'))
const MoneyGoalDetail    = lazy(() => import('./views/moneyFlow/MoneyGoalDetail.jsx'))
const GoalPlannerWizard  = lazy(() => import('./views/moneyFlow/GoalPlannerWizard.jsx'))
const MasterPlanView     = lazy(() => import('./views/moneyFlow/MasterPlanView.jsx'))
const PlanHistoryView    = lazy(() => import('./views/moneyFlow/PlanHistoryView.jsx'))
const MonthlyCheckIn     = lazy(() => import('./views/moneyFlow/MonthlyCheckIn.jsx'))
const PlanTimeline     = lazy(() => import('./views/money/plan/PlanTimeline.jsx'))
const PlanFrameworks   = lazy(() => import('./views/money/plan/PlanFrameworks.jsx'))
const FlowTax          = lazy(() => import('./views/money/tax/FlowTax.jsx'))
const TaxCurrentYear   = lazy(() => import('./views/money/tax/TaxCurrentYear.jsx'))
const TaxOpportunities = lazy(() => import('./views/money/tax/TaxOpportunities.jsx'))
const TaxYearEnd       = lazy(() => import('./views/money/tax/TaxYearEnd.jsx'))
const TaxHistory       = lazy(() => import('./views/money/tax/TaxHistory.jsx'))
const TaxConcepts      = lazy(() => import('./views/money/tax/TaxConcepts.jsx'))
const FlowProperty     = lazy(() => import('./views/money/property/FlowProperty.jsx'))

// ─── Scroll restoration ───────────────────────────────────────────────────────
// Scrolls the main content panel to the top on every route change so the user
// always starts at the top when navigating to a new page.
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    mark('route.enter')
    document.querySelector('main')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

// ─── Routes ───────────────────────────────────────────────────────────────────
// Suspense wraps the route tree so the loading bar shows whenever a lazy chunk
// is being fetched (first visit to any page). The shell (LeftRail, TopBar)
// renders immediately — only the content area shows the fallback.
const WORKSPACE_ROUTES    = ['/flow-trade', '/globe']
// Pages that manage their own render loop — skip the fade transition entirely.
const NO_TRANSITION_ROUTES = ['/', '/flow']

function AnimatedRoutes({ isWorkspace }) {
  const location = useLocation()
  const noTransition = NO_TRANSITION_ROUTES.includes(location.pathname)
  return (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <ScrollToTop />
      <RouteErrorBoundary resetKey={location.pathname}>
      <PageTransition className={isWorkspace ? 'h-full' : ''} noTransition={noTransition}>
        <Routes>
          <Route path="/"                              element={<FlowAgent />} />
          <Route path="/flow"                          element={<FlowAgent />} />
          <Route path="/discover"                      element={<Discover />} />
          <Route path="/signals"                       element={<Signals />} />
          <Route path="/workflows"                     element={<Workflows />} />
          <Route path="/content-drafts"                element={<ContentDrafts />} />
          <Route path="/venture-flow"                  element={<VentureFlow />} />
          <Route path="/venture-flow/:id"              element={<VentureFlowDetail />} />
          <Route path="/venture-flow/:id/print/sprint"    element={<VentureFlowPrint type="sprint" />} />
          <Route path="/venture-flow/:id/print/user-test" element={<VentureFlowPrint type="user-test" />} />
          <Route path="/venture-flow/:id/print/prd"       element={<VentureFlowPrint type="prd" />} />
          <Route path="/venture-scope"                 element={<Navigate to="/venture-flow" replace />} />
          <Route path="/search"                        element={<Search />} />
          <Route path="/topics"                        element={<Topics />} />
          <Route path="/topic/:slug"                   element={<Topic />} />
          <Route path="/documents"                     element={<Documents />} />
          <Route path="/documents/:id"                 element={<Document />} />
          <Route path="/chat"                          element={<Chat />} />
          <Route path="/chat/:id"                      element={<Chat />} />
          <Route path="/education"                     element={<Education />} />
          <Route path="/code-academy"                  element={<CodeAcademy />} />
          <Route path="/briefs"                        element={<Alerts defaultTab="briefs" />} />
          <Route path="/operator" element={<OperatorShell />}>
            <Route index element={<Navigate to="terminal" replace />} />
            <Route path="terminal" element={<TerminalControlView />} />
            <Route path="settings" element={<OperatorSettings />} />
          </Route>
          <Route path="/flow-trade"                    element={<FlowTrade />} />
          <Route path="/globe"                         element={<GlobeView />} />
          <Route path="/memory"                        element={<Memory />} />
          <Route path="/connections"                   element={<MCPIntegrationsPage />} />
          <Route path="/connections/tools"             element={<MCPToolCatalogPage />} />
          <Route path="/connections/tools/:toolId"     element={<MCPToolDetailPage />} />
          <Route path="/connections/log"               element={<MCPExecutionLogPage />} />
          <Route path="/connections/use-cases"         element={<MCPUseCasesPage />} />
          <Route path="/connections/:id"               element={<MCPIntegrationDetailPage />} />
          <Route path="/create"                        element={<FlowCreatePage />} />
          <Route path="/system"                        element={<SystemPanelPage />} />
          <Route path="/sitemap"                       element={<SitemapPage />} />
          <Route path="/alerts"                        element={<Alerts />} />
          <Route path="/flowtask"                      element={<FlowTask />} />

          {/* ── Money Flow ── */}
          <Route path="/money"                         element={<Navigate to="/money-flow" replace />} />
          <Route path="/money-flow"                    element={<MoneyOverview />} />
          <Route path="/money-flow/401k"                    element={<Money401kLanding />} />
          <Route path="/money-flow/401k/calculators"        element={<K401Calculators />} />
          <Route path="/money-flow/transactions"         element={<MoneyTransactionsLanding />} />
          <Route path="/money-flow/debt"               element={<MoneyDebtLanding />} />
          <Route path="/money-flow/goals"              element={<MoneyGoalsLanding />} />
          <Route path="/money-flow/goals/new"          element={<GoalPlannerWizard />} />
          <Route path="/money-flow/goals/:id"          element={<MoneyGoalDetail />} />
          <Route path="/money-flow/plan/history"       element={<PlanHistoryView />} />
          <Route path="/money-flow/plan"               element={<MasterPlanView />} />
          <Route path="/money-flow/checkin"            element={<MonthlyCheckIn />} />
          <Route path="/money-flow/plan-week"          element={<MoneyFlowPlanWeek />} />
          <Route path="/money-flow/settings"           element={<MoneyFlowSettings />} />
          <Route path="/money-flow/onboarding"         element={<MoneyFlowOnboardingV2 />} />
          <Route path="/money-flow/onboarding/:step"   element={<MoneyFlowOnboardingV2 />} />
          <Route path="/money-flow/budget"             element={<MoneyBudgetLanding />} />
          <Route path="/money-flow/expenses"           element={<MoneyExpensesLanding />} />
          <Route path="/money-flow/calendar"           element={<MoneyCalendarLanding />} />
          <Route path="/money-flow/invest"             element={<MoneyInvestLanding />} />
          <Route path="/money-flow/property"           element={<MoneyPropertyLanding />} />
          <Route path="/money-flow/*"                  element={<MoneyFlowNotFound />} />
          <Route path="/money/cash"                    element={<FlowCash />} />
          <Route path="/money/cash/transactions"       element={<CashTransactions />} />
          <Route path="/money/cash/budgets"            element={<CashBudgets />} />
          <Route path="/money/cash/subscriptions"      element={<CashSubscriptions />} />
          <Route path="/money/cash/goals"              element={<CashGoals />} />
          <Route path="/money/cash/accounts"           element={<CashAccounts />} />
          <Route path="/money/invest"                  element={<FlowInvest />} />
          <Route path="/money/invest/accounts"         element={<InvestAccounts />} />
          <Route path="/money/invest/allocation"       element={<InvestAllocation />} />
          <Route path="/money/invest/concepts"         element={<InvestConcepts />} />
          <Route path="/money/invest/calculators"      element={<InvestCalculators />} />
          <Route path="/money/invest/earnings"         element={<InvestEarnings />} />
          <Route path="/money/invest/401k"             element={<Flow401k />} />
          <Route path="/money/invest/401k/profile"     element={<K401Profile />} />
          <Route path="/money/invest/401k/calc"        element={<K401Calculators />} />
          <Route path="/money/invest/401k/strategies"  element={<K401Strategies />} />
          <Route path="/money/invest/401k/year-end"    element={<K401YearEnd />} />
          <Route path="/money/plan"                    element={<FlowPlan />} />
          <Route path="/money/plan/goals"              element={<PlanGoals />} />
          <Route path="/money/plan/scenarios"          element={<PlanScenarios />} />
          <Route path="/money/plan/timeline"           element={<PlanTimeline />} />
          <Route path="/money/plan/frameworks"         element={<PlanFrameworks />} />
          <Route path="/money/tax"                     element={<FlowTax />} />
          <Route path="/money/tax/current"             element={<TaxCurrentYear />} />
          <Route path="/money/tax/opportunities"       element={<TaxOpportunities />} />
          <Route path="/money/tax/year-end"            element={<TaxYearEnd />} />
          <Route path="/money/tax/history"             element={<TaxHistory />} />
          <Route path="/money/tax/concepts"            element={<TaxConcepts />} />
          <Route path="/money/property"                element={<FlowProperty />} />
        </Routes>
      </PageTransition>
      </RouteErrorBoundary>
    </Suspense>
  )
}

// ─── Background workers ───────────────────────────────────────────────────────

// Keeps the Telegram bot polling alive for the whole session regardless of
// which page is open. Retries after the connections-sync completes so it isn't
// blocked by a race between the idle-callback mount and loadConnectionsFromServer.
function TelegramPollingWorker() {
  useEffect(() => {
    let retryTimer = null

    function tryStart() {
      if (isPolling()) return  // already up
      const integration = localMCPStorage.getIntegration('integ_telegram')
      const token  = integration?.config?.['token']  ?? ''
      const chatId = integration?.config?.['chatId'] ?? ''
      if (!token || !chatId || integration?.status !== 'connected') return

      startPolling(token, chatId, async (text, fromName, incomingChatId) => {
        localMCPStorage.saveTelegramMessage({
          id: `tcm_in_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          chatId: incomingChatId,
          messageText: `${fromName}: ${text}`,
          receivedAt: new Date().toISOString(),
          status: 'received',
        })
        window.dispatchEvent(new CustomEvent('fm-telegram-inbound'))

        const reply = await processTelegramCommand(text, fromName, incomingChatId)

        // Only log outbound when there's actual text (async tasks return '' or null)
        if (reply) {
          localMCPStorage.saveTelegramMessage({
            id: `tcm_out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            chatId: incomingChatId,
            messageText: `FlowAgent AI: ${reply.replace(/<[^>]+>/g, '')}`,
            receivedAt: new Date().toISOString(),
            status: 'processed',
          })
          window.dispatchEvent(new CustomEvent('fm-telegram-inbound'))
        }

        return reply ?? ''
      })
    }

    // First attempt: credentials may already be in localStorage
    tryStart()
    // Retry after 3 s to catch the window where loadConnectionsFromServer()
    // hasn't finished writing credentials to localStorage yet
    retryTimer = setTimeout(tryStart, 3000)

    return () => {
      clearTimeout(retryTimer)
      stopPolling()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return null
}

function IngestionWorker() {
  const documents       = useStoreSelector(s => s.documents)
  const documentContents = useStoreSelector(s => s.documentContents)
  const manualContent   = useStoreSelector(s => s.manualContent)
  useIngestionWorker(documents, documentContents, manualContent)
  return null
}

function MemoryIndexUpdater() {
  useMemoryIndex()
  return null
}

// Mounts the wake-word listener at app root so it stays alive even when
// QuickChatLauncher is closed. Listens for fm-wake-word-toggle events so
// the gear toggle inside QuickChatLauncher can restart the hook with the
// new enabled value.
function WakeWordListener() {
  const [enabled, setEnabled] = useState(WAKE_WORD_CONFIG.enabled)
  const [word,    setWord]    = useState(WAKE_WORD_CONFIG.word)
  useEffect(() => {
    const onToggle = (e) => setEnabled(Boolean(e.detail))
    const onPhrase = (e) => setWord(String(e.detail || 'FlowAgent'))
    window.addEventListener('fm-wake-word-toggle', onToggle)
    window.addEventListener('fm-wake-word-phrase', onPhrase)
    return () => {
      window.removeEventListener('fm-wake-word-toggle', onToggle)
      window.removeEventListener('fm-wake-word-phrase', onPhrase)
    }
  }, [])
  useWakeWord({ enabled, word })
  return null
}

// requestIdleCallback polyfill — Safari doesn't support rIC; fall back to a
// short setTimeout so workers still mount soon but after the first paint.
const rIC = typeof window !== 'undefined' && window.requestIdleCallback
  ? (cb) => window.requestIdleCallback(cb, { timeout: 2000 })
  : (cb) => setTimeout(cb, 200)
const cIC = typeof window !== 'undefined' && window.cancelIdleCallback
  ? (id) => window.cancelIdleCallback(id)
  : (id) => clearTimeout(id)

// Defers background workers until the browser is idle after the first paint
// so they don't compete with the critical rendering path on startup.
function DeferredWorkers() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const id = rIC(() => setReady(true))
    return () => cIC(id)
  }, [])
  if (!ready) return null
  return (
    <>
      <TelegramPollingWorker />
      <IngestionWorker />
      <MemoryIndexUpdater />
    </>
  )
}

// ─── App root ─────────────────────────────────────────────────────────────────

function AppShell() {
  const location = useLocation()
  const mainRef = useRef(null)
  const isWorkspace = WORKSPACE_ROUTES.includes(location.pathname)

  // Flow Create panel
  const [createOpen, setCreateOpen] = useState(false)
  const [createTab,  setCreateTab ] = useState('image')
  const [focusJob,   setFocusJob  ] = useState(null)
  const [pasteText,  setPasteText ] = useState(null)

  // Load API keys from ~/.flowagent/connections.json on startup so they survive
  // browser localStorage clears. Runs once; populates all config singletons.
  useEffect(() => {
    loadConnectionsFromServer()
    seedSystemWorkflowsToDaemon().catch(() => {})
    warmupOllama()  // fire-and-forget: loads model into RAM before first chat
  }, [])

  // Resume any interrupted video polling jobs from a previous session
  useEffect(() => { resumeInterruptedJobs() }, [])

  function toggleCreate() { setCreateOpen(v => !v) }

  // Listen for programmatic open requests from chat commands / cards
  useEffect(() => {
    function onFlowCreateOpen(e) {
      setCreateOpen(true)
      if (e.detail?.tab) setCreateTab(e.detail.tab)
      if (e.detail?.jobId) {
        setFocusJob({ id: e.detail.jobId, tab: e.detail.tab ?? 'image', nonce: Date.now() })
      }
    }
    window.addEventListener('flow-create:open', onFlowCreateOpen)
    return () => window.removeEventListener('flow-create:open', onFlowCreateOpen)
  }, [])

  // Smart Paste — global listener, shows popover for substantive pastes
  useEffect(() => {
    function onPaste(e) {
      const text = (e.clipboardData?.getData('text/plain') ?? '').trim()
      if (!text) return
      // Skip trivial pastes: short text that isn't a URL or ticker
      const isUrl    = /https?:\/\/\S+/.test(text)
      const isTicker = /^\$?[A-Z]{1,5}$/.test(text)
      if (!isUrl && !isTicker && text.length < 20) return
      setPasteText(text)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  return (
    <>
      <CanvasBackdrop />
      <div className="flex h-full">
        <LeftRail />
        <div className="flex flex-col flex-1 min-w-0">
          <TopBar />
          <DaemonOfflineBanner />
          <main
            ref={mainRef}
            className={`flex-1 m-3 mt-3 ${isWorkspace ? 'overflow-hidden' : 'overflow-auto'}`}
          >
            <div className={`glass-panel overflow-clip ${isWorkspace ? 'h-full' : 'min-h-full'}`}>
              <AnimatedRoutes isWorkspace={isWorkspace} />
            </div>
          </main>
          <footer
            className="flex-shrink-0 flex flex-col gap-2 px-6 py-4 select-none overflow-hidden"
            style={{
              borderTop: '1px solid rgba(255,255,255,0.18)',
              background: 'rgba(12,6,24,0.88)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
            }}
          >
            {/* Top row: logo + copyright + slogan */}
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 flex-shrink-0">
                <img src="/favicon.svg" alt="FlowAgent logo" className="w-6 h-6 flex-shrink-0" />
                <span className="text-[14px] font-semibold tracking-tight text-[color:var(--color-text-primary)]">FlowAgent</span>
                <span className="text-[10px] font-mono text-[color:var(--color-text-tertiary)]">v1</span>
              </div>
              <span className="flex-shrink-0 w-px h-3.5" style={{ background: 'rgba(255,255,255,0.15)' }} />
              <span className="text-[11px] flex-shrink-0" style={{ color: 'rgba(255,255,255,0.55)' }}>© 2026 The Twinnovators</span>
              <span className="flex-shrink-0 w-px h-3.5" style={{ background: 'rgba(255,255,255,0.15)' }} />
              <span className="text-[11px] font-light italic hidden md:block flex-shrink-0" style={{ color: 'rgba(255,255,255,0.80)' }}>"Think deeper. Move faster. Stay ahead."</span>
            </div>
            {/* Bottom row: privacy pills */}
            <div className="flex items-center gap-1.5">
              {['Local-first', 'Private by design', 'No cloud required'].map(label => (
                <span
                  key={label}
                  className="text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded-full"
                  style={{ color: 'rgba(255,255,255,0.45)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  {label}
                </span>
              ))}
            </div>
          </footer>
        </div>
      </div>
      <BackToTop scrollRef={mainRef} />
      {!isWorkspace && !location.pathname.startsWith('/chat') && (
        <Suspense fallback={null}><QuickChatLauncher /></Suspense>
      )}
      {createOpen && (
        <Suspense fallback={null}>
          <FlowCreatePanel
            open={createOpen}
            onClose={() => setCreateOpen(false)}
            tab={createTab}
            onTabChange={setCreateTab}
            focusJob={focusJob}
          />
        </Suspense>
      )}
      {pasteText && (
        <Suspense fallback={null}>
          <SmartPastePopover text={pasteText} onClose={() => setPasteText(null)} />
        </Suspense>
      )}
    </>
  )
}

export default function App() {
  useEffect(() => { initAutoFixWatcher() }, [])
  return (
    <BrowserRouter>
      <DaemonStatusProvider>
        <ConfirmProvider>
          <ApprovalDialogProvider>
            <WakeWordListener />
            <DeferredWorkers />
            <RouteContextProvider>
              <AppShell />
              <ToastContainer />
              <AutoFixToast />
            </RouteContextProvider>
          </ApprovalDialogProvider>
        </ConfirmProvider>
      </DaemonStatusProvider>
    </BrowserRouter>
  )
}
