import test, { before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import User from '../../models/User.js';
import app from '../../app.js';
import {
  clearMongoDatabase,
  startInMemoryMongo,
  stopInMemoryMongo,
} from './helpers/memoryMongo.js';

let mongod;
let server;
let baseUrl;
let idCounter = 0;

function uniqueEmail(prefix = 'user') {
  idCounter += 1;
  return `${prefix}${Date.now()}_${idCounter}@example.com`;
}

before(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-db-secret';
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '8.2.1';
  mongod = await startInMemoryMongo();

  server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  await clearMongoDatabase();
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
  await stopInMemoryMongo(mongod);
});

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const raw = await response.text();

  let body = raw;
  try {
    body = JSON.parse(raw);
  } catch {
    // Keep raw response for non-JSON payloads.
  }

  return { response, body };
}

test('register persists a user with a hashed password and returns a token', async () => {
  const email = uniqueEmail('register');
  const payload = {
    name: 'DB Test User',
    email,
    password: 'secret123',
    role: 'jobseeker',
  };

  const { response, body } = await request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  assert.equal(response.status, 201);
  assert.equal(body.user.email, email);
  assert.match(body.message, /Registration successful/i);
  assert.equal(typeof body.token, 'string');

  const user = await User.findOne({ email });
  assert.ok(user);
  assert.notEqual(user.password, payload.password);
  assert.equal(await user.comparePassword(payload.password), true);
});

test('email and password login returns a token usable by auth/me', async () => {
  const email = uniqueEmail('login');
  const password = 'secret123';
  await User.create({
    name: 'Login User',
    email,
    password,
    role: 'jobseeker',
  });

  const loginRes = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginRes.response.status, 200);
  assert.equal(loginRes.body.user.email, email);
  assert.equal(typeof loginRes.body.token, 'string');

  const meRes = await request('/auth/me', {
    headers: { Authorization: `Bearer ${loginRes.body.token}` },
  });
  assert.equal(meRes.response.status, 200);
  assert.equal(meRes.body.email, email);
  assert.equal(meRes.body.role, 'jobseeker');
  assert.equal('password' in meRes.body, false);
});
