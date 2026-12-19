import { fileURLToPath } from 'node:url';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Under WSL, a repo on a Windows drive (/mnt/c, /mnt/e…) sends no file-change events: poll instead.
const onWindowsDrive = /^\/mnt\/[a-z]\//.test(process.cwd());

// SPA mode: the web app is a client of the core API and has no server logic of its own.
// The React Compiler memoizes components and hooks, so nothing re-renders that didn't change.
export default defineConfig({
  plugins: [
    tanstackStart({ spa: { enabled: true } }),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    // Reached from the phone through the Cloudflare "friday" tunnel.
    allowedHosts: ['friday.siglag.com'],
    // Nothing from the dev server may be cached: without a header Cloudflare adds a 4-hour
    // browser TTL, and the phone kept an old stylesheet on top of new pages.
    headers: { 'Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' },
    ...(onWindowsDrive ? { watch: { usePolling: true, interval: 500 } } : {}),
  },
});
