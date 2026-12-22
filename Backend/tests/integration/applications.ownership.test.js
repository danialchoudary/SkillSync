import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import app from '../../app.js';
import User from '../../models/User.js';
import Job from '../../models/Job.js';
import JobApplication from '../../models/JobApplication.js';
import Notification from '../../models/Notification.js';
import {
  clearMongoDatabase,
  startInMemoryMongo,
  stopInMemoryMongo,
} from './helpers/memoryMongo.js';

let mongod;
let server;
let baseUrl;
let idCounter = 0;

function uniqueEmail(prefix) {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}@example.com`;
}

function createBearerToken(userId) {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET);
}

async function request(path, user, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${createBearerToken(user._id)}`,
      ...options.headers,
    },
  });
}

async function createFixture() {
  const [recruiterA, recruiterB, jobSeeker] = await Promise.all([
    User.create({ name: 'Recruiter A', email: uniqueEmail('recruiter-a'), password: 'secret123', role: 'recruiter' }),
    User.create({ name: 'Recruiter B', email: uniqueEmail('recruiter-b'), password: 'secret123', role: 'recruiter' }),
    User.create({ name: 'Applicant', email: uniqueEmail('applicant'), password: 'secret123', role: 'jobseeker' }),
  ]);
  const job = await Job.create({
    title: 'Backend Engineer',
    company: 'Example Co',
    description: 'Build services',
    location: 'Remote',
    salary: '$100k',
    recruiter: recruiterA._id,
  });
  const application = await JobApplication.create({
    jobId: job._id,
    jobSeekerId: jobSeeker._id,
    coverLetter: 'Please consider my application.',
  });

  return { recruiterA, recruiterB, jobSeeker, job, application };
}

before(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-application-ownership-secret';
  process.env.MONGOMS_VERSION = process.env.MONGOMS_VERSION || '8.2.1';
  mongod = await startInMemoryMongo();
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await clearMongoDatabase();
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  await stopInMemoryMongo(mongod);
});

test('recruiter can list applicants for their own job', async () => {
  const { recruiterA, job, application } = await createFixture();

  const response = await request(`/applications/job/${job._id}`, recruiterA);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.length, 1);
  assert.equal(body[0]._id, application._id.toString());
});

test('recruiter cannot list applicants for another recruiter job', async () => {
  const { recruiterB, job } = await createFixture();

  const response = await request(`/applications/job/${job._id}`, recruiterB);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'Access denied' });
});

test('recruiter can update an application for their own job and notification is created', async () => {
  const { recruiterA, application, jobSeeker } = await createFixture();

  const response = await request(`/applications/${application._id}/status`, recruiterA, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'screening' }),
  });
  const body = await response.json();
  const persistedApplication = await JobApplication.findById(application._id);
  const notifications = await Notification.find({ recipient: jobSeeker._id });

  assert.equal(response.status, 200);
  assert.equal(body.status, 'screening');
  assert.equal(persistedApplication.status, 'screening');
  assert.equal(notifications.length, 1);
  assert.match(notifications[0].message, /updated to screening/i);
});

test('recruiter cannot update another recruiter application or create a notification', async () => {
  const { recruiterB, application, jobSeeker } = await createFixture();

  const response = await request(`/applications/${application._id}/status`, recruiterB, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'rejected' }),
  });
  const persistedApplication = await JobApplication.findById(application._id);
  const notificationCount = await Notification.countDocuments({ recipient: jobSeeker._id });

  assert.equal(response.status, 403);
  assert.equal(persistedApplication.status, 'applied');
  assert.equal(notificationCount, 0);
});

test('status validation and authorized updates retain their existing behavior', async () => {
  const { recruiterA, application } = await createFixture();

  const invalidResponse = await request(`/applications/${application._id}/status`, recruiterA, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'not-a-status' }),
  });
  assert.equal(invalidResponse.status, 400);
  assert.deepEqual(await invalidResponse.json(), { error: 'Invalid status.' });
  assert.equal((await JobApplication.findById(application._id)).status, 'applied');

  const legacyStatusResponse = await request(`/applications/${application._id}/status`, recruiterA, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'accepted' }),
  });
  const body = await legacyStatusResponse.json();
  assert.equal(legacyStatusResponse.status, 200);
  assert.equal(body.status, 'hired');
  assert.equal((await JobApplication.findById(application._id)).status, 'hired');
});

test('normal job update cannot change ownership but still updates job details', async () => {
  const { recruiterA, recruiterB, job } = await createFixture();

  const response = await request(`/jobs/${job._id}`, recruiterA, {
    method: 'PATCH',
    body: JSON.stringify({
      title: 'Updated Backend Engineer',
      recruiter: recruiterB._id,
      $set: { recruiter: recruiterB._id },
    }),
  });
  const body = await response.json();
  const persistedJob = await Job.findById(job._id);

  assert.equal(response.status, 200);
  assert.equal(body.title, 'Updated Backend Engineer');
  assert.equal(persistedJob.title, 'Updated Backend Engineer');
  assert.equal(persistedJob.recruiter.toString(), recruiterA._id.toString());
});
