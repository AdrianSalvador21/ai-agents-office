import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the web app runs on Vite (5173) and the runner keeps serving the API (4173 by default);
// /api is proxied so the page and the API share an origin. In production the runner serves dist/.
const RUNNER = process.env.OFFICE_RUNNER || `http://127.0.0.1:${process.env.PORT || 4173}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: RUNNER, changeOrigin: true } },
  },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true, chunkSizeWarningLimit: 1200 }, // three.js alone is ~600 kB
});
