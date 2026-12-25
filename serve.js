import { createServer } from 'vite';
import { startApiServer } from './server/index.js';

// The development server, for this machine only. "npm start" serves the built app.
await startApiServer(3001).catch((err) => console.error('Could not start the API:', err.message));

const server = await createServer({
  server: {
    port: 5173,
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:3001' }
  }
});

await server.listen();
console.log('CivicPulse GIS Server listening at http://localhost:5173');
