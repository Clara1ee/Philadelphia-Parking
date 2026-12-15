// The app is plain <script> files that share one global scope (see README, "How it's built"),
// so cross-file names are globals by design and no-undef is left to the tests to catch.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['lib/**', 'data/**', 'raw/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    files: ['js/**/*.js', 'sw.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, maplibregl: 'readonly', claude: 'readonly' } },
    rules: {
      'no-undef': 'off',
      'no-redeclare': ['error', { builtinGlobals: false }],
      'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: false }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  {
    files: ['tests/**/*.js', 'eslint.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
];
