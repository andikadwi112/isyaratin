import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const LIVE = env.VITE_PROXY === 'prod';
  const API = LIVE ? 'https://rwsys.my.id' : 'http://127.0.0.1:8080';
  const WS = LIVE ? 'wss://rwsys.my.id' : 'ws://127.0.0.1:8080';

  return {
    plugins: [react(), tailwindcss()],
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        output: {
          manualChunks: { mediapipe: ['@mediapipe/tasks-vision'], react: ['react', 'react-dom'] },
        },
      },
    },
    server: {
      proxy: {
        '/api': {
          target: API,
          changeOrigin: LIVE,
          configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')),
        },
        '/ws': {
          target: WS,
          ws: true,
          changeOrigin: LIVE,
          configure: (p) => p.on('proxyReq', (r) => r.removeHeader('origin')),
        },
      },
    },
  };
});
