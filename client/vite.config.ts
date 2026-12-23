import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.join(root, 'src') },
    // Resolve @trackmate/shared to its TypeScript source (see shared/package.json "source" export).
    conditions: ['source', 'module', 'browser', 'development|production'],
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin API in dev, as in production (D5).
    proxy: { '/api': { target: 'http://localhost:5000', changeOrigin: false } },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rolldownOptions: {
      output: {
        // Libraries change far less often than app code: separate chunks stay cached across
        // releases (the main chunk was 544 kB, mostly framework).
        advancedChunks: {
          groups: [
            // Rolldown module ids use forward slashes on every OS.
            { name: 'react', test: /node_modules\/(react|react-dom|react-router|scheduler)\// },
            { name: 'data', test: /node_modules\/(@tanstack|zod)\// },
            // No catch-all vendor group: other libraries stay with the code that imports them,
            // so the landing page's lazy 3D scene (Three.js) never lands in a shared chunk.
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    // The full generation flow takes ~5 s on its own; leave headroom when files run in parallel.
    testTimeout: 20_000,
    // Each file renders whole pages in jsdom; running all at once starves a busy machine.
    maxWorkers: '50%',
  },
});
