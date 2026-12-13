import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// Relative URLs, so the page works under GitHub Pages' /lyra-studio/ and on a domain of its own.
export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
});
