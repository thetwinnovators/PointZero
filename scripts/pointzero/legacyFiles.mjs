// scripts/pointzero/legacyFiles.mjs — files not yet on the new design.
//
// These render inside the temporary dark <LegacySurface> until Phase 4b
// redesigns the sprint workspace. The design check (check-design.mjs) and the
// anchor lint rule (eslint-plugin-pointzero.mjs) skip them. The list only
// shrinks: check-design.mjs fails when a listed file no longer breaks any
// rule, so a redesigned file has to be taken off it.

export const LEGACY_FILES = [
  'src/pointzero/views/SprintView.jsx',
  'src/pointzero/views/BuildKitTab.jsx',
  'src/pointzero/views/IntentDiscoveryView.jsx',
  'src/pointzero/views/SprintPrint.jsx',
  'src/pointzero/views/components/FeasibilityTable.jsx',
  'src/pointzero/views/components/PainSolutionMap.jsx',
  'src/pointzero/views/components/ScoreAudit.jsx',
  'src/pointzero/views/components/ScoreRing.jsx',
  'src/pointzero/views/components/Scorecard.jsx',
  'src/pointzero/views/components/StickyNote.jsx',
  'src/pointzero/ui/Markdown.jsx',
  'src/pointzero/ui/ScoreDial.jsx',
  'src/pointzero/ui/TabBar.jsx',
]

export const isLegacy = (rel) => LEGACY_FILES.includes(rel.split('\\').join('/'))
