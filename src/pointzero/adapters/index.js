// src/pointzero/adapters/index.js
//
// Build-time substitutions for the PointZero bundle.
//
// The venture views import a few FlowAgent modules that, through their own
// imports, pull in other apps: the global store and its sync loops (via the
// chat markdown renderer's VirusTotal badge), the Flow.AI chat and every
// app's page registry (via "Explain"), Opportunity Radar, Venture Intel,
// FlowTask, the Knowledge document store, the diagnostics page, Money Flow
// and the launcher. vite.pointzero.config.js resolves each import normally
// and, when the resolved file is one of the keys below, loads the PointZero
// file instead. FlowAgent's own build is untouched.
//
// Keys are paths from the repo root to the file being replaced; values are
// paths from the repo root to its stand-in. Each stand-in says what it keeps
// and what it drops.

export const SUBSTITUTIONS = {
  'src/components/chat/VtBadge.jsx':                  'src/pointzero/adapters/VtBadge.jsx',
  'src/opportunity-radar/storage/radarStorage.ts':    'src/pointzero/adapters/radarStorage.js',
  'src/venture-intel/IntelligenceTab.jsx':            'src/pointzero/adapters/IntelligenceTab.jsx',
  'src/flowtask/flowtaskApi.js':                      'src/pointzero/adapters/flowtaskApi.js',
  'src/store/directDocumentStorage.js':               'src/pointzero/adapters/directDocumentStorage.js',
  'src/lib/flowAI/buildExplainPrompt.js':             'src/pointzero/adapters/buildExplainPrompt.js',
  'src/lib/chatPanelState.js':                        'src/pointzero/adapters/chatPanelState.js',
  'src/context/RouteContextProvider.jsx':             'src/pointzero/adapters/RouteContextProvider.jsx',
  'src/diagnostics/errorStore.js':                    'src/pointzero/adapters/errorStore.js',
  'src/components/DaemonStatusPill.jsx':              'src/pointzero/adapters/DaemonStatusPill.jsx',
  'src/components/moneyFlow/v2/FlowRing.jsx':         'src/pointzero/components/FlowRing.jsx',
}
