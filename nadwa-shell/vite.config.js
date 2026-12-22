import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served from /shell/ on the same origin as the Nadwa API, so the session cookie
// travels with every call and nothing needs CORS.
export default defineConfig({
  base: '/shell/',
  plugins: [react()],
  // This app is plain CSS; do not inherit the parent project's PostCSS/TypeScript config.
  css: { postcss: { plugins: [] } },
  build: { outDir: 'dist', emptyOutDir: true },
});
