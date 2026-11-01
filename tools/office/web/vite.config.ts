import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const host = process.env.OFFICE_HOST ?? '127.0.0.1';
const apiPort = process.env.OFFICE_PORT ?? '4317';
const webPort = Number(process.env.OFFICE_WEB_PORT ?? '5173');
const target = `http://${host}:${apiPort}`;

// The UI calls the API on its own origin; Vite proxies to the Go backend.
const proxy = Object.fromEntries(
  ['/state', '/stream', '/history', '/sessions', '/healthz', '/permissions', '/plan', '/tickets', '/runs', '/actions'].map((path) => [path, { target }]),
);

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: { output: { manualChunks: { three: ['three', '@react-three/fiber', '@react-three/drei'] } } },
  },
  server: { host, port: webPort, strictPort: true, proxy },
  preview: { host, port: webPort, strictPort: true, proxy },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
