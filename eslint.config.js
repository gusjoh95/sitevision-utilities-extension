import js from '@eslint/js';
import globals from 'globals';
import { defineConfig } from 'eslint/config';
import htmlPlugin from '@html-eslint/eslint-plugin';
import htmlParser from '@html-eslint/parser';
import { htmlRules } from './eslint/index.js';
export default defineConfig([
  {
    files: ['**/*.{js,mjs,cjs}'],
    plugins: { js },
    extends: ['js/recommended'],
    languageOptions: {
      globals: {
        // Explicitly mark the `browser` and `chrome` extension globals readonly
        browser: 'readonly',
        chrome: 'readonly',
        ...globals.browser,
      },
    },
    rules: {
      'no-unused-vars': 'warn',
      'no-undef': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportDeclaration[source.value=/^\\.+(\\/\\.\\.+)*\\/.*(?<!\\.js)$/]',
          message: 'Relative imports must include .js extension',
        },
        {
          selector: 'ImportDeclaration[source.value=/\\/api\\/(?!index\\.js$)/]',
          message: 'Import API implementations through api/index.js',
        },
      ],
    },
  },

  /* HTML Linting Block */
  {
    files: ['**/*.html'],
    plugins: {
      '@html-eslint': htmlPlugin,
      custom: htmlRules,
    },
    languageOptions: {
      parser: htmlParser,
    },
    rules: {
      '@html-eslint/no-duplicate-class': 'error',
      '@html-eslint/no-duplicate-id': 'error',
      '@html-eslint/no-duplicate-attrs': 'error',
      '@html-eslint/require-button-type': 'error',
      '@html-eslint/require-input-label': 'error',
      ...htmlRules.configs.recommended.rules,
    },
  },
]);
