import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      'node_modules/**',
      'bin/**',
      'Build/**',
      'QuickLook.Common/**',
      'viewer/vendor/**',
      'tests/fixtures/**',
      'shots/**',
      'screenshots/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['viewer/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        L: 'readonly',
      },
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrors: 'none',
        varsIgnorePattern: '^_',
      }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  {
    files: ['scripts/**/*.cjs', 'tools/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-console': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrors: 'none',
        varsIgnorePattern: '^_',
      }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  {
    files: ['tests/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      'no-console': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrors: 'none',
        varsIgnorePattern: '^_',
      }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  {
    files: [
      'viewer/fit.js',
      'viewer/gpx.js',
      'viewer/kml.js',
      'viewer/tcx.js',
      'viewer/geojson.js',
      'viewer/geo.js',
      'viewer/spatial.js',
      'viewer/route-model.js',
      'viewer/track-analysis.js',
      'viewer/climb-analysis.js',
      'viewer/day-analysis.js',
      'viewer/split-analysis.js',
      'viewer/sun-times.js',
      'viewer/gpx-serializer.js',
      'viewer/track-serializers.js',
    ],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            group: [
              './app.js',
              './host-bridge.js',
              './map-*.js',
              './editor-*.js',
              './toolbox*.js',
              './photo-viewer.js',
              './profile-chart.js',
              './profile-controller.js',
              './layer-menu-render.js',
              './layer-custom-form.js',
            ],
            message: 'Pure parser/analysis modules must not import UI, map, or host-bridge modules.',
          },
        ],
      }],
    },
  },
  {
    files: ['tests/unit/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrors: 'none',
        varsIgnorePattern: '^_',
      }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
];
