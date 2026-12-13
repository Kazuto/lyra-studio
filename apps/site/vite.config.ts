import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Relative URLs, so the page works under GitHub Pages' /lyra-studio/ and on a domain of its own. The pictures
// and the demo video come from docs/images, served as they are: the dev server can't reach files outside
// the site by relative paths.
export default defineConfig({
  base: './',
  publicDir: '../../docs/images',
  plugins: [tailwindcss()],
});
