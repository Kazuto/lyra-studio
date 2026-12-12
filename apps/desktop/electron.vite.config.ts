import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

/**
 * Lists the npm packages a build bundles in out/notices/<build>.json (their folders), for
 * scripts/third-party-notices.mjs. Packages a build only imports at runtime aren't in it.
 */
function bundledPackages(build: string): Plugin {
  return {
    name: 'lyra:bundled-packages',
    generateBundle(_options, bundle) {
      const folders = new Set<string>();

      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;

        for (const id of Object.keys(file.modules)) {
          const path = id.replaceAll('\\', '/').replace(/^\0/, '').split('?')[0]!;
          const at = path.lastIndexOf('/node_modules/');

          if (at < 0) continue;

          const rest = path.slice(at + '/node_modules/'.length).split('/');
          const name = rest[0]!.startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]!;

          folders.add(`${path.slice(0, at)}/node_modules/${name}`);
        }
      }

      mkdirSync(resolve('out/notices'), { recursive: true });
      writeFileSync(
        resolve(`out/notices/${build}.json`),
        `${JSON.stringify([...folders].sort(), null, 2)}\n`,
      );
    },
  };
}

export default defineConfig({
  // `dependencies` (onnxruntime-node, a native module) stay external; everything else is bundled.
  main: { plugins: [bundledPackages('main')] },
  preload: {
    plugins: [bundledPackages('preload')],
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
    plugins: [vue(), tailwindcss(), bundledPackages('renderer')],
    // The AudioWorklet is loaded with addModule(), which takes ES modules.
    worker: { format: 'es', plugins: () => [bundledPackages('worklet')] },
  },
});
