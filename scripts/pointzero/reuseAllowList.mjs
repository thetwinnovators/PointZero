// scripts/pointzero/reuseAllowList.mjs — one-off controls that predate the component library.
//
// Counts per screen file when the library landed (2026-12-09). check-reuse.mjs
// fails when a file goes over its count, and when it goes under (lower the
// list with `npm run check:pointzero-reuse -- --shrink`). Moving screens onto
// the library, one group at a time, empties this list.

export const REUSE_ALLOW = {
  'ui/EditableTitle.jsx': {input: 1},
  'ui/GlobalSearch.jsx': {input: 1},
  'views/auth/SignInView.jsx': {button: 2},
  'views/auth/UserMenu.jsx': {button: 1},
  'views/client/BusinessSummary.jsx': {button: 2},
  'views/client/EntryCard.jsx': {select: 1},
  'views/client/GapsPanel.jsx': {button: 2},
  'views/client/HypothesisCard.jsx': {select: 1},
  'views/client/KnownTracker.jsx': {button: 1},
  'views/client/OpenAssumptions.jsx': {select: 1},
  'views/client/SourcePicker.jsx': {button: 1},
  'views/client/ValueCanvas.jsx': {button: 1},
  'views/components/FeasibilityBoard.jsx': {button: 1},
  'views/components/PainSolutionMap.jsx': {button: 4},
  'views/components/StickyNote.jsx': {button: 1},
  'views/copilot/CopilotPanel.jsx': {button: 2, textarea: 1},
  'views/copilot/DoItPanel.jsx': {button: 2},
  'views/copilot/ImageResults.jsx': {button: 1},
  'views/copilot/ImageViewer.jsx': {button: 1},
  'views/help/HelpBrowser.jsx': {button: 1},
  'views/help/WhatsNew.jsx': {button: 1},
  'views/home/HomeView.jsx': {button: 1},
  'views/home/StartQuestions.jsx': {button: 1, input: 1},
  'views/ideas/IdeasView.jsx': {button: 1, card: 1},
  'views/ideas/IdeaTable.jsx': {button: 1},
  'views/path/PathScreen.jsx': {button: 2, input: 1, card: 2},
  'views/proposal/ProposalModal.jsx': {button: 1},
  'views/proposal/Slides.jsx': {textarea: 1},
  'views/review/ReviewView.jsx': {button: 1},
  'views/settings/ImageGenerationSettings.jsx': {button: 1},
  'views/sprint/AnalysePhase.jsx': {button: 1},
  'views/sprint/AttachmentsPanel.jsx': {button: 1},
  'views/sprint/BuildPhase.jsx': {button: 1},
  'views/sprint/DefinePhase.jsx': {button: 2},
  'views/sprint/Handoff.jsx': {button: 1, card: 1},
  'views/sprint/parts.jsx': {button: 1, textarea: 1},
  'views/sprint/PillarsPanel.jsx': {button: 2},
  'views/team/PresenceLayer.jsx': {button: 1},
  'views/team/TeamBar.jsx': {button: 3},
}
