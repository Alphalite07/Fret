import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'offline-html-head-cleanup',
      transformIndexHtml(html) {
        // Inline the brand favicon as a data URI so the standalone file
        // carries its icon with zero external asset references.
        const faviconDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          readFileSync(new URL('./public/favicon.svg', import.meta.url), 'utf8'),
        )}`;
        return html
          .replace('href="./favicon.svg"', `href="${faviconDataUri}"`)
          .replace(/\s*<link\b[^>]*(?:rel="(?:manifest|preconnect|stylesheet)")[^>]*>/gi, '');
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
