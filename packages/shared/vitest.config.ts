import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: ['index.ts'],
      exclude: ['**/*.test.ts'],
      thresholds: {
        lines: 93,
        functions: 93,
        branches: 84,
        statements: 93,
      },
    },
  },
});
