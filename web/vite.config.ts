import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // L'API tourne sur le port 8080 en développement ; on garde l'en-tête Host d'origine
    // pour que les vérifications d'origine (CSRF) restent cohérentes.
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: false },
      '/manifest.webmanifest': { target: 'http://127.0.0.1:8080', changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    // Aucun fichier en ligne (data:) : la CSP du serveur n'autorise que 'self' pour les
    // polices et images, une petite police intégrée en base64 serait bloquée.
    assetsInlineLimit: 0,
  },
});
