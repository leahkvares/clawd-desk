import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { bridgething, daemonProxy } from './scripts/bridgething';

// preact keeps the bundle small for the car thing's cpu; the source stays react-flavoured
export default defineConfig(async ({ command }) => ({
  plugins: [preact(), bridgething()],
  resolve: { dedupe: ['preact'] },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: command === 'serve' ? { host: true, proxy: await daemonProxy() } : {},
}));
