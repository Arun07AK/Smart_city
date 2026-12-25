// Serves the built app and its API together. "npm start" builds first, then runs this.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApiServer } from './index.js';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const openToNetwork = process.argv.includes('--host');

const server = await startApiServer(
  Number(process.env.PORT ?? 5173),
  openToNetwork ? '0.0.0.0' : '127.0.0.1',
  dist
);
console.log(`CivicPulse is running at http://localhost:${server.address().port} (${
  openToNetwork ? 'open to your network' : 'this machine only'})`);
