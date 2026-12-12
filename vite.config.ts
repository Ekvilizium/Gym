import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {rollupOptions: {input: {next: 'next.html'}}},
  plugins: [{
    name: 'offline-assets',
    enforce: 'post',
    transformIndexHtml() {
      return [{
        tag: 'link',
        attrs: {rel: 'manifest', href: './assets/gym.webmanifest'},
        injectTo: 'head',
      }];
    },
    generateBundle(_, bundle) {
      this.emitFile({type: 'asset', fileName: 'assets/gym-icon.svg', source: readFileSync('icon.svg')});
      this.emitFile({type: 'asset', fileName: 'assets/gym.webmanifest', source: JSON.stringify({
        name: 'Gym Tracker',
        short_name: 'Gym',
        start_url: '../',
        scope: '../',
        display: 'standalone',
        icons: [{src: 'gym-icon.svg', sizes: 'any', type: 'image/svg+xml'}],
      })});
      const files = Object.keys(bundle).filter(path => /\.(js|css)$/.test(path));
      this.emitFile({type: 'asset', fileName: 'assets/precache.json', source: JSON.stringify([
        ...files, 'assets/gym.webmanifest', 'assets/gym-icon.svg',
      ])});
    },
  }],
});
