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
  // Architecture boundaries (docs/design.md §3): core is pure; render draws but knows no UI framework.
  {
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [...nodeAndElectron, ...vue, '@lyra/render'] }],
    },
  },
  {
    files: ['packages/render/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [...nodeAndElectron, ...vue] }] },
  },
  prettier,
);
