import globals from 'globals';

/**
 * Runtime-Safety ESLint Config (catches ReferenceErrors inside // @ts-nocheck JS files).
 * Run: npm run check:safety
 */
export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'backend/**', '.playwright-cli/**'],
  },
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2022,
        // External CDN libraries loaded lazily or globally
        pdfjsLib: 'readonly',
        PDFLib: 'readonly',
        jspdf: 'readonly',
        jsPDF: 'readonly',
        html2canvas: 'readonly',
        YT: 'readonly',
        Chart: 'readonly',
        QRCode: 'readonly',
        JsBarcode: 'readonly',
        XLSX: 'readonly',
        d3: 'readonly',
        google: 'readonly',
        // Portal globals bridged onto window (src/core/state.ts, src/bridge/globals.ts)
        portalState: 'readonly',
        globalData: 'readonly',
        currentUser: 'readonly',
      },
    },
    rules: {
      'no-undef': 'error',
      'no-const-assign': 'error',
      'no-dupe-args': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-func-assign': 'error',
      'no-import-assign': 'error',
      'no-unreachable': 'error',
      'no-self-assign': 'error',
      'no-self-compare': 'error',
      'no-invalid-regexp': 'error',
      'no-loss-of-precision': 'error',
      'no-unsafe-negation': 'error',
      'no-sparse-arrays': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-unsafe-finally': 'error',
    },
  },
];
