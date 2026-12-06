import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // `dependencies` (onnxruntime-node, a native module) stay external; everything else is bundled.
  main: {},
  preload: {
    build: {
      // The editor preload is sandboxed and can't require() shared chunks or packages: one standalone
      // file per entry, with its dependencies bundled.
      isolatedEntries: true,
      externalizeDeps: false,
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
    plugins: [vue(), tailwindcss()],
    // The AudioWorklet is loaded with addModule(), which takes ES modules.
    worker: { format: 'es' },
  },
});
