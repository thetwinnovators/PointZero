// eslint.pointzero.config.js — lint config for PointZero (npm run lint:pointzero).
//
// The repository's rules, plus Node globals for PointZero's scripts and Vite
// config, plus PointZero's own rule: Copilot anchors on every interactive
// element (scripts/pointzero/eslint-plugin-pointzero.mjs). The temporary
// downgrade of three React rules ended in Phase 4b, when the large views
// were split; every rule gates at error.

import globals from 'globals'
import { defineConfig, globalIgnores } from 'eslint/config'
import base from './eslint.config.js'
import pointzero from './scripts/pointzero/eslint-plugin-pointzero.mjs'
import { LEGACY_FILES } from './scripts/pointzero/legacyFiles.mjs'

export default defineConfig([
  globalIgnores(['dist', 'dist-pointzero']),
  ...base,
  {
    files: ['scripts/pointzero/**/*.mjs', 'vite.pointzero.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // Copilot anchors (AW-1) on every interactive element of the new design.
    files: ['src/pointzero/**/*.jsx'],
    ignores: ['src/pointzero/**/__tests__/**', ...LEGACY_FILES],
    plugins: { pointzero },
    rules: { 'pointzero/require-anchor': 'error' },
  },
])
