import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    // The server (wrangler dev) runs on port 8787. Phones in the WLAN only need the Vite address.
    proxy: {
      '/api': { target: 'http://localhost:8787', ws: true },
    },
  },
});
