import ts from 'typescript-eslint'
import globals from 'globals'
export default [
  { ignores: ['dist/**', '.local/**', 'node_modules/**'] },
  ...ts.configs.recommended,
  { files: ['src/**/*.{tsx,ts}'], languageOptions: { globals: globals.browser } },
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node }, rules: { 'no-undef': 'error' } },
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
]
