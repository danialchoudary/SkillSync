import test from 'node:test';
import assert from 'node:assert/strict';
import { Agent as HttpsAgent } from 'node:https';
import { Response } from 'node-fetch';
import { extractTextFromPdf } from '../../../utils/pdfUtils.js';

test('PDF fetch rejects a private IP literal without making a request', async () => {
  let fetchCalled = false;

  const result = await extractTextFromPdf('https://127.0.0.1/resume.pdf', {
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response(null, { status: 200 });
    },
  });

  assert.equal(result, '');
  assert.equal(fetchCalled, false);
});

test('PDF fetch rejects a public hostname that resolves to a private address', async () => {
  let fetchCalled = false;

  const result = await extractTextFromPdf('https://resume.example/resume.pdf', {
    lookup: async () => [{ address: '10.12.0.5', family: 4 }],
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response(null, { status: 200 });
    },
  });

  assert.equal(result, '');
  assert.equal(fetchCalled, false);
});

test('PDF fetch pins the request to its validated public DNS address', async () => {
  let requestOptions;
  let pinnedAddress;

  const result = await extractTextFromPdf('https://resume.example/resume.pdf', {
    lookup: async (hostname, options) => {
      assert.equal(hostname, 'resume.example');
      assert.equal(options.all, true);
      return [{ address: '93.184.216.34', family: 4 }];
    },
    fetchImpl: async (_url, options) => {
      requestOptions = options;
      await new Promise((resolve, reject) => {
        options.agent.options.lookup('resume.example', {}, (error, address) => {
          if (error) return reject(error);
          pinnedAddress = address;
          resolve();
        });
      });
      return new Response(null, { status: 503 });
    },
  });

  assert.equal(result, '');
  assert.equal(pinnedAddress, '93.184.216.34');
  assert.equal(requestOptions.redirect, 'manual');
  assert.ok(requestOptions.signal instanceof AbortSignal);
  assert.ok(requestOptions.agent instanceof HttpsAgent);
});

test('PDF redirects are manually revalidated before another request', async () => {
  let fetchCalls = 0;

  const result = await extractTextFromPdf('https://resume.example/resume.pdf', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: 'https://127.0.0.1/private.pdf' },
      });
    },
  });

  assert.equal(result, '');
  assert.equal(fetchCalls, 1);
});

test('PDF fetch rejects responses larger than the configured byte limit', async () => {
  let bodyRead = false;
  const oversizedPdf = Buffer.alloc(5 * 1024 * 1024 + 1, 'a');
  oversizedPdf.write('%PDF-', 0, 'ascii');

  const result = await extractTextFromPdf('https://resume.example/resume.pdf', {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => {
      const response = new Response(oversizedPdf, {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      });
      const originalDestroy = response.body.destroy.bind(response.body);
      response.body.destroy = (...args) => {
        bodyRead = true;
        return originalDestroy(...args);
      };
      return response;
    },
  });

  assert.equal(result, '');
  assert.equal(bodyRead, true);
});
