import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  main: {},
  preload: {
    build: {
      // The editor preload is sandboxed and can't require() shared chunks: one standalone file per entry.
      isolatedEntries: true,
      rolldownOptions: {
        input: { index: resolve('src/preload/index.ts'), export: resolve('src/preload/export.ts') },
      },
    },
  },
  renderer: {
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src') },
    },
    build: {
      rolldownOptions: {
        input: { index: resolve('src/renderer/index.html'), export: resolve('src/renderer/export.html') },
      },
    },
    plugins: [vue()],
    // The AudioWorklet is loaded with addModule(), which takes ES modules.
    worker: { format: 'es' },
  },
});
