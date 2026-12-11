import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'worklets/mic-capture-processor.js'],
      manifest: {
        name: 'LuceKeys',
        short_name: 'LuceKeys',
        description: 'Apprentissage guidé du piano par ruban LED adressable (61 & 88 touches)',
        lang: 'fr',
        theme_color: '#0b0e14',
        background_color: '#0b0e14',
        display: 'standalone',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
  server: {
    // Sécurité Vite dev server : ne pas exposer sur 0.0.0.0 par défaut
    host: '127.0.0.1',
    port: 5173,
  },
});
