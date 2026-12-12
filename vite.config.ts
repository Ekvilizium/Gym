import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {rollupOptions: {input: {next: 'next.html', showcase: 'ui/index.html'}}},
  plugins: [{
    name: 'offline-assets',
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((request,_response,next) => {
        if (request.url && /^\/next\/ui\/?(?:\?.*)?$/.test(request.url)) request.url = '/ui/index.html';
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request,_response,next) => {
        if (request.url && /^\/next\/ui\/?(?:\?.*)?$/.test(request.url)) {
          if (!request.url.split('?')[0].endsWith('/')) {
            _response.writeHead(302,{Location:'/next/ui/'}).end();
            return;
          }
          request.url = '/ui/index.html';
        }
        if (request.url?.startsWith('/next/assets/')) request.url = request.url.slice(5);
        next();
      });
    },
    transformIndexHtml(_, context) {
      if (!context.path.endsWith('/next.html')) return;
      return [
        {tag: 'link', attrs: {rel: 'manifest', href: './assets/gym.webmanifest'}, injectTo: 'head'},
        {tag: 'link', attrs: {rel: 'icon', href: './assets/gym-icon.svg', type: 'image/svg+xml'}, injectTo: 'head'},
        {tag: 'link', attrs: {rel: 'apple-touch-icon', href: './assets/gym-apple-touch.png'}, injectTo: 'head'},
      ];
    },
    generateBundle(_, bundle) {
      this.emitFile({type: 'asset', fileName: 'assets/gym-icon.svg', source: readFileSync('icon.svg')});
      this.emitFile({type: 'asset', fileName: 'assets/gym-apple-touch.png', source: readFileSync('src/assets/gym-apple-touch.png')});
      this.emitFile({type: 'asset', fileName: 'assets/Manrope-OFL.txt', source: readFileSync('src/assets/fonts/Manrope-OFL.txt')});
      this.emitFile({type: 'asset', fileName: 'assets/gym.webmanifest', source: JSON.stringify({
        name: 'Gym Tracker',
        short_name: 'Gym',
        start_url: '../',
        scope: '../',
        display: 'standalone',
        background_color: '#0b0b0c',
        theme_color: '#0b0b0c',
        icons: [
          {src: 'gym-icon.svg', sizes: 'any', type: 'image/svg+xml'},
          {src: 'gym-apple-touch.png', sizes: '180x180', type: 'image/png'},
        ],
      })});
      const files = Object.keys(bundle).filter(path => /\.(js|css|ttf)$/.test(path));
      this.emitFile({type: 'asset', fileName: 'assets/precache.json', source: JSON.stringify([
        ...files, 'assets/gym.webmanifest', 'assets/gym-icon.svg', 'assets/gym-apple-touch.png',
      ])});
    },
  }],
});
