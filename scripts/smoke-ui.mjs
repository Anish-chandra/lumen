import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Headless UI smoke test.
 *
 * Starts Vite, launches the real Electron app with the Chrome DevTools
 * Protocol enabled, reloads the renderer, checks that React mounted without
 * boot errors, and saves a screenshot. This is a development aid: it does not
 * replace manually exercising the UI, but it catches blank screens and
 * preload/IPC wiring failures.
 */

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = process.cwd();
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function spawnNode(args, env) {
  return spawn(process.execPath, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function waitFor(url, timeoutMs = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      /* not ready */
    }
    await sleep(300);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const vite = spawnNode(
  [path.join(root, 'node_modules/vite/bin/vite.js'), '--port', '5273', '--strictPort'],
  {},
);
let viteLog = '';
vite.stdout.on('data', (data) => {
  viteLog += data.toString();
});
vite.stderr.on('data', (data) => {
  viteLog += data.toString();
});

let electron = null;
let socket = null;
let exitCode = 0;

try {
  await waitFor('http://localhost:5273/');
  electron = spawn(electronPath, ['.', '--remote-debugging-port=9222'], {
    cwd: root,
    env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5273/', NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let electronLog = '';
  electron.stdout.on('data', (data) => {
    electronLog += data.toString();
  });
  electron.stderr.on('data', (data) => {
    electronLog += data.toString();
  });

  await waitFor('http://127.0.0.1:9222/json/list');
  let page = null;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    page = targets.find((target) => target.type === 'page' && String(target.url).includes('5273'));
    if (page) break;
    await sleep(300);
  }
  if (!page) throw new Error('No renderer page appeared on the debugging port.');

  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to the renderer debugger.')), {
      once: true,
    });
  });

  let nextId = 0;
  const pending = new Map();
  const consoleErrors = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails?.text ?? 'Unknown exception');
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      consoleErrors.push(message.params.entry.text);
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(
        message.params.args
          .map((arg) => arg.value ?? arg.description ?? '')
          .filter(Boolean)
          .join(' '),
      );
    }
  });

  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  await call('Runtime.enable');
  await call('Log.enable');
  await call('Page.enable');
  await call('Page.reload', { ignoreCache: true });
  await sleep(5000);

  const evaluation = await call('Runtime.evaluate', {
    expression: `(() => ({
      title: document.title,
      rootChildren: document.getElementById('root')?.children.length ?? 0,
      text: (document.body.innerText || '').slice(0, 1200),
      theme: document.documentElement.dataset.theme,
      url: location.href
    }))()`,
    returnByValue: true,
  });
  const value = evaluation.result.value;
  const screenshot = await call('Page.captureScreenshot', { format: 'png' });
  const screenshotPath = path.join(artifacts, 'ui-smoke.png');
  fs.writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));

  console.log(JSON.stringify({ ...value, consoleErrors, screenshot: screenshotPath }, null, 2));

  if (!value || value.rootChildren === 0) throw new Error('React did not mount (#root is empty).');
  if (/could not start|bootError/i.test(value.text) && /try again/i.test(value.text)) {
    throw new Error('The app rendered its boot-error screen.');
  }
  if (consoleErrors.length > 0) {
    console.error('[smoke] console errors were reported; review the list above.');
    exitCode = 1;
  }
} catch (error) {
  console.error(`[smoke] ${error instanceof Error ? error.message : String(error)}`);
  if (viteLog.trim()) console.error(`[smoke] vite output:\n${viteLog.trim()}`);
  exitCode = 1;
} finally {
  try {
    socket?.close();
  } catch {
    /* ignore */
  }
  if (electron?.pid) {
    spawn('taskkill', ['/PID', String(electron.pid), '/T', '/F'], { stdio: 'ignore' });
  }
  if (vite.pid) {
    spawn('taskkill', ['/PID', String(vite.pid), '/T', '/F'], { stdio: 'ignore' });
  }
  await sleep(500);
  process.exit(exitCode);
}
