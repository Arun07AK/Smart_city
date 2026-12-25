// Runs the real app screen without a browser. The API is a small stand-in inside
// this file, the charts are left out, and the map only says what it points at.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const leftOut = /components\/(InteractiveMap|PriorityCharts)$/;
let vite, h, createRoot, App, sample, root, scrolledTo;

before(async () => {
  const window = new Window({ url: 'http://localhost:5173' });
  for (const key of Object.getOwnPropertyNames(window)) {
    if (!(key in globalThis)) globalThis[key] = window[key];
  }
  Object.assign(globalThis, {
    window, document: window.document, File: window.File, Event: window.Event, scrollTo() {}
  });
  window.scrollTo = () => {};
  window.Element.prototype.scrollIntoView = function () { scrolledTo = this.id; };

  vite = await createServer({
    configFile: false,
    logLevel: 'error',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [react(), {
      name: 'leave-out-map-and-charts',
      enforce: 'pre',
      resolveId: (id) => (leftOut.test(id) ? '\0left-out' : null),
      load: (id) => (id === '\0left-out' ? 'export default (props) => props.focusedLocation?.title ?? null' : null)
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

let answerToSave;
async function openApp() {
  let files = [];
  answerToSave = () => Response.json({ id: 7 }, { status: 201 });
  globalThis.fetch = async (url, { method } = {}) => {
    if (url === '/api/me') return Response.json({ user: { fullName: 'Test User', role: 'Planner' } });
    if (method !== 'POST') return Response.json({ files });
    const answer = await answerToSave();
    if (answer.ok) files = [{ id: 7, name: 'delhi.geojson', featureCount: 4 }];
    return answer;
  };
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
// Buildings and a road in Delhi, far from the sample's Patiala.
const delhiFile = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    ...[0, 1, 2].map((i) => ({
      type: 'Feature', properties: { building: 'yes' },
      geometry: { type: 'Polygon', coordinates: [[[77.2 + i / 1000, 28.6], [77.2005 + i / 1000, 28.6], [77.2, 28.601], [77.2 + i / 1000, 28.6]]] }
    })),
    { type: 'Feature', properties: { highway: 'primary' }, geometry: { type: 'LineString', coordinates: [[77.2, 28.6], [77.21, 28.61]] } }
  ]
});
const upload = async (name = 'delhi.geojson') => {
  button('Upload GeoJSON')?.click();
  const input = await until(() => document.querySelector('input[type=file]'), 'the upload page');
  Object.defineProperty(input, 'files', { value: [new File([delhiFile], name)] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => document.querySelector('main')?.textContent.includes(name), 'the uploaded file on the dashboard');
};
const notWorkedOut = 'not worked out for uploaded files yet';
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

test('upload: nothing from the sample is shown as a result of the file', async () => {
  await openSample();
  const { detectedIssues: issues, recommendations } = sample;
  button('Locate').click();
  await until(() => screen().split(issues[0].problem).length > 2, 'the map pointing at a sample issue');

  await upload();
  const fromSample = [
    ...issues.flatMap((i) => [i.problem, i.location]),
    ...recommendations.flatMap((r) => [r.problemDetected, r.location, r.reason, r.suggestedAction]),
    'Rajindra', 'Feeder 14', 'Total Issues Detected', 'Issues Detected (', 'Recommendations (', 'Severity', '% REACH',
    'Patiala Sector 4 Core', 'Sector 4B', 'Eastern', 'September 2026'
  ];
  const leaks = () => fromSample.filter((text) => screen().includes(text));

  assert.deepEqual(leaks(), [], 'sample results on the dashboard');
  assert.match(screen(), /Buildings3 items.*Roads1 items/);
  for (const tab of ['Detected Issues', 'Recommendations', 'Priority Visuals']) {
    [...document.querySelectorAll('#tabbed-details-section button')].find((b) => b.textContent.includes(tab)).click();
    await until(() => document.querySelector('#tabbed-details-section').textContent.includes(notWorkedOut), `the note under ${tab}`);
    assert.deepEqual(leaks(), [], `sample results under ${tab}`);
  }
  assert.match(document.querySelector('aside').textContent, /Infrastructure IssuesRecommendationsPriority/);

  document.querySelector('button[title=Notifications]').click();
  await until(() => document.querySelector('header').textContent.includes(notWorkedOut), 'the note under Alerts');
  assert.deepEqual(leaks(), [], 'sample results in the alerts');

  button('Analysis History').click();
  await until(() => screen().includes('Patiala Sector 4 Analysis'), 'the history tab');
  assert.match(document.querySelector('#history-section').textContent, /Sample data/);
});

test('upload: the report and its download say that results are not worked out', async () => {
  await openSample();
  await upload();
  button('Export').click();
  const report = await until(() => document.querySelector('.fixed.inset-0'), 'the report');
  assert.match(report.textContent, /3 structural footprints detected/);
  assert.match(report.textContent, new RegExp(notWorkedOut));
  assert.doesNotMatch(report.textContent, /Total Deficits|Severity|Rajindra|September 2026|prioritized/);

  let saved;
  URL.createObjectURL = (blob) => { saved = blob; return 'blob:report'; };
  URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = () => {};
  button('Download JSON').click();
  const json = JSON.parse(await saved.text());
  assert.equal(json.studyArea, 'delhi');
  assert.equal(json.dataAvailability.buildings.count, 3);
  assert.match(json.note, new RegExp(notWorkedOut));
  for (const key of ['summary', 'detectedIssues', 'recommendations']) assert.equal(json[key], undefined, key);
});

test('upload: choosing a study area goes back to the sample, not a renamed upload', async () => {
  await openSample();
  await upload();
  [...document.querySelectorAll('header button')].find((b) => b.querySelector('.lucide-layers')).click();
  (await until(() => button('Metropolitan Zone East'), 'the area list')).click();
  await until(() => screen().includes('metro_zone_east_density.geojson'), 'the study area');
  assert.doesNotMatch(document.querySelector('aside').textContent, /delhi/);
  assert.equal(cardCount('Total Issues Detected'), sample.detectedIssues.length);
});

const chosenFile = () => document.querySelector('#dataset-select').selectedOptions[0]?.textContent;

test('save: a file that is too big to save says so, and is not called the sample', async () => {
  await openSample();
  answerToSave = () => new Response('<html>Payload Too Large</html>', { status: 413 });
  await upload();
  const message = await until(() => document.querySelector('[role=alert]')?.textContent, 'a message');
  assert.match(message, /"delhi\.geojson" was not saved.*over 50 MB/);
  assert.match(chosenFile(), /^delhi\.geojson.*not saved/);
});

test('save: any other failure is shown with its reason, and goes away with the next file', async () => {
  await openSample();
  answerToSave = () => Response.json({ error: 'Session expired' }, { status: 401 });
  await upload();
  assert.match(await until(() => document.querySelector('[role=alert]')?.textContent, 'a message'), /was not saved.*Session expired/);

  answerToSave = () => Response.json({ id: 7 }, { status: 201 });
  await upload();
  await until(() => /4 features/.test(chosenFile()), 'the saved file in the list');
  assert.equal(document.querySelector('[role=alert]'), null);
});

test('save: going back to the sample while a file is being saved stays on the sample', async () => {
  await openSample();
  let finishSaving;
  answerToSave = () => new Promise((resolve) => { finishSaving = () => resolve(Response.json({ id: 7 }, { status: 201 })); });
  await upload();
  button('Upload GeoJSON').click();
  (await until(() => button('sample dataset'), 'the sample button')).click();
  await until(() => button('Detected Issues ('), 'the sample on the dashboard');
  finishSaving();
  await until(() => /delhi\.geojson/.test(document.querySelector('#dataset-select').textContent), 'the saved file in the list');
  assert.match(chosenFile(), /^Sample/);
});

const menu = (label) => [...document.querySelectorAll('aside button')].find((b) => b.textContent.includes(label));
const openTab = () => document.querySelector('#tabbed-details-section button.bg-blue-600')?.textContent ?? '';

for (const [link, section, tab] of [
  ['Map Analysis', 'interactive-map-section'],
  ['Infrastructure Issues', 'tabbed-details-section', 'Detected Issues'],
  ['Recommendations', 'tabbed-details-section', 'Recommendations'],
  ['Priority Visuals', 'tabbed-details-section', 'Priority Visuals'],
  ['Analysis History', 'tabbed-details-section', 'Analysis History']
]) {
  test(`menu: "${link}" works from the Saved Files page`, async () => {
    await openSample();
    menu('Saved Files').click();
    await until(() => !document.getElementById(section), 'the Saved Files page');
    scrolledTo = null;
    menu(link).click();
    await until(() => document.getElementById(section), `the dashboard after "${link}"`);
    assert.equal(scrolledTo, section);
    if (tab) await until(() => openTab().startsWith(tab), `the ${tab} tab`);
  });
}

test('the "View solutions" card opens the Recommendations tab', async () => {
  await openSample();
  assert.match(openTab(), /^Detected Issues/);
  button('View solutions').click();
  await until(() => openTab().startsWith('Recommendations'), 'the Recommendations tab');
  assert.equal(scrolledTo, 'tabbed-details-section');
});
