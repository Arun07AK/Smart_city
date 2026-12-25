// Runs the real app screen without a browser: the map and charts are left out,
// and the API is a small stand-in inside this file.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const leftOut = /components\/(InteractiveMap|PriorityCharts)$/;
let vite, h, createRoot, App, sample, root;

before(async () => {
  const window = new Window({ url: 'http://localhost:5173' });
  for (const key of Object.getOwnPropertyNames(window)) {
    if (!(key in globalThis)) globalThis[key] = window[key];
  }
  Object.assign(globalThis, {
    window, document: window.document, File: window.File, Event: window.Event, scrollTo() {}
  });
  window.scrollTo = () => {};

  vite = await createServer({
    configFile: false,
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [react(), {
      name: 'leave-out-map-and-charts',
      enforce: 'pre',
      resolveId: (id) => (leftOut.test(id) ? '\0left-out' : null),
      load: (id) => (id === '\0left-out' ? 'export default () => null' : null)
    }]
  });
  ({ createElement: h } = await import('react'));
  ({ createRoot } = await import('react-dom/client'));
  App = (await vite.ssrLoadModule('/src/App.jsx')).default;
  sample = await vite.ssrLoadModule('/src/data/sampleDatasets.js');
});
after(() => vite.close());
afterEach(() => root?.unmount());

const screen = () => document.body.textContent.replace(/\s+/g, ' ');
const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.includes(label));

// Wait for something to be true, however slow the machine is.
async function until(check, what) {
  for (const end = Date.now() + 60_000; Date.now() < end;) {
    const found = check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`never happened: ${what}\nScreen: ${screen()}`);
}

async function openApp() {
  globalThis.fetch = async (url) => Response.json(
    url === '/api/me' ? { user: { fullName: 'Test User', role: 'Planner' } } : { files: [] }
  );
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root'));
  root.render(h(App));
  await until(() => document.querySelector('input[type=file]'), 'the upload page');
}

const openSample = async () => {
  await openApp();
  (await until(() => button('sample dataset'), 'the sample button')).click();
  await until(() => button('Detected Issues ('), 'the dashboard');
};
const cardCount = (title) => Number(button(title).querySelector('.text-2xl').textContent);

test('sample: every count matches the list it describes', async () => {
  await openSample();
  const { detectedIssues: issues, recommendations } = sample;
  const priority = (p) => issues.filter((i) => i.priority === p).length;
  const category = (c) => issues.filter((i) => i.category === c).length;

  assert.deepEqual(
    ['Total Issues Detected', 'High Priority', 'Medium Priority', 'Low Priority'].map(cardCount),
    [issues.length, priority('HIGH'), priority('MEDIUM'), priority('LOW')]
  );
  const sidebar = document.querySelector('aside').textContent;
  assert.match(sidebar, new RegExp(`Infrastructure Issues${issues.length}Recommendations${recommendations.length}`));
  assert.match(screen(), new RegExp(`${recommendations.length} Generated`));
  assert.match(screen(), new RegExp(`${category('Water & Drainage')} Issues Detected`));
  assert.match(screen(), new RegExp(`${category('Healthcare')} Potential Gaps Detected.*${category('Education')} Potential Gaps Detected`));

  button('Analysis History').click();
  await until(() => screen().includes('Patiala Sector 4 Analysis'), 'the history tab');
  assert.match(screen(), new RegExp(`Patiala Sector 4 Analysis.*?Recommendations:${recommendations.length}Issues Detected:${issues.length}`));
});
