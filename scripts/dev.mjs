import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { buildMain } from './build-main.mjs';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const server = await createServer({ configFile: 'vite.config.ts' });
await server.listen();
server.printUrls();
const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5273/';

await buildMain();

let child = null;
let restarting = false;

function launch() {
  child = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: url, NODE_ENV: 'development' },
  });
  child.on('close', (code) => {
    if (!restarting) {
      server.close();
      process.exit(code ?? 0);
    }
  });
}

function restart() {
  if (!child) return launch();
  restarting = true;
  child.kill();
  child = null;
  setTimeout(() => {
    restarting = false;
    launch();
  }, 250);
}

launch();

// Rebuild main/preload on change and restart the app shell.
const { watch } = await import('node:fs');
let timer = null;
watch('src/main', { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      await buildMain();
      console.log('[dev] main rebuilt, restarting electron');
      restart();
    } catch (error) {
      console.error('[dev] main build failed', error);
    }
  }, 200);
});
watch('src/preload', { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      await buildMain();
      console.log('[dev] preload rebuilt, restarting electron');
      restart();
    } catch (error) {
      console.error('[dev] preload build failed', error);
    }
  }, 200);
});

process.on('SIGINT', () => {
  child?.kill();
  server.close();
  process.exit(0);
});
