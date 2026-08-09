import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/**
 * Shared flat ESLint config for every TypeScript package in the monorepo.
 *
 * The rules that are errors (not warnings) are the ones the brief calls out as
 * non-negotiable: no `any`, no magic control flow, no unbounded nesting.
 */
export default tseslint.config(
  { ignores: ['dist/**', '.next/**', 'coverage/**', 'node_modules/**', '*.config.js'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true },
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/require-await': 'error',

      // Security-adjacent: these are the JS/TS footguns the OWASP language
      // reference calls out (prototype pollution, eval injection).
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-proto': 'error',
      'no-extend-native': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],

      // Complexity budget — keeps functions reviewable.
      complexity: ['warn', 12],
      'max-depth': ['warn', 4],
      eqeqeq: ['error', 'always'],
    },
  },
  prettier,
);
