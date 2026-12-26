import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The game server keeps the browser's Host header, so its same-origin check passes through the proxy.
const proxy = { '/ws': { target: `ws://127.0.0.1:${process.env.PORT || 8790}`, ws: true } };

export default defineConfig({
  plugins: [viteSingleFile()],
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
  server: { proxy },
  preview: { proxy },
});
