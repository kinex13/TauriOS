import { preview } from 'vite';
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
try {
  process.env.LIFEOS_TEST_URL = 'http://127.0.0.1:' + server.httpServer.address().port;
  await import('../tests/controls-smoke.mjs');
  await import('../tests/ui-smoke.mjs');
} finally {
  await server.close();
}
