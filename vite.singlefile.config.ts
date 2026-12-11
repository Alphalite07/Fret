import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offline-html-head-cleanup',
      transformIndexHtml(html) {
        return html.replace(/\s*<link\b[^>]*(?:rel="(?:icon|manifest|preconnect|stylesheet)")[^>]*>/gi, '');
      },
    },
    viteSingleFile(),
  ],
  build: {
    outDir: 'dist-html',
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
  },
});
