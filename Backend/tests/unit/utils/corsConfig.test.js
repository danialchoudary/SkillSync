import test from 'node:test';
import assert from 'node:assert/strict';
import { getAllowedOrigins, isAllowedOrigin } from '../../../utils/corsConfig.js';

const frontendUrl = 'https://skillsync.example.com';

test('production accepts only the configured frontend origin', () => {
  assert.deepEqual(getAllowedOrigins({ frontendUrl, nodeEnv: 'production' }), [frontendUrl]);
  assert.equal(isAllowedOrigin(frontendUrl, { frontendUrl, nodeEnv: 'production' }), true);
});

test('production rejects attacker-controlled Vercel origins resembling the app domain', () => {
  assert.equal(
    isAllowedOrigin('https://attacker-skill-sync.vercel.app', {
      frontendUrl,
      nodeEnv: 'production',
    }),
    false,
  );
  assert.equal(
    isAllowedOrigin('https://skillsync.example.com.attacker.vercel.app', {
      frontendUrl,
      nodeEnv: 'production',
    }),
    false,
  );
});

test('localhost is accepted outside production but rejected in production', () => {
  assert.equal(isAllowedOrigin('http://localhost:5173', { frontendUrl, nodeEnv: 'development' }), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', { frontendUrl, nodeEnv: 'production' }), false);
});

test('requests without an Origin header remain allowed', () => {
  assert.equal(isAllowedOrigin(undefined, { frontendUrl, nodeEnv: 'production' }), true);
});
