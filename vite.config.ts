import { defineConfig } from 'vite';

// Percorsi relativi: il sito funziona sotto qualunque cartella di GitHub Pages.
export default defineConfig({
  base: './',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
