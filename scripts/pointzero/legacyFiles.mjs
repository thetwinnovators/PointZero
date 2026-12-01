// scripts/pointzero/legacyFiles.mjs — files not yet on the new design.
//
// Empty since Phase 4c: every file is on the new design. Kept so a file that
// has to be brought in unconverted can be listed explicitly. The design check
// (check-design.mjs) and the anchor lint rule skip these files. The list only
// shrinks: check-design.mjs fails when a listed file no longer breaks any
// rule, so a redesigned file has to be taken off it.

export const LEGACY_FILES = [
]

export const isLegacy = (rel) => LEGACY_FILES.includes(rel.split('\\').join('/'))
