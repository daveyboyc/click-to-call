const crypto = require('node:crypto');
const { onRequest } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const {
  isValidE164,
  isNonEmptyString,
  isValidIdentifier,
  sanitizeDeviceName,
} = require('./validators');
const { createFirestoreStore } = require('./store');

if (!admin.apps.length) {
  admin.initializeApp();
}

const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const PAIR_START_MAX_REQUESTS = 20;
const FCM_ANDROID_TTL_MS = 30 * 1000;
const PAIR_SESSION_TTL_MS = 5 * 60 * 1000;
const PAIR_CLAIM_TTL_MS = 2 * 60 * 1000;

const rateLimitStore = new Map();

function setCorsHeaders(res) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Pair-Secret');
}

function hashSecret(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function verifySecret(plain, expectedHash) {
  if (!isNonEmptyString(plain) || !isNonEmptyString(expectedHash)) {
    return false;
  }
  const actual = Buffer.from(hashSecret(plain), 'utf8');
  const expected = Buffer.from(expectedHash, 'utf8');
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

function generateId() {
  return crypto.randomBytes(16).toString('hex');
}

function generateSecret() {
  return crypto.randomBytes(32).toString('base64url');
}

function getHeader(req, name) {
  if (!req || !req.headers) {
    return '';
  }
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(req.headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? String(value[0] || '') : String(value || '');
    }
  }
  return '';
}

function extractBearerToken(req) {
  const auth = getHeader(req, 'authorization').trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  return match ? match[1].trim() : '';
}

function normalizePath(req) {
  const raw = (req && (req.path || req.url)) || '/';
  const pathname = String(raw).split('?')[0];
  const trimmed = pathname.replace(/\/+$/, '') || '/';
  if (trimmed === '/relay') {
    return '/';
  }
  if (trimmed.startsWith('/relay/')) {
    return trimmed.slice('/relay'.length);
  }
  return trimmed;
}

function getQueryParam(req, name) {
  if (req && req.query && typeof req.query === 'object' && name in req.query) {
    const val = req.query[name];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  }
  if (req && typeof req.url === 'string' && req.url.includes('?')) {
    const search = req.url.slice(req.url.indexOf('?') + 1);
    const params = new URLSearchParams(search);
    return params.get(name) || '';
  }
  return '';
}

function getClientKey(req) {
  const forwarded = getHeader(req, 'x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return (req && req.ip) || 'unknown-client';
}

function checkRateLimit(key, now = Date.now(), maxRequests = RATE_LIMIT_MAX_REQUESTS) {
  const bucket = rateLimitStore.get(key);

  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateLimitStore.set(key, { count: 1, windowStart: now });
    return { allowed: true, remaining: maxRequests - 1 };
  }

  if (bucket.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((RATE_LIMIT_WINDOW_MS - (now - bucket.windowStart)) / 1000),
    };
  }

  bucket.count += 1;
  return { allowed: true, remaining: maxRequests - bucket.count };
}

function resetRateLimitStore() {
  rateLimitStore.clear();
}

async function handlePairStart(req, res, { store, now }) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const rateLimit = checkRateLimit(`pair-start:${getClientKey(req)}`, now, PAIR_START_MAX_REQUESTS);
  if (!rateLimit.allowed) {
    res.set('Retry-After', String(rateLimit.retryAfterSeconds));
    return res.status(429).json({ error: 'rate-limit-exceeded' });
  }

  const sessionId = generateId();
  const secret = generateSecret();
  const expiresAt = now + PAIR_SESSION_TTL_MS;

  await store.createPairingSession(sessionId, {
    status: 'pending',
    secretHash: hashSecret(secret),
    createdAt: now,
    expiresAt,
  });

  return res.status(201).json({
    sessionId,
    secret,
    expiresAt,
  });
}

async function handlePairComplete(req, res, { store, now }) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { sessionId, secret, fcmToken, deviceName } = body;

  if (!isValidIdentifier(sessionId)) {
    return res.status(400).json({ error: 'invalid-session-id' });
  }
  if (!isNonEmptyString(secret)) {
    return res.status(400).json({ error: 'invalid-session-secret' });
  }
  if (!isNonEmptyString(fcmToken)) {
    return res.status(400).json({ error: 'invalid-device-token' });
  }

  const session = await store.getPairingSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'session-not-found' });
  }

  if (now > session.expiresAt) {
    await store.deletePairingSession(sessionId);
    return res.status(410).json({ error: 'session-expired' });
  }

  if (!verifySecret(secret, session.secretHash)) {
    return res.status(403).json({ error: 'invalid-session-secret' });
  }

  if (session.status !== 'pending') {
    return res.status(409).json({ error: 'session-already-used' });
  }

  const pairingId = generateId();
  const apiKey = generateSecret();
  const deviceSecret = generateSecret();
  const cleanName = sanitizeDeviceName(deviceName);

  await store.saveDevice(pairingId, {
    fcmToken: fcmToken.trim(),
    deviceName: cleanName,
    apiKeyHash: hashSecret(apiKey),
    deviceSecretHash: hashSecret(deviceSecret),
    createdAt: now,
    updatedAt: now,
  });

  await store.updatePairingSession(sessionId, {
    status: 'completed',
    pairingId,
    apiKey,
    deviceName: cleanName,
    completedAt: now,
    expiresAt: now + PAIR_CLAIM_TTL_MS,
  });

  return res.status(200).json({
    ok: true,
    pairingId,
    deviceSecret,
    deviceName: cleanName,
  });
}

async function handlePairStatus(req, res, { store, now }) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const sessionId = getQueryParam(req, 'sessionId');
  const secret = getHeader(req, 'x-pair-secret') || getQueryParam(req, 'secret');

  if (!isValidIdentifier(sessionId)) {
    return res.status(400).json({ error: 'invalid-session-id' });
  }
  if (!isNonEmptyString(secret)) {
    return res.status(400).json({ error: 'invalid-session-secret' });
  }

  const session = await store.getPairingSession(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'session-not-found' });
  }

  if (now > session.expiresAt) {
    await store.deletePairingSession(sessionId);
    return res.status(410).json({ error: 'session-expired' });
  }

  if (!verifySecret(secret, session.secretHash)) {
    return res.status(403).json({ error: 'invalid-session-secret' });
  }

  if (session.status === 'completed' && session.pairingId && session.apiKey) {
    await store.deletePairingSession(sessionId);
    return res.status(200).json({
      status: 'paired',
      pairingId: session.pairingId,
      apiKey: session.apiKey,
      deviceName: session.deviceName || 'Android Device',
    });
  }

  return res.status(200).json({
    status: 'pending',
    expiresAt: session.expiresAt,
  });
}

async function handleDeviceTokenUpdate(req, res, { store, now }) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const bearer = extractBearerToken(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { pairingId, fcmToken } = body;

  if (!isValidIdentifier(pairingId)) {
    return res.status(400).json({ error: 'invalid-pairing-id' });
  }
  if (!isNonEmptyString(fcmToken)) {
    return res.status(400).json({ error: 'invalid-device-token' });
  }

  const device = await store.getDevice(pairingId);
  if (!device || !verifySecret(bearer, device.deviceSecretHash)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  await store.updateDevice(pairingId, {
    fcmToken: fcmToken.trim(),
    updatedAt: now,
  });

  return res.status(200).json({ ok: true });
}

async function handleDeviceDelete(req, res, { store }) {
  if (req.method !== 'DELETE' && req.method !== 'POST') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const bearer = extractBearerToken(req);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const pairingId = body.pairingId || getQueryParam(req, 'pairingId');

  if (!isValidIdentifier(pairingId)) {
    return res.status(400).json({ error: 'invalid-pairing-id' });
  }

  const device = await store.getDevice(pairingId);
  if (!device) {
    return res.status(404).json({ error: 'device-not-found' });
  }

  const authorized =
    verifySecret(bearer, device.deviceSecretHash) || verifySecret(bearer, device.apiKeyHash);
  if (!authorized) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  await store.deleteDevice(pairingId);
  return res.status(200).json({ ok: true, deleted: true });
}

async function handleRelayCall(req, res, { store, messaging, now }) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method-not-allowed' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { number, pairingId } = body;

  if (!isValidE164(number)) {
    return res.status(400).json({ error: 'invalid-number' });
  }

  if (!isValidIdentifier(pairingId)) {
    return res.status(400).json({ error: 'invalid-pairing-id' });
  }

  const bearer = extractBearerToken(req);
  if (!isNonEmptyString(bearer)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const device = await store.getDevice(pairingId);
  if (!device || !verifySecret(bearer, device.apiKeyHash)) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const rateLimit = checkRateLimit(`relay:${pairingId}`, now, RATE_LIMIT_MAX_REQUESTS);
  if (!rateLimit.allowed) {
    res.set('Retry-After', String(rateLimit.retryAfterSeconds));
    return res.status(429).json({ error: 'rate-limit-exceeded' });
  }

  const message = {
    token: device.fcmToken,
    data: {
      number,
    },
    android: {
      priority: 'high',
      ttl: FCM_ANDROID_TTL_MS,
    },
  };

  try {
    const messageId = await messaging.send(message);
    return res.status(202).json({ ok: true, messageId });
  } catch (error) {
    logger.error('Failed to relay click-to-call message', {
      code: error && error.code,
      message: error && error.message,
    });

    if (
      error &&
      (error.code === 'messaging/registration-token-not-registered' ||
        error.code === 'messaging/invalid-registration-token')
    ) {
      return res.status(410).json({ error: 'expired-device-token' });
    }

    return res.status(502).json({ error: 'relay-failed' });
  }
}

async function relayHandler(req, res, deps = {}) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).send('');
  }

  const now = deps.now ? deps.now() : Date.now();
  const store = deps.store || createFirestoreStore();
  const messaging = deps.messaging || admin.messaging();
  const route = normalizePath(req);

  try {
    if (route === '/health') {
      return res.status(200).json({ ok: true, service: 'click-to-call-relay' });
    }
    if (route === '/pair/start') {
      return await handlePairStart(req, res, { store, now });
    }
    if (route === '/pair/complete') {
      return await handlePairComplete(req, res, { store, now });
    }
    if (route === '/pair/status') {
      return await handlePairStatus(req, res, { store, now });
    }
    if (route === '/device/token') {
      return await handleDeviceTokenUpdate(req, res, { store, now });
    }
    if (route === '/device' || route === '/device/unpair') {
      return await handleDeviceDelete(req, res, { store });
    }
    if (route === '/') {
      return await handleRelayCall(req, res, { store, messaging, now });
    }

    return res.status(404).json({ error: 'not-found' });
  } catch (error) {
    logger.error('Unhandled click-to-call backend error', {
      route,
      message: error && error.message,
    });
    return res.status(500).json({ error: 'internal-error' });
  }
}

const relay = onRequest({ cors: true }, relayHandler);

module.exports = {
  relay,
  relayHandler,
  checkRateLimit,
  resetRateLimitStore,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  PAIR_START_MAX_REQUESTS,
  FCM_ANDROID_TTL_MS,
  PAIR_SESSION_TTL_MS,
  PAIR_CLAIM_TTL_MS,
};
