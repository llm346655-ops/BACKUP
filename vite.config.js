import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    // HTTPS is required for camera access and PWA install on non-localhost
    // (phones access via network IP which isn't treated as secure context).
    // On desktop localhost, browsers treat it as secure regardless.
    https: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  plugins: [
    react(),
    basicSsl(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true
      },
      workbox: {
        navigateFallback: 'index.html',
        navigateFallbackAllowlist: [/^\//, /^\/staff/],
      },
      manifest: {
        name: 'ExplaraX Check-In',
        short_name: 'Check-In',
        description: 'Event check-in scanner for ExplaraX',
        theme_color: '#7E57C2',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      }
    })
  ],
});
