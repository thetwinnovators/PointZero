import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-restricted-syntax': [
        'warn',
        {
          selector: "Property[key.name='backdropFilter']",
          message: "Do not use inline backdropFilter. Use .glass-panel, .glass-panel-strong, or a CSS class defined in index.css instead.",
        },
        {
          selector: "Property[key.name='backdrop-filter']",
          message: "Do not use inline backdrop-filter. Use .glass-panel, .glass-panel-strong, or a CSS class defined in index.css instead.",
        },
      ],
    },
  },
])
