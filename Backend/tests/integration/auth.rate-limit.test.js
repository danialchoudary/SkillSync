import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import app from '../../app.js';

let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (!server) return;
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

async function request(path, clientIp) {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': clientIp,
    },
    body: JSON.stringify({}),
  });
}

test('login is rate-limited by client IP after 10 attempts in the window', async () => {
  const clientIp = '198.51.100.101';

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await request('/auth/login', clientIp);
    assert.equal(response.status, 400, `attempt ${attempt + 1} should reach login validation`);
  }

  const limitedResponse = await request('/auth/login', clientIp);
  assert.equal(limitedResponse.status, 429);
  assert.deepEqual(await limitedResponse.json(), {
    error: 'Too many login attempts. Please try again later.',
  });
});

test('registration is rate-limited by client IP after 5 attempts in the window', async () => {
  const clientIp = '198.51.100.102';

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await request('/auth/register', clientIp);
    assert.equal(response.status, 400, `attempt ${attempt + 1} should reach registration validation`);
  }

  const limitedResponse = await request('/auth/register', clientIp);
  assert.equal(limitedResponse.status, 429);
  assert.deepEqual(await limitedResponse.json(), {
    error: 'Too many registration attempts. Please try again later.',
  });
});
