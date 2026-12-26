import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normaliseNumber, extractPhoneMatches } from '../extension/utils/phone-utils.js';

const require = createRequire(import.meta.url);
const { relayHandler, resetRateLimitStore, FCM_ANDROID_TTL_MS } = require('../firebase/functions/index.js');
const { createMemoryStore } = require('../firebase/functions/store.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload;
      return this;
    }
  };
}

async function invokeBackend(store, req, extraDeps = {}) {
  const res = createResponse();
  await relayHandler(req, res, {
    store,
    messaging: { send: async () => 'e2e-msg-id' },
    ...extraDeps
  });
  return res;
}

function androidDialUri(fcmMessage) {
  return `tel:${fcmMessage.data.number}`;
}

test.beforeEach(() => {
  resetRateLimitStore();
});

test('full QR pairing -> real extension normalizer -> real Firebase relay -> FCM -> Android tel:+ pipeline', async () => {
  const store = createMemoryStore();
  const baseUrl = 'https://us-central1-click-to-call-76c61.cloudfunctions.net/relay';

  // 1. Browser starts QR pairing session
  const startRes = await invokeBackend(store, {
    method: 'POST',
    path: '/pair/start',
    headers: {},
    body: {}
  });
  assert.equal(startRes.statusCode, 201);

  const qrPayloadJson = JSON.stringify({
    v: 1,
    url: baseUrl,
    sessionId: startRes.body.sessionId,
    secret: startRes.body.secret
  });
  const scannedQr = JSON.parse(qrPayloadJson);

  // 2. Android scans QR and completes pairing
  const completeRes = await invokeBackend(store, {
    method: 'POST',
    path: '/pair/complete',
    headers: {},
    body: {
      sessionId: scannedQr.sessionId,
      secret: scannedQr.secret,
      fcmToken: 'android-fcm-token-initial',
      deviceName: 'Pixel 9'
    }
  });
  assert.equal(completeRes.statusCode, 200);
  const { deviceSecret } = completeRes.body;

  // 3. Browser polls and claims pairing credentials
  const pollRes = await invokeBackend(store, {
    method: 'GET',
    path: '/pair/status',
    query: { sessionId: scannedQr.sessionId },
    headers: { 'X-Pair-Secret': scannedQr.secret }
  });
  assert.equal(pollRes.statusCode, 200);
  assert.equal(pollRes.body.status, 'paired');
  const { pairingId, apiKey } = pollRes.body;

  // 4. Extension detects & normalizes all numbers from e2e/test-page.html and relays each one
  const html = await readFile(path.join(__dirname, 'test-page.html'), 'utf8');
  const expectedNumbers = [
    ['+44 20 7946 0958', 'GB', '+442079460958'],
    ['020 7946 0958', 'GB', '+442079460958'],
    ['+34 612 345 678', 'GB', '+34612345678'],
    ['+353 1 234 5678', 'GB', '+35312345678'],
    ['+1 (415) 555-2671', 'GB', '+14155552671']
  ];

  for (const [raw, country, expected] of expectedNumbers) {
    assert.ok(html.includes(raw), `test-page.html should include ${raw}`);
    const matches = extractPhoneMatches(raw, country);
    assert.ok(matches.length >= 1, `should detect ${raw}`);
    const normalized = normaliseNumber(raw, country);
    assert.equal(normalized, expected);
    assert.ok(normalized.startsWith('+'));

    const sentMessages = [];
    const relayRes = await invokeBackend(
      store,
      {
        method: 'POST',
        path: '/relay',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: { pairingId, number: normalized }
      },
      {
        messaging: {
          send: async (msg) => {
            sentMessages.push(msg);
            return `msg-${expected}`;
          }
        }
      }
    );

    assert.equal(relayRes.statusCode, 202);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].token, 'android-fcm-token-initial');
    assert.equal(sentMessages[0].data.number, expected);
    assert.equal(sentMessages[0].android.priority, 'high');
    assert.equal(sentMessages[0].android.ttl, FCM_ANDROID_TTL_MS);
    assert.equal(androidDialUri(sentMessages[0]), `tel:${expected}`);
  }

  // 5. Android FCM token rotation keeps relay working seamlessly
  const rotateRes = await invokeBackend(store, {
    method: 'POST',
    path: '/device/token',
    headers: { Authorization: `Bearer ${deviceSecret}` },
    body: { pairingId, fcmToken: 'android-fcm-token-rotated' }
  });
  assert.equal(rotateRes.statusCode, 200);

  const postRotateMessages = [];
  const afterRotateRes = await invokeBackend(
    store,
    {
      method: 'POST',
      path: '/relay',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: { pairingId, number: '+442079460958' }
    },
    {
      messaging: {
        send: async (msg) => {
          postRotateMessages.push(msg);
          return 'msg-rotated';
        }
      }
    }
  );
  assert.equal(afterRotateRes.statusCode, 202);
  assert.equal(postRotateMessages[0].token, 'android-fcm-token-rotated');

  // 6. Unpair & Delete Data removes device and invalidates extension credentials
  const unpairRes = await invokeBackend(store, {
    method: 'DELETE',
    path: '/device',
    headers: { Authorization: `Bearer ${deviceSecret}` },
    body: { pairingId }
  });
  assert.equal(unpairRes.statusCode, 200);

  const blockedRes = await invokeBackend(store, {
    method: 'POST',
    path: '/relay',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: { pairingId, number: '+442079460958' }
  });
  assert.equal(blockedRes.statusCode, 401);
});
