import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const BACKEND = 'http://127.0.0.1:8788';

export default defineConfig({
  plugins: [react()],
  // Some wallet modules (Ledger, HOT Wallet) reference Node's `global`.
  // webpack/Next maps it for blend-ui; Vite needs it spelled out.
  define: { global: 'globalThis' },
  server: {
    proxy: {
      '/api': BACKEND,
      '/mock-didit': BACKEND,
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      // Several HTML entries with the same app: Cloudflare Pages serves /done from
      // done.html, so the return page loads directly without a rewrite rule.
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        done: resolve(import.meta.dirname, 'done.html'),
        privacy: resolve(import.meta.dirname, 'privacy.html'),
        // With a 404 page, Cloudflare Pages answers unknown paths (old script files too) with a real 404
        // instead of the start page.
        notFound: resolve(import.meta.dirname, '404.html'),
      },
    },
  },
});
