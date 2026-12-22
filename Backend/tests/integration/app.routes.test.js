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
  if (!server) {
    return;
  }

  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const raw = await response.text();

  let body = raw;
  try {
    body = JSON.parse(raw);
  } catch {
    // Keep raw text for non-JSON responses.
  }

  return { response, body };
}

test('GET / returns API health text', async () => {
  const { response, body } = await request('/');

  assert.equal(response.status, 200);
  assert.equal(body, 'API is running');
});

test('GET /api/hello returns 401 when token is missing', async () => {
  const { response, body } = await request('/api/hello');

  assert.equal(response.status, 401);
  assert.equal(body.error, 'No token provided');
});

test('GET /api/hello returns 401 when bearer token is invalid', async () => {
  const { response, body } = await request('/api/hello', {
    headers: {
      Authorization: 'Bearer definitely-not-a-valid-jwt',
    },
  });

  assert.equal(response.status, 401);
  assert.equal(body.error, 'Invalid token');
});

test('CORS allows the configured production origin and rejects untrusted Vercel origins', async () => {
  const previousFrontendUrl = process.env.FRONTEND_URL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.FRONTEND_URL = 'https://skillsync.example.com';
  process.env.NODE_ENV = 'production';

  try {
    const trusted = await request('/', {
      headers: { Origin: process.env.FRONTEND_URL },
    });
    assert.equal(trusted.response.headers.get('access-control-allow-origin'), process.env.FRONTEND_URL);
    assert.equal(trusted.response.headers.get('access-control-allow-credentials'), 'true');

    const untrusted = await request('/', {
      headers: { Origin: 'https://attacker-skill-sync.vercel.app' },
    });
    assert.equal(untrusted.response.headers.get('access-control-allow-origin'), null);

    const localhost = await request('/', {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(localhost.response.headers.get('access-control-allow-origin'), null);
  } finally {
    if (typeof previousFrontendUrl === 'undefined') {
      delete process.env.FRONTEND_URL;
    } else {
      process.env.FRONTEND_URL = previousFrontendUrl;
    }
    if (typeof previousNodeEnv === 'undefined') {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previousNodeEnv;
    }
  }
});

test('Unknown routes return JSON 404 payload', async () => {
  const { response, body } = await request('/this-route-does-not-exist');

  assert.equal(response.status, 404);
  assert.equal(body.error, 'Resource not found');
  assert.equal(typeof body.timestamp, 'string');
});
