// eslint.pointzero.config.js — lint config for PointZero (npm run lint:pointzero).
//
// The repository's rules, plus Node globals for PointZero's scripts and Vite
// config, plus one temporary override: three React-structure rules report
// as warnings, because their 14 findings sit in the two large view files
// Phase 4 splits apart. Remove the override block then; every other rule
// already gates at error.

import globals from 'globals'
import { defineConfig, globalIgnores } from 'eslint/config'
import base from './eslint.config.js'

export default defineConfig([
  globalIgnores(['dist', 'dist-pointzero']),
  ...base,
  {
    files: ['scripts/pointzero/**/*.mjs', 'vite.pointzero.config.js'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/pointzero/**/*.{js,jsx}'],
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
      'react-refresh/only-export-components': 'warn',
    },
  },
])
