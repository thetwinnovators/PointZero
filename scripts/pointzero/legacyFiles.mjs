// scripts/pointzero/legacyFiles.mjs — files not yet on the new design.
//
// Only the print views remain: they carry their own print stylesheet and are
// redesigned with the exports in Phase 4c (FR-25). The design check
// (check-design.mjs) and the anchor lint rule skip these files. The list only
// shrinks: check-design.mjs fails when a listed file no longer breaks any
// rule, so a redesigned file has to be taken off it.

export const LEGACY_FILES = [
  'src/pointzero/views/SprintPrint.jsx',
]

export const isLegacy = (rel) => LEGACY_FILES.includes(rel.split('\\').join('/'))
