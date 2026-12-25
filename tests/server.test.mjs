// Starts the real server from a temporary copy, so that it never touches the
// accounts and files saved in server/data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'civicpulse-'));

before(() => {
  fs.mkdirSync(path.join(copy, 'server'));
  for (const file of ['package.json', 'server/index.js', 'server/start.js']) {
    fs.copyFileSync(path.join(repo, file), path.join(copy, file));
  }
  fs.symlinkSync(path.join(repo, 'node_modules'), path.join(copy, 'node_modules'), 'junction');
  fs.mkdirSync(path.join(copy, 'dist'));
  fs.writeFileSync(path.join(copy, 'dist', 'index.html'), 'the built page');
});
after(() => fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }));

test('the API listens on this machine only', async () => {
  const { startApiServer } = await import(pathToFileURL(path.join(copy, 'server/index.js')));
  const server = await startApiServer(0);
  try {
    assert.equal(server.address().address, '127.0.0.1');
    await assert.rejects(startApiServer(server.address().port), { code: 'EADDRINUSE' });
  } finally {
    server.close();
  }
});

// What "npm start" runs after the build. Port 0 means any free port.
async function start(...args) {
  const child = spawn(process.execPath, ['server/start.js', ...args], {
    cwd: copy, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit']
  });
  let output = '';
  for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
    output += chunk;
    if (/localhost:\d+.*\n/.test(output)) break;
  }
  return {
    port: output.match(/localhost:(\d+)/)[1],
    output,
    stop: async () => { child.kill(); if (child.exitCode === null && child.signalCode === null) await once(child, 'exit'); }
  };
}
const networkAddress = Object.values(os.networkInterfaces()).flat()
  .find((a) => a.family === 'IPv4' && !a.internal)?.address;

test('npm start serves the built page, sign-in and saved files', async () => {
  const app = await start();
  const url = `http://127.0.0.1:${app.port}`;
  const send = (path, method, body, cookie) => fetch(url + path, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) }
  });
  try {
    assert.equal(await (await fetch(url + '/')).text(), 'the built page');
    assert.equal((await fetch(url + '/server/index.js')).status, 404);
    assert.equal((await fetch(url + '/api/files')).status, 401);
    if (networkAddress) await assert.rejects(fetch(`http://${networkAddress}:${app.port}/`));

    const account = { fullName: 'Test User', email: 'test@example.com', password: 'password1' };
    assert.equal((await send('/api/signup', 'POST', account)).status, 201);
    const login = await send('/api/login', 'POST', account);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await send('/api/me', 'GET', null, cookie)).json()).user.fullName, 'Test User');

    const geojson = { type: 'FeatureCollection', features: [] };
    const { id } = await (await send('/api/files', 'POST', { name: 'a.geojson', geojson }, cookie)).json();
    assert.deepEqual((await (await send('/api/files/' + id, 'GET', null, cookie)).json()).geojson, geojson);

    // The app shows its "over 50 MB" message for this answer.
    const tooBig = await send('/api/files', 'POST', { name: 'big.geojson', geojson: { features: ['x'.repeat(50 * 1024 * 1024)] } }, cookie);
    assert.equal(tooBig.status, 413);
  } finally {
    await app.stop();
  }
});

test('npm start -- --host opens it to the network', async () => {
  const app = await start('--host');
  try {
    assert.match(app.output, /network/);
    if (networkAddress) assert.equal((await fetch(`http://${networkAddress}:${app.port}/`)).status, 200);
  } finally {
    await app.stop();
  }
});
