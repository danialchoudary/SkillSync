import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../../app.js';
import Interview from '../../models/Interview.js';
import User from '../../models/User.js';
import {
  clearMongoDatabase,
  startInMemoryMongo,
  stopInMemoryMongo,
} from './helpers/memoryMongo.js';

let mongod;
let server;
let baseUrl;
let emailCounter = 0;

function uniqueEmail(prefix) {
  emailCounter += 1;
  return `${prefix}-${Date.now()}-${emailCounter}@example.com`;
}

function createToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET);
}

async function createFixture() {
  const [recruiter, jobSeeker, otherRecruiter] = await Promise.all([
    User.create({ name: 'Recruiter', email: uniqueEmail('recruiter'), password: 'secret123', role: 'recruiter' }),
    User.create({ name: 'Candidate', email: uniqueEmail('candidate'), password: 'secret123', role: 'jobseeker' }),
    User.create({ name: 'Other Recruiter', email: uniqueEmail('other'), password: 'secret123', role: 'recruiter' }),
  ]);

  const interview = await Interview.create({
    jobApplicationId: new mongoose.Types.ObjectId(),
    jobId: new mongoose.Types.ObjectId(),
    recruiterId: recruiter._id,
    jobSeekerId: jobSeeker._id,
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000),
    meetingLink: 'https://meet.example.com/interview',
  });

  return { recruiter, jobSeeker, otherRecruiter, interview };
}

async function updateStatus(user, interviewId, status) {
  return fetch(`${baseUrl}/api/interviews/${interviewId}/status`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${createToken(user)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ status }),
  });
}

before(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-interview-secret';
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
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
  await stopInMemoryMongo(mongod);
});

test('recruiter can complete their own scheduled interview', async () => {
  const { recruiter, interview } = await createFixture();

  const response = await updateStatus(recruiter, interview._id, 'completed');
  assert.equal(response.status, 200);
  assert.equal((await Interview.findById(interview._id)).status, 'completed');
});

test('recruiter can cancel their own scheduled interview', async () => {
  const { recruiter, interview } = await createFixture();

  const response = await updateStatus(recruiter, interview._id, 'cancelled');
  assert.equal(response.status, 200);
  assert.equal((await Interview.findById(interview._id)).status, 'cancelled');
});

test('candidate can cancel their own scheduled interview', async () => {
  const { jobSeeker, interview } = await createFixture();

  const response = await updateStatus(jobSeeker, interview._id, 'cancelled');
  assert.equal(response.status, 200);
  assert.equal((await Interview.findById(interview._id)).status, 'cancelled');
});

test('candidate cannot complete or reschedule their own interview', async () => {
  const { jobSeeker, interview } = await createFixture();

  const completionResponse = await updateStatus(jobSeeker, interview._id, 'completed');
  assert.equal(completionResponse.status, 403);
  assert.equal((await Interview.findById(interview._id)).status, 'scheduled');

  const rescheduleResponse = await updateStatus(jobSeeker, interview._id, 'scheduled');
  assert.equal(rescheduleResponse.status, 403);
  assert.equal((await Interview.findById(interview._id)).status, 'scheduled');
});

test('unrelated recruiter cannot update another recruiter interview', async () => {
  const { otherRecruiter, interview } = await createFixture();

  const response = await updateStatus(otherRecruiter, interview._id, 'cancelled');
  assert.equal(response.status, 403);
  assert.equal((await Interview.findById(interview._id)).status, 'scheduled');
});

test('completed interviews cannot be changed back to another status', async () => {
  const { recruiter, interview } = await createFixture();
  await Interview.updateOne({ _id: interview._id }, { $set: { status: 'completed' } });

  const response = await updateStatus(recruiter, interview._id, 'cancelled');
  assert.equal(response.status, 409);
  assert.equal((await Interview.findById(interview._id)).status, 'completed');
});

test('invalid interview status is rejected without changing persistence', async () => {
  const { recruiter, interview } = await createFixture();

  const response = await updateStatus(recruiter, interview._id, 'no-show');
  assert.equal(response.status, 400);
  assert.equal((await Interview.findById(interview._id)).status, 'scheduled');
});
