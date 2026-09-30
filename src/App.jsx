import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getChatPanelState, subscribeChatPanel } from './lib/chatPanelState.js'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { mark } from './lib/perf.js'
import LeftRail from './components/layout/LeftRail.jsx'
import TopBar from './components/layout/TopBar.jsx'
import ConfirmProvider from './components/ui/ConfirmProvider.jsx'
import { ApprovalDialogProvider } from './components/ui/ApprovalDialog.jsx'
import BackToTop from './components/ui/BackToTop.jsx'
import ShareDialog from './components/share/ShareDialog.jsx'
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
import { useStore, useStoreSelector, isDaemonKnowledgeActive } from './store/useStore.js'
import { showToast } from './notifications/toastStore.js'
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
import { initModelSelection } from './lib/flowAI/modelSelector.js'
import { glowRoute } from './lib/flowAI/glow.js'

// ─── Lazy route chunks ────────────────────────────────────────────────────────
// Each view is fetched on first visit and cached for the session. This splits
// the 815 KB monolith into ~18 separate on-demand chunks, dramatically
// reducing initial JS parse time and deferring bytes the user may never need.
const Search                 = lazy(() => import('./views/Search.jsx'))
const Topics                 = lazy(() => import('./views/Topics.jsx'))
const Topic                  = lazy(() => import('./views/Topic.jsx'))
const FlowAgent                = lazy(() => import('./views/FlowAgent.jsx'))
const Education              = lazy(() => import('./views/Education.jsx'))
const Memory                 = lazy(() => import('./views/Memory.jsx'))
const MemoryCenter           = lazy(() => import('./views/MemoryCenter.jsx'))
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
const FlowCodeBuild          = lazy(() => import('./flow-code-build/BuildPage.jsx'))
const VentureFlow            = lazy(() => import('./views/VentureFlow.jsx'))
const TokenFlow              = lazy(() => import('./views/TokenFlow.jsx'))
const VentureFlowDetail      = lazy(() => import('./views/VentureFlowDetail.jsx'))
const VentureFlowPrint       = lazy(() => import('./views/VentureFlowPrint.jsx'))
const PoschiErrorChecklist   = lazy(() => import('./poschi/ErrorChecklistPage.tsx'))
const PoschiReports          = lazy(() => import('./poschi/PoschiReportsPage.tsx'))
const DataFlow               = lazy(() => import('./data-flow/DataFlowPage.tsx'))
const FlowReports            = lazy(() => import('./flow-reports/FlowReportsPage.tsx'))
const FlowReportProject      = lazy(() => import('./flow-reports/FlowReportProjectPage.tsx'))
const Workflows              = lazy(() => import('./views/Workflows.jsx'))
const ContentDrafts          = lazy(() => import('./views/ContentDrafts.jsx'))
const OperatorWorkspace      = lazy(() => import('./views/OperatorWorkspace.jsx'))
const OperatorShell          = lazy(() => import('./views/OperatorShell.jsx'))
const FlowTradeV2            = lazy(() => import('./views/FlowTradeV2.jsx'))
const GlobeView              = lazy(() => import('./views/GlobeView.jsx'))
const TerminalControlView    = lazy(() => import('./views/TerminalControlView.jsx'))
const OperatorSettings       = lazy(() => import('./views/OperatorSettings.jsx'))
const FlowCreatePage         = lazy(() => import('./views/FlowCreate.jsx'))
const SystemPanelPage        = lazy(() => import('./views/SystemPanel.jsx'))
const AgentWatchPage         = lazy(() => import('./agent-watch/landscape/AgentWatchLandscape.jsx'))
const SitemapPage            = lazy(() => import('./views/Sitemap.jsx'))
const Alerts                 = lazy(() => import('./views/Alerts.jsx'))
const FlowTask               = lazy(() => import('./views/FlowTask.jsx'))
const SmartPastePopover      = lazy(() => import('./components/smart-paste/SmartPastePopover.jsx'))

// Money Flow
// Money Flow V1 views removed in the V1→V2 cutover — V2 (src/views/moneyFlow/v2/*) is canonical.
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
const PlanTimeline     = lazy(() => import('./views/money/plan/PlanTimeline.jsx'))
const PlanFrameworks   = lazy(() => import('./views/money/plan/PlanFrameworks.jsx'))
const FlowTax          = lazy(() => import('./views/money/tax/FlowTax.jsx'))
const TaxCurrentYear   = lazy(() => import('./views/money/tax/TaxCurrentYear.jsx'))
const TaxOpportunities = lazy(() => import('./views/money/tax/TaxOpportunities.jsx'))
const TaxYearEnd       = lazy(() => import('./views/money/tax/TaxYearEnd.jsx'))
const TaxHistory       = lazy(() => import('./views/money/tax/TaxHistory.jsx'))
const TaxConcepts      = lazy(() => import('./views/money/tax/TaxConcepts.jsx'))
const FlowProperty     = lazy(() => import('./views/money/property/FlowProperty.jsx'))
const MoneyV2Foundation = lazy(() => import('./views/moneyFlow/v2/FoundationDemo.jsx'))
const MoneyDashboardV2 = lazy(() => import('./views/moneyFlow/v2/MoneyDashboardV2.jsx'))
const MoneyShell        = lazy(() => import('./views/moneyFlow/v2/MoneyShell.jsx'))
const MoneyAccounts     = lazy(() => import('./views/moneyFlow/v2/MoneyAccounts.jsx'))
const MoneyTransactionsV2 = lazy(() => import('./views/moneyFlow/v2/MoneyTransactions.jsx'))
const MoneyExpensesV2   = lazy(() => import('./views/moneyFlow/v2/MoneyExpenses.jsx'))
const MoneyPayrollV2    = lazy(() => import('./views/moneyFlow/v2/MoneyPayroll.jsx'))
const MoneyGoalsV2      = lazy(() => import('./views/moneyFlow/v2/MoneyGoals.jsx'))
const MoneyGoalDetailV2 = lazy(() => import('./views/moneyFlow/v2/MoneyGoalDetailV2.jsx'))
const MoneyFinancePlanV2 = lazy(() => import('./views/moneyFlow/v2/MoneyFinancePlan.jsx'))
const MoneyInvestmentsV2 = lazy(() => import('./views/moneyFlow/v2/MoneyInvestments.jsx'))
const Money401kV2        = lazy(() => import('./views/moneyFlow/v2/Money401k.jsx'))
const MoneyPropertyV2    = lazy(() => import('./views/moneyFlow/v2/MoneyProperty.jsx'))
const MoneyTaxV2         = lazy(() => import('./views/moneyFlow/v2/MoneyTax.jsx'))
const MoneyOnboardingV2  = lazy(() => import('./views/moneyFlow/v2/MoneyOnboarding.jsx'))
const MoneyBusinessOnboardingV2 = lazy(() => import('./views/moneyFlow/v2/MoneyBusinessOnboarding.jsx'))
const MoneySettingsV2    = lazy(() => import('./views/moneyFlow/v2/MoneySettings.jsx'))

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
const WORKSPACE_ROUTES    = ['/flow-trade', '/globe', '/token-flow', '/data-flow']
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
          {/* Discover was the content feed before Documents replaced it. The
              page registry already classified it "orphaned — not linked from
              sidebar", and nothing in the app navigated to it. Redirected
              rather than removed outright, so an old bookmark lands somewhere
              real instead of on a blank router miss. */}
          <Route path="/discover"                      element={<Navigate to="/documents" replace />} />
          <Route path="/signals"                       element={<Signals />} />
          <Route path="/workflows"                     element={<Workflows />} />
          <Route path="/content-drafts"                element={<ContentDrafts />} />
          <Route path="/poschi/errors"                 element={<PoschiErrorChecklist />} />
          <Route path="/poschi/reports"                element={<PoschiReports />} />
          <Route path="/data-flow"                     element={<DataFlow />} />
          <Route path="/flow-reports"                  element={<FlowReports />} />
          <Route path="/flow-reports/:projectId"       element={<FlowReportProject />} />
          <Route path="/venture-flow"                  element={<VentureFlow />} />
          <Route path="/token-flow"                    element={<TokenFlow />} />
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
          <Route path="/code-academy/build"            element={<FlowCodeBuild />} />
          <Route path="/briefs"                        element={<Alerts defaultTab="briefs" />} />
          <Route path="/operator" element={<OperatorShell />}>
            <Route index element={<Navigate to="terminal" replace />} />
            <Route path="terminal" element={<TerminalControlView />} />
            <Route path="settings" element={<OperatorSettings />} />
          </Route>
          <Route path="/flow-trade"                    element={<FlowTradeV2 />} />
          <Route path="/globe"                         element={<GlobeView />} />
          <Route path="/memory"                        element={<Memory />} />
          <Route path="/memory-center"                 element={<MemoryCenter />} />
          <Route path="/connections"                   element={<MCPIntegrationsPage />} />
          <Route path="/connections/tools"             element={<MCPToolCatalogPage />} />
          <Route path="/connections/tools/:toolId"     element={<MCPToolDetailPage />} />
          <Route path="/connections/log"               element={<MCPExecutionLogPage />} />
          <Route path="/connections/use-cases"         element={<MCPUseCasesPage />} />
          <Route path="/connections/:id"               element={<MCPIntegrationDetailPage />} />
          <Route path="/create"                        element={<FlowCreatePage />} />
          <Route path="/system"                        element={<SystemPanelPage />} />
          <Route path="/agent-watch"                   element={<AgentWatchPage />} />
          <Route path="/sitemap"                       element={<SitemapPage />} />
          <Route path="/alerts"                        element={<Alerts />} />
          <Route path="/flowtask"                      element={<FlowTask />} />

          {/* ── Money Flow (V2 is the canonical surface; V1 retired in the cutover) ── */}
          <Route path="/money"                         element={<Navigate to="/money-flow" replace />} />
          <Route path="/money-flow-v1"                 element={<Navigate to="/money-flow" replace />} />
          <Route path="/money-v2"                      element={<Navigate to="/money-flow" replace />} />
          <Route path="/money-v2/*"                    element={<Navigate to="/money-flow" replace />} />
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
          <Route path="/money-flow/onboarding" element={<MoneyOnboardingV2 />} />
          <Route path="/money-flow/onboarding/business" element={<MoneyBusinessOnboardingV2 />} />
          <Route path="/money-flow" element={<MoneyShell />}>
            <Route index                       element={<MoneyDashboardV2 />} />
            <Route path="accounts"             element={<MoneyAccounts />} />
            <Route path="transactions"         element={<MoneyTransactionsV2 />} />
            <Route path="expenses"             element={<MoneyExpensesV2 />} />
            <Route path="payroll"              element={<MoneyPayrollV2 />} />
            <Route path="goals"                element={<MoneyGoalsV2 />} />
            <Route path="goals/:id"            element={<MoneyGoalDetailV2 />} />
            <Route path="finance-plan"         element={<MoneyFinancePlanV2 />} />
            <Route path="investments"          element={<MoneyInvestmentsV2 />} />
            <Route path="401k"                 element={<Money401kV2 />} />
            <Route path="property"             element={<MoneyPropertyV2 />} />
            <Route path="tax"                  element={<MoneyTaxV2 />} />
            <Route path="settings"             element={<MoneySettingsV2 />} />
            <Route path="gallery"              element={<MoneyV2Foundation />} />
          </Route>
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
  // ── The backup the daemon cannot take by itself ──────────────────────────
  //
  // localStorage holds the documents, topics and courses, and no process
  // outside this tab can read it. So the check runs here, on start: if the
  // newest snapshot is over a day old, push one. Deferred past first paint
  // because it serialises a couple of megabytes and nothing about it is urgent.
  useEffect(() => {
    const t = setTimeout(() => {
      import('./lib/backup/pushBackup.js')
        .then((m) => m.pushBackupIfDue())
        // Reported inside pushBackup, which has the signal stream. Nothing to
        // add here beyond not letting a backup break the app it protects.
        .catch(() => {})
    }, 8000)
    return () => clearTimeout(t)
  }, [])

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

// Surfaces persistence failures as a dismissible toast — kills the silent
// "documents don't always save" failure mode. useStore's persist layer fires
// fm-persist-error when the localStorage write fails (quota) or a daemon
// knowledge-store write errors; throttled per kind so a persistently-full
// localStorage doesn't spam a toast on every debounced write.
function PersistErrorListener() {
  const lastShownRef = useRef({})
  useEffect(() => {
    function onPersistError(e) {
      const kind = e.detail?.kind || 'localStorage'
      const now = Date.now()
      if (now - (lastShownRef.current[kind] || 0) < 60_000) return
      lastShownRef.current[kind] = now
      if (kind === 'daemon') {
        showToast({
          severity: 'warning',
          title: 'Daemon save failed',
          body: 'A document change could not reach the daemon store. It is still saved locally and will sync on the next launch.',
          durationMs: 12_000,
        })
      } else {
        showToast({
          severity: 'critical',
          title: 'Local save failed (storage full)',
          body: isDaemonKnowledgeActive()
            ? 'Your documents are safe in the daemon store. Free up browser storage to restore local saves.'
            : 'Browser storage is full and the daemon store is unreachable — export a backup from Memory > Sources now.',
          durationMs: 15_000,
        })
      }
    }
    window.addEventListener('fm-persist-error', onPersistError)
    return () => window.removeEventListener('fm-persist-error', onPersistError)
  }, [])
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

// ─── Footer clock (ticks every minute) ───────────────────────────────────────

function FooterClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    // Align first tick to the next whole minute so the display stays in sync
    const msToNext = (60 - new Date().getSeconds()) * 1000 - new Date().getMilliseconds()
    const firstTick = setTimeout(() => {
      setNow(new Date())
      const interval = setInterval(() => setNow(new Date()), 60_000)
      return () => clearInterval(interval)
    }, msToNext)
    return () => clearTimeout(firstTick)
  }, [])

  const dateStr = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
  const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })

  return (
    <span
      className="text-[10px] font-mono tabular-nums ml-auto"
      style={{ color: 'rgba(255,255,255,0.35)' }}
    >
      {dateStr} · {timeStr}
    </span>
  )
}

// ─── App root ─────────────────────────────────────────────────────────────────

function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const mainRef = useRef(null)
  // Money Flow v2 (shell + onboarding) manages its own full-height layout: fixed
  // chrome, internally-scrolling content, and a docked Flow.AI rail on the right.
  // Onboarding is included so its Flow.AI guide rail sits full-height too.
  const isMoneyWorkspace = location.pathname.startsWith('/money-flow')
  const isWorkspace = WORKSPACE_ROUTES.includes(location.pathname) || isMoneyWorkspace

  // Reflow the page beside the docked Flow.AI panel so the content and the panel
  // never overlap ("the page will adjust its width"). Dormant unless the panel is
  // docked to the side; floating mode leaves the layout untouched.
  const chatPanel = useSyncExternalStore(subscribeChatPanel, getChatPanelState)
  const dockPad = chatPanel.open && chatPanel.mode === 'side' ? chatPanel.sideWidth : 0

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
    // §4: auto-select the most capable installed Ollama model (away from the
    // 3b fallback), THEN warm the chosen model into RAM before first chat.
    initModelSelection().finally(() => warmupOllama())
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

  // Flow.AI "navigate" action — open any app route programmatically.
  //
  // `highlight` asks for the left rail entry to glow once it arrives, which is
  // how "where is Token Flow" is answered: by showing where it hangs rather
  // than describing the way there. The glow is cancelled if another navigation
  // starts first, so a quick second question does not leave one hunting for an
  // element on a page nobody is on any more.
  useEffect(() => {
    let cancelGlow = null
    function onNavigate(e) {
      const path = e.detail?.path
      if (typeof path !== 'string' || !path.startsWith('/')) return
      navigate(path)
      cancelGlow?.()
      // `selector` points at something inside the page — a panel, a tab —
      // rather than the rail entry. Without it the glow falls back to the rail.
      cancelGlow = e.detail?.highlight
        ? glowRoute(path, { selector: e.detail.selector })
        : null
    }
    window.addEventListener('flowai:navigate', onNavigate)
    return () => {
      window.removeEventListener('flowai:navigate', onNavigate)
      cancelGlow?.()
    }
  }, [navigate])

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
      <div className="flex h-full transition-[padding] duration-200" style={{ paddingRight: dockPad }}>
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
            {/* Bottom row: privacy pills + live clock */}
            <div className="flex items-center gap-1.5">
              {['Local-first', 'Private by design', 'No cloud required'].map(label => (
                <span
                  key={label}
                  className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded-full"
                  style={{ color: 'rgba(255,255,255,0.45)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}
                >
                  {label}
                </span>
              ))}
              <FooterClock />
            </div>
          </footer>
        </div>
      </div>
      <BackToTop scrollRef={mainRef} />
      <ShareDialog />
      {/* One unified Flow.AI chat — docked right panel on every page except the full /chat view. */}
      {!location.pathname.startsWith('/chat') && (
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
            <PersistErrorListener />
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
