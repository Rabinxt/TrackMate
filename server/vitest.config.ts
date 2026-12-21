import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // The in-memory replica set downloads mongod on first run.
    hookTimeout: 180_000,
    testTimeout: 30_000,
  },
});
