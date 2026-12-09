import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The preview (browser checks) sends the policy production sends, read from the one place it is written.
// Not the dev server: it needs inline scripts and a websocket.
function productionPolicy() {
  const caddyfile = readFileSync(new URL('../deploy/Caddyfile', import.meta.url), 'utf8');
  const policy = /Content-Security-Policy\s+"([^"]+)"/.exec(caddyfile)?.[1];
  if (!policy) throw new Error('No Content-Security-Policy line in deploy/Caddyfile');
  return policy;
}

export default defineConfig(({ isPreview }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3100',
      '/uploads': 'http://localhost:3100',
    },
  },
  preview: { headers: isPreview ? { 'Content-Security-Policy': productionPolicy() } : {} },
}));
