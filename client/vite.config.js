import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png'],
      devOptions: {
<<<<<<< HEAD
        enabled: true // Permite probar la PWA estando en localhost
=======
        enabled: true //esto es clave para probarlo con "npm run dev"
      },
      workbox: {
        //esto le indica al service worker q si cae en cualquier ruta offline sirva el index,html
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
>>>>>>> f6b8ea9136837cfc5f4342ad5181bcefcd6e813c
      },
      manifest: {
        name: 'EduTech - Plataforma Educativa',
        short_name: 'EduTech',
        description: 'Plataforma escolar con soporte offline y entrega de tareas',
        theme_color: '#2563eb',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192', 
            type: 'image/png',
            purpose: 'any maskable' // Mejora para Android
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512', 
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
  server: {
    host: 'localhost',
    port: 5173,
    hmr: {
      protocol: 'ws',
      host: 'localhost',
      port: 5173,
      clientPort: 5173,
    },
  },
});