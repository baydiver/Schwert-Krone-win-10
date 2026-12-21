import { defineConfig } from 'vite';

// base './' damit die gebaute Seite auch per file:// (Electron) geladen werden kann.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
