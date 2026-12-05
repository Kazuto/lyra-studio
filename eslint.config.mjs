import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettier from 'eslint-config-prettier';

const nodeAndElectron = ['electron', 'electron/*', 'node:*', 'fs', 'path', 'child_process', 'os'];
const vue = ['vue', 'pinia', '@vue/*'];

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/out/**', '**/dist/**', 'spikes/**', 'fixtures/**'] },
  tseslint.configs.recommended,
  pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] } },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'vue/multi-word-component-names': 'off',
    },
  },
  // Architecture boundaries (docs/design.md §3): core is pure; render draws but knows no UI framework;
  // ml depends on no workspace package, and only its node/ entry may touch Node and onnxruntime. In the
  // app only the ML worker loads onnxruntime, so a crash in it (or a GPU driver) can't take main down.
  {
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...nodeAndElectron, ...vue, '@lyra/render', '@lyra/ml'] }],
    },
  },
  {
    files: ['packages/render/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [...nodeAndElectron, ...vue] }] },
  },
  {
    files: ['packages/ml/src/**/*.ts'],
    ignores: ['packages/ml/src/node/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...nodeAndElectron, ...vue, '@lyra/*', 'onnxruntime-node'] }],
    },
  },
  {
    files: ['packages/ml/src/node/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['electron', 'electron/*', ...vue, '@lyra/*'] }] },
  },
  {
    files: ['apps/desktop/src/**/*.{ts,vue}'],
    ignores: ['apps/desktop/src/ml-worker/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['onnxruntime-node', '@lyra/ml/node'] }] },
  },
  {
    files: ['apps/desktop/src/ml-worker/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['electron', 'electron/*', ...vue, '@lyra/core', '@lyra/render'] }] },
  },
  prettier,
  // Blank lines between the steps of a function: before a return, after declarations, around blocks.
  {
    rules: {
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: 'return' },
        { blankLine: 'always', prev: ['const', 'let'], next: '*' },
        { blankLine: 'any', prev: ['const', 'let'], next: ['const', 'let'] },
        { blankLine: 'always', prev: '*', next: ['if', 'for', 'while', 'do', 'switch', 'try', 'block-like'] },
        { blankLine: 'always', prev: ['if', 'for', 'while', 'do', 'switch', 'try', 'block-like'], next: '*' },
      ],
    },
  },
);
