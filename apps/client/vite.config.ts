import basicSsl from '@vitejs/plugin-basic-ssl';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Mode "https" (pnpm dev:https) serves the dev server with a self-signed certificate.
// Phones in the WLAN then get a secure context, which the Wake Lock API needs (KONZEPT.md, section 9).
export default defineConfig(({ mode }) => ({
  plugins: [vue(), ...(mode === 'https' ? [basicSsl()] : [])],
  server: {
    host: true,
    // The server (wrangler dev) runs on port 8787. Phones in the WLAN only need the Vite address.
    proxy: {
      '/api': { target: 'http://localhost:8787', ws: true },
    },
  },
}));
