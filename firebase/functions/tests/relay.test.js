const test = require('node:test');
const assert = require('node:assert/strict');

const {
  relayHandler,
  resetRateLimitStore,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  FCM_ANDROID_TTL_MS,
  PAIR_SESSION_TTL_MS,
} = require('../index');
const { isValidE164, E164_REGEX } = require('../validators');
const { createMemoryStore } = require('../store');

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
    },
  };
}

async function callRoute(store, req, extraDeps = {}) {
  const res = createResponse();
  await relayHandler(req, res, {
    store,
    messaging: { send: async () => 'mock-message-id' },
    ...extraDeps,
  });
  return res;
}

async function pairDevice(store, { fcmToken = 'fcm-token-123', deviceName = 'Pixel 9', now = 1_700_000_000_000 } = {}) {
  const startRes = await callRoute(
    store,
    { method: 'POST', path: '/pair/start', headers: {}, body: {} },
    { now: () => now }
  );
  assert.equal(startRes.statusCode, 201);

  const completeRes = await callRoute(
    store,
    {
      method: 'POST',
      path: '/pair/complete',
      headers: {},
      body: {
        sessionId: startRes.body.sessionId,
        secret: startRes.body.secret,
        fcmToken,
        deviceName,
      },
    },
    { now: () => now + 1000 }
  );
  assert.equal(completeRes.statusCode, 200);

  const statusRes = await callRoute(
    store,
    {
      method: 'GET',
      path: '/pair/status',
      query: { sessionId: startRes.body.sessionId },
      headers: { 'X-Pair-Secret': startRes.body.secret },
    },
    { now: () => now + 2000 }
  );
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.body.status, 'paired');

  return {
    sessionId: startRes.body.sessionId,
    sessionSecret: startRes.body.secret,
    pairingId: statusRes.body.pairingId,
    apiKey: statusRes.body.apiKey,
    deviceSecret: completeRes.body.deviceSecret,
    deviceName: statusRes.body.deviceName,
  };
}

test.beforeEach(() => {
  resetRateLimitStore();
});

test('E.164 validator uses the required regex', () => {
  assert.equal(String(E164_REGEX), '/^\\+[1-9]\\d{6,14}$/');
  assert.equal(isValidE164('+442079460958'), true);
  assert.equal(isValidE164('+34612345678'), true);
  assert.equal(isValidE164('442079460958'), false);
  assert.equal(isValidE164('+01234567'), false);
  assert.equal(isValidE164('+44 20 7946 0958'), false);
});

test('QR pairing lifecycle issues credentials once and deletes session on claim', async () => {
  const store = createMemoryStore();
  let now = 1_700_000_000_000;

  const startRes = await callRoute(
    store,
    { method: 'POST', path: '/pair/start', headers: {}, body: {} },
    { now: () => now }
  );
  assert.equal(startRes.statusCode, 201);
  assert.ok(startRes.body.sessionId);
  assert.ok(startRes.body.secret);

  // Pending before phone scans
  const pendingRes = await callRoute(
    store,
    {
      method: 'GET',
      path: '/pair/status',
      query: { sessionId: startRes.body.sessionId },
      headers: { 'X-Pair-Secret': startRes.body.secret },
    },
    { now: () => now + 500 }
  );
  assert.equal(pendingRes.statusCode, 200);
  assert.equal(pendingRes.body.status, 'pending');

  // Wrong secret rejected
  const wrongSecretRes = await callRoute(
    store,
    {
      method: 'POST',
      path: '/pair/complete',
      headers: {},
      body: {
        sessionId: startRes.body.sessionId,
        secret: 'wrong-secret',
        fcmToken: 'fcm-token-abc',
      },
    },
    { now: () => now + 1000 }
  );
  assert.equal(wrongSecretRes.statusCode, 403);

  // Phone completes pairing
  const completeRes = await callRoute(
    store,
    {
      method: 'POST',
      path: '/pair/complete',
      headers: {},
      body: {
        sessionId: startRes.body.sessionId,
        secret: startRes.body.secret,
        fcmToken: 'fcm-token-abc',
        deviceName: 'Pixel 9',
      },
    },
    { now: () => now + 2000 }
  );
  assert.equal(completeRes.statusCode, 200);
  assert.ok(completeRes.body.pairingId);
  assert.ok(completeRes.body.deviceSecret);

  // Replay complete fails with 409
  const replayComplete = await callRoute(
    store,
    {
      method: 'POST',
      path: '/pair/complete',
      headers: {},
      body: {
        sessionId: startRes.body.sessionId,
        secret: startRes.body.secret,
        fcmToken: 'fcm-token-other',
      },
    },
    { now: () => now + 2500 }
  );
  assert.equal(replayComplete.statusCode, 409);

  // Extension claims credentials once
  const claimedRes = await callRoute(
    store,
    {
      method: 'GET',
      path: '/pair/status',
      query: { sessionId: startRes.body.sessionId },
      headers: { 'X-Pair-Secret': startRes.body.secret },
    },
    { now: () => now + 3000 }
  );
  assert.equal(claimedRes.statusCode, 200);
  assert.equal(claimedRes.body.status, 'paired');
  assert.equal(claimedRes.body.pairingId, completeRes.body.pairingId);
  assert.ok(claimedRes.body.apiKey);
  assert.equal(claimedRes.body.deviceName, 'Pixel 9');

  // Session is deleted after claim
  const secondClaim = await callRoute(
    store,
    {
      method: 'GET',
      path: '/pair/status',
      query: { sessionId: startRes.body.sessionId },
      headers: { 'X-Pair-Secret': startRes.body.secret },
    },
    { now: () => now + 3500 }
  );
  assert.equal(secondClaim.statusCode, 404);
});

test('expired pairing session returns 410 and is cleaned up', async () => {
  const store = createMemoryStore();
  let now = 1_700_000_000_000;

  const startRes = await callRoute(
    store,
    { method: 'POST', path: '/pair/start', headers: {}, body: {} },
    { now: () => now }
  );

  now += PAIR_SESSION_TTL_MS + 1000;
  const expiredRes = await callRoute(
    store,
    {
      method: 'POST',
      path: '/pair/complete',
      headers: {},
      body: {
        sessionId: startRes.body.sessionId,
        secret: startRes.body.secret,
        fcmToken: 'fcm-token-abc',
      },
    },
    { now: () => now }
  );

  assert.equal(expiredRes.statusCode, 410);
  assert.equal(store.sessions.size, 0);
});

test('authenticated relay sends high-priority FCM data message with + preserved', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store, { fcmToken: 'device-token-123' });
  const sentMessages = [];

  const res = await callRoute(
    store,
    {
      method: 'POST',
      path: '/relay',
      headers: { Authorization: `Bearer ${paired.apiKey}` },
      body: {
        number: '+442079460958',
        pairingId: paired.pairingId,
      },
    },
    {
      messaging: {
        send: async (message) => {
          sentMessages.push(message);
          return 'mock-message-id';
        },
      },
    }
  );

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.ok, true);
  assert.equal(sentMessages.length, 1);
  assert.deepEqual(sentMessages[0], {
    token: 'device-token-123',
    data: {
      number: '+442079460958',
    },
    android: {
      priority: 'high',
      ttl: FCM_ANDROID_TTL_MS,
    },
  });
  assert.ok(!('notification' in sentMessages[0]));
});

test('relay rejects missing or invalid Bearer apiKey with 401', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store);

  const missingAuth = await callRoute(store, {
    method: 'POST',
    path: '/',
    headers: {},
    body: { number: '+442079460958', pairingId: paired.pairingId },
  });
  assert.equal(missingAuth.statusCode, 401);

  const wrongAuth = await callRoute(store, {
    method: 'POST',
    path: '/',
    headers: { Authorization: 'Bearer totally-wrong-key' },
    body: { number: '+442079460958', pairingId: paired.pairingId },
  });
  assert.equal(wrongAuth.statusCode, 401);
});

test('device token rotation updates stored FCM token and routes subsequent calls', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store, { fcmToken: 'old-fcm-token' });

  const badUpdate = await callRoute(store, {
    method: 'POST',
    path: '/device/token',
    headers: { Authorization: 'Bearer wrong-secret' },
    body: { pairingId: paired.pairingId, fcmToken: 'new-fcm-token' },
  });
  assert.equal(badUpdate.statusCode, 401);

  const goodUpdate = await callRoute(store, {
    method: 'POST',
    path: '/device/token',
    headers: { Authorization: `Bearer ${paired.deviceSecret}` },
    body: { pairingId: paired.pairingId, fcmToken: 'new-fcm-token' },
  });
  assert.equal(goodUpdate.statusCode, 200);

  const sentMessages = [];
  const relayRes = await callRoute(
    store,
    {
      method: 'POST',
      path: '/',
      headers: { Authorization: `Bearer ${paired.apiKey}` },
      body: { number: '+35312345678', pairingId: paired.pairingId },
    },
    {
      messaging: {
        send: async (message) => {
          sentMessages.push(message);
          return 'msg-updated';
        },
      },
    }
  );
  assert.equal(relayRes.statusCode, 202);
  assert.equal(sentMessages[0].token, 'new-fcm-token');
  assert.equal(sentMessages[0].data.number, '+35312345678');
});

test('DELETE /device permanently deletes paired device record and blocks further relays', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store);

  const delRes = await callRoute(store, {
    method: 'DELETE',
    path: '/device',
    headers: { Authorization: `Bearer ${paired.deviceSecret}` },
    body: { pairingId: paired.pairingId },
  });
  assert.equal(delRes.statusCode, 200);
  assert.equal(delRes.body.deleted, true);
  assert.equal(store.devices.size, 0);

  const afterDelete = await callRoute(store, {
    method: 'POST',
    path: '/',
    headers: { Authorization: `Bearer ${paired.apiKey}` },
    body: { number: '+442079460958', pairingId: paired.pairingId },
  });
  assert.equal(afterDelete.statusCode, 401);
});

test('relay rejects invalid number with 400', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store);

  const res = await callRoute(store, {
    method: 'POST',
    path: '/',
    headers: { Authorization: `Bearer ${paired.apiKey}` },
    body: { number: '02079460958', pairingId: paired.pairingId },
  });

  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, { error: 'invalid-number' });
});

test('relay returns 410 for expired or invalid registration token', async () => {
  const store = createMemoryStore();
  const paired = await pairDevice(store);

  const res = await callRoute(
    store,
    {
      method: 'POST',
      path: '/',
      headers: { Authorization: `Bearer ${paired.apiKey}` },
      body: { number: '+442079460958', pairingId: paired.pairingId },
    },
    {
      messaging: {
        send: async () => {
          const error = new Error('registration token not registered');
          error.code = 'messaging/registration-token-not-registered';
          throw error;
        },
      },
    }
  );

  assert.equal(res.statusCode, 410);
  assert.deepEqual(res.body, { error: 'expired-device-token' });
});

test('relay rate-limits after 60 requests per minute per pairingId', async () => {
  const store = createMemoryStore();
  let now = 1_700_000_000_000;
  const paired = await pairDevice(store, { now });

  const req = {
    method: 'POST',
    path: '/',
    headers: { Authorization: `Bearer ${paired.apiKey}` },
    body: { number: '+442079460958', pairingId: paired.pairingId },
  };

  for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i += 1) {
    const res = await callRoute(store, req, { now: () => now });
    assert.equal(res.statusCode, 202);
  }

  const limited = await callRoute(store, req, { now: () => now });
  assert.equal(limited.statusCode, 429);
  assert.deepEqual(limited.body, { error: 'rate-limit-exceeded' });
  assert.ok(Number(limited.headers['Retry-After']) >= 1);

  now += RATE_LIMIT_WINDOW_MS + 1;
  const afterWindow = await callRoute(store, req, { now: () => now });
  assert.equal(afterWindow.statusCode, 202);
});

test('CORS preflight and health check respond properly', async () => {
  const store = createMemoryStore();

  const preflight = await callRoute(store, { method: 'OPTIONS', path: '/pair/start', headers: {} });
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['Access-Control-Allow-Origin'], '*');
  assert.match(preflight.headers['Access-Control-Allow-Headers'], /Authorization/);
  assert.match(preflight.headers['Access-Control-Allow-Headers'], /X-Pair-Secret/);

  const health = await callRoute(store, { method: 'GET', path: '/health', headers: {} });
  assert.equal(health.statusCode, 200);
  assert.equal(health.body.ok, true);
});
