import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Packaged-app smoke test.
 *
 * Launches release/win-unpacked/Lumen.exe with the DevTools protocol, waits for
 * the renderer, verifies React mounted, and saves a screenshot. Run after
 * `npm run pack:win`. It checks the things a dev run cannot: asar paths, the
 * bundled sql.js WASM, preload loading from file:// and the production CSP.
 */

const root = process.cwd();
const exe = path.join(root, 'release', 'win-unpacked', 'Lumen.exe');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });

if (!fs.existsSync(exe)) {
  console.error(`[smoke:packaged] Missing ${exe}. Run "npm run pack:win" first.`);
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(url, timeoutMs = 45_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      /* not ready */
    }
    await sleep(400);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const app = spawn(exe, ['--remote-debugging-port=9223'], {
  cwd: path.dirname(exe),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let appLog = '';
app.stdout.on('data', (data) => {
  appLog += data.toString();
});
app.stderr.on('data', (data) => {
  appLog += data.toString();
});

let socket = null;
let exitCode = 0;

try {
  await waitFor('http://127.0.0.1:9223/json/list');
  let page = null;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json();
    page = targets.find((target) => target.type === 'page' && !String(target.url).startsWith('devtools://'));
    if (page) break;
    await sleep(400);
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
        message.params.args.map((arg) => arg.value ?? arg.description ?? '').filter(Boolean).join(' '),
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
  await sleep(4000);

  const evaluation = await call('Runtime.evaluate', {
    expression: `(() => ({
      title: document.title,
      url: location.href,
      rootChildren: document.getElementById('root')?.children.length ?? 0,
      text: (document.body.innerText || '').slice(0, 800),
      bridge: typeof window.lumen,
      theme: document.documentElement.dataset.theme
    }))()`,
    returnByValue: true,
  });
  const value = evaluation.result.value;
  const screenshot = await call('Page.captureScreenshot', { format: 'png' });
  const screenshotPath = path.join(artifacts, 'ui-packaged.png');
  fs.writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));

  // Exercise the real services through the preload bridge. Every workspace's
  // backend is hit at least once: notes, documents, projects, study, chat,
  // bookmarks, settings, privacy and shortcuts. Created rows are removed again.
  const apiCheck = await call('Runtime.evaluate', {
    expression: `(async () => {
      const api = window.lumen;
      const checks = {};
      const errors = [];
      const attempt = async (name, fn) => {
        try { checks[name] = await fn(); } catch (error) { errors.push(name + ': ' + (error && error.message ? error.message : String(error))); checks[name] = false; }
      };

      let noteId = null;
      await attempt('notes', async () => {
        const note = await api.notes.save({ title: 'Smoke note', content: 'round trip', folder: 'Smoke', tags: ['smoke'] });
        noteId = note.id;
        const list = await api.notes.list('round trip');
        const found = list.some((n) => n.id === note.id);
        await api.notes.save({ id: note.id, title: 'Smoke note v2', content: 'updated', folder: 'Smoke', tags: [] });
        const updated = (await api.notes.list('updated')).find((n) => n.id === note.id);
        const folders = await api.notes.folders();
        await api.notes.remove(note.id);
        const gone = !(await api.notes.list()).some((n) => n.id === note.id);
        return found && updated && updated.title === 'Smoke note v2' && folders.some((f) => f.folder === 'Smoke') && gone;
      });

      await attempt('documents', async () => {
        const doc = await api.documents.import({ name: 'Smoke doc.txt', mime: 'text/plain', size: 64, pages: ['A B-tree index speeds up range queries.', 'MVCC lets readers avoid writers.'] });
        const retrieved = await api.documents.retrieve('index range', [doc.id], 5);
        const detail = await api.documents.get(doc.id);
        await api.documents.remove(doc.id);
        return retrieved.length > 0 && retrieved[0].chunk.page === 1 && detail.chunks.length === 2 && detail.document.name === 'Smoke doc.txt';
      });

      let projectId = null;
      await attempt('projects', async () => {
        const project = await api.projects.save({ name: 'Smoke project', description: 'temporary' });
        projectId = project.id;
        const note = await api.notes.save({ title: 'Project note', content: 'x' });
        await api.projects.addItem({ projectId: project.id, kind: 'note', refId: note.id, title: note.title });
        const items = await api.projects.items(project.id);
        const listed = (await api.projects.list()).some((p) => p.id === project.id);
        await api.projects.remove(project.id);
        projectId = null;
        await api.notes.remove(note.id);
        return listed && items.length === 1 && items[0].refId === note.id;
      });

      await attempt('study', async () => {
        const subject = await api.study.createSubject('Smoke subject', 'indigo');
        const card = await api.study.saveCard({ subjectId: subject.id, question: 'What is ACID?', answer: 'Transaction guarantees.' });
        const graded = await api.study.gradeCard(card.id, true);
        const quiz = await api.study.saveQuiz({ subjectId: subject.id, title: 'Smoke quiz', questions: [{ question: 'Pick A', options: ['A', 'B'], answerIndex: 0, explanation: 'A.' }] });
        const attemptOk = await api.study.recordAttempt(quiz.id, 1, 1);
        const goal = await api.study.saveGoal({ subjectId: subject.id, title: 'Smoke goal', target: 5, progress: 1 });
        const revision = await api.study.saveRevision({ subjectId: subject.id, title: 'Smoke revision', note: 'review' });
        const counts = {
          cards: (await api.study.cards({ subjectId: subject.id })).length,
          quizzes: (await api.study.quizzes(subject.id)).length,
          goals: (await api.study.goals()).some((g) => g.id === goal.id),
          revision: (await api.study.revision()).some((r) => r.id === revision.id),
        };
        await api.study.deleteCard(card.id);
        await api.study.deleteQuiz(quiz.id);
        await api.study.deleteGoal(goal.id);
        await api.study.deleteRevision(revision.id);
        await api.study.deleteSubject(subject.id);
        const empty = (await api.study.subjects()).every((s) => s.id !== subject.id);
        return counts.cards === 1 && counts.quizzes === 1 && counts.goals && counts.revision && attemptOk && graded.box === 2 && empty;
      });

      await attempt('chat', async () => {
        const conv = await api.chat.create({ workspace: 'chat', provider: 'openai', model: 'gpt-4o-mini' });
        await api.chat.rename(conv.id, 'Smoke conversation');
        await api.chat.pin(conv.id, true);
        const list = await api.chat.list('Smoke conversation');
        await api.chat.remove(conv.id);
        const gone = (await api.chat.list()).every((c) => c.id !== conv.id);
        return list.some((c) => c.id === conv.id) && gone;
      });

      await attempt('bookmarks', async () => {
        await api.browser.saveBookmark('https://example.com/smoke', 'Smoke bookmark');
        const found = (await api.browser.bookmarks()).find((b) => b.url === 'https://example.com/smoke');
        if (found) await api.browser.deleteBookmark(found.id);
        return Boolean(found);
      });

      await attempt('settings', async () => {
        const before = await api.settings.get();
        const updated = await api.settings.update({ temperature: 0.31 });
        const restored = await api.settings.update({ temperature: before.temperature });
        return updated.temperature === 0.31 && restored.temperature === before.temperature;
      });

      await attempt('privacy', async () => {
        const stats = await api.privacy.stats();
        return typeof stats.databaseBytes === 'number' && stats.notes >= 0;
      });

      await attempt('providers', async () => {
        const list = await api.providers.list();
        return list.length === 9 && list.every((p) => typeof p.hasKey === 'boolean');
      });

      await attempt('shortcuts', async () => {
        const result = await api.shortcuts.validate([{ action: 'newChat', accelerator: 'CommandOrControl+N' }, { action: 'newChat', accelerator: 'CommandOrControl+N' }]);
        return Array.isArray(result.conflicts);
      });

      await attempt('captures', async () => Array.isArray(await api.capture.list()));

      return { checks, errors };
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  const apiValue = apiCheck.result.value;

  // Click through every workspace and make sure each one renders content
  // without hitting the boot-error screen.
  const tourCheck = await call('Runtime.evaluate', {
    expression: `(async () => {
      const labels = ['AI Chat','Coding','DSA Lab','Study','Notes','Documents','Browser','Screen Context','Projects','History','Models','Privacy','Settings'];
      const results = {};
      for (const label of labels) {
        const button = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === label);
        if (!button) { results[label] = { ok: false, reason: 'sidebar button missing' }; continue; }
        button.click();
        await new Promise((resolve) => setTimeout(resolve, 400));
        const text = document.body.innerText || '';
        const crashed = /Something went wrong|Could not start Lumen/i.test(text);
        results[label] = { ok: text.length > 120 && !crashed, length: text.length, crashed };
      }
      const chat = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'AI Chat');
      if (chat) chat.click();
      return results;
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  const tourValue = tourCheck.result.value;

  console.log(
    JSON.stringify(
      { ...value, api: apiValue, tour: tourValue, consoleErrors, screenshot: screenshotPath },
      null,
      2,
    ),
  );

  if (!value || value.rootChildren === 0) throw new Error('React did not mount (#root is empty).');
  if (value.bridge !== 'object') throw new Error('Preload bridge is missing.');
  const failedChecks = Object.entries(apiValue?.checks ?? {}).filter(([, ok]) => ok !== true);
  if (failedChecks.length > 0) {
    throw new Error(`API self-test failed: ${failedChecks.map(([name]) => name).join(', ')}`);
  }
  const failedWorkspaces = Object.entries(tourValue ?? {}).filter(([, result]) => result?.ok !== true);
  if (failedWorkspaces.length > 0) {
    throw new Error(`Workspace tour failed: ${failedWorkspaces.map(([name]) => name).join(', ')}`);
  }
  if (consoleErrors.length > 0) {
    console.error('[smoke:packaged] console errors were reported; review the list above.');
    exitCode = 1;
  }
} catch (error) {
  console.error(`[smoke:packaged] ${error instanceof Error ? error.message : String(error)}`);
  if (appLog.trim()) console.error(`[smoke:packaged] app output:\n${appLog.trim().slice(-4000)}`);
  exitCode = 1;
} finally {
  try {
    socket?.close();
  } catch {
    /* ignore */
  }
  if (app.pid) spawn('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  await sleep(700);
  process.exit(exitCode);
}
