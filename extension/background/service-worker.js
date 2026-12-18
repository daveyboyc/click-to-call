export const DEFAULT_RELAY_URL = 'https://us-central1-click-to-call-76c61.cloudfunctions.net/relay';
export const DEFAULT_COUNTRY = 'GB';

export const STORAGE_KEYS = {
  relayUrl: 'relayUrl',
  pairingId: 'pairingId',
  apiKey: 'apiKey',
  deviceName: 'deviceName',
  defaultCountry: 'defaultCountry',
  enabled: 'enabled',
  history: 'history'
};

function normalizeBaseUrl(url) {
  return (url || DEFAULT_RELAY_URL).trim().replace(/\/+$/, '');
}

async function getSettings() {
  const stored = await chrome.storage.local.get({
    [STORAGE_KEYS.relayUrl]: DEFAULT_RELAY_URL,
    [STORAGE_KEYS.pairingId]: '',
    [STORAGE_KEYS.apiKey]: '',
    [STORAGE_KEYS.deviceName]: '',
    [STORAGE_KEYS.defaultCountry]: DEFAULT_COUNTRY,
    [STORAGE_KEYS.enabled]: true,
    [STORAGE_KEYS.history]: []
  });

  return {
    relayUrl: normalizeBaseUrl(stored[STORAGE_KEYS.relayUrl]),
    pairingId: stored[STORAGE_KEYS.pairingId],
    apiKey: stored[STORAGE_KEYS.apiKey],
    deviceName: stored[STORAGE_KEYS.deviceName],
    defaultCountry: stored[STORAGE_KEYS.defaultCountry] || DEFAULT_COUNTRY,
    enabled: Boolean(stored[STORAGE_KEYS.enabled]),
    history: Array.isArray(stored[STORAGE_KEYS.history]) ? stored[STORAGE_KEYS.history] : []
  };
}

async function appendHistory(entry) {
  const { history } = await getSettings();
  const updated = [entry, ...history].slice(0, 10);
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: updated });
}

async function parseJsonSafe(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { error: text };
  }
}

async function sendNumber(number) {
  const { relayUrl, pairingId, apiKey, deviceName, enabled } = await getSettings();

  if (!enabled) {
    throw new Error('Click to Call is disabled in extension settings.');
  }
  if (!pairingId || !apiKey) {
    throw new Error('Phone not paired. Open the Click to Call popup to scan a QR code.');
  }

  const response = await fetch(relayUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      number,
      pairingId
    })
  });

  if (!response.ok) {
    const body = await parseJsonSafe(response);
    if (response.status === 401 || response.status === 410) {
      throw new Error('Pairing expired or revoked. Open the extension popup to re-pair.');
    }
    if (response.status === 429) {
      throw new Error('Too many calls sent. Please wait a moment and try again.');
    }
    throw new Error(body.error || `Relay request failed (${response.status})`);
  }

  const entry = {
    number,
    deviceName: deviceName || 'Android Device',
    sentAt: new Date().toISOString()
  };
  await appendHistory(entry);
  return entry;
}

async function startPairing(customRelayUrl) {
  const settings = await getSettings();
  const relayUrl = normalizeBaseUrl(customRelayUrl || settings.relayUrl);

  const response = await fetch(`${relayUrl}/pair/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({})
  });

  const body = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(body.error || `Could not start pairing (${response.status})`);
  }

  return {
    relayUrl,
    sessionId: body.sessionId,
    secret: body.secret,
    expiresAt: body.expiresAt
  };
}

async function pollPairing(sessionId, secret, customRelayUrl) {
  const settings = await getSettings();
  const relayUrl = normalizeBaseUrl(customRelayUrl || settings.relayUrl);

  const response = await fetch(
    `${relayUrl}/pair/status?sessionId=${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      headers: {
        'X-Pair-Secret': secret
      }
    }
  );

  const body = await parseJsonSafe(response);
  if (!response.ok) {
    return {
      status: response.status === 410 ? 'expired' : 'error',
      error: body.error || `Pairing poll failed (${response.status})`
    };
  }

  if (body.status === 'paired' && body.pairingId && body.apiKey) {
    await chrome.storage.local.set({
      [STORAGE_KEYS.relayUrl]: relayUrl,
      [STORAGE_KEYS.pairingId]: body.pairingId,
      [STORAGE_KEYS.apiKey]: body.apiKey,
      [STORAGE_KEYS.deviceName]: body.deviceName || 'Android Device'
    });
    return {
      status: 'paired',
      pairingId: body.pairingId,
      deviceName: body.deviceName || 'Android Device'
    };
  }

  return { status: 'pending', expiresAt: body.expiresAt };
}

async function unpairDevice() {
  const { relayUrl, pairingId, apiKey } = await getSettings();

  if (pairingId && apiKey) {
    try {
      await fetch(`${relayUrl}/device`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({ pairingId })
      });
    } catch (error) {
      console.warn('Remote unpair request failed; clearing local state anyway', error);
    }
  }

  await chrome.storage.local.set({
    [STORAGE_KEYS.pairingId]: '',
    [STORAGE_KEYS.apiKey]: '',
    [STORAGE_KEYS.deviceName]: ''
  });

  return { unpaired: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message?.type) {
    return false;
  }

  if (message.type === 'CLICK_TO_CALL_SEND' && message.number) {
    sendNumber(message.number)
      .then((entry) => sendResponse({ ok: true, entry }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === 'CLICK_TO_CALL_PAIR_START') {
    startPairing(message.relayUrl)
      .then((session) => sendResponse({ ok: true, ...session }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === 'CLICK_TO_CALL_PAIR_POLL') {
    pollPairing(message.sessionId, message.secret, message.relayUrl)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === 'CLICK_TO_CALL_UNPAIR') {
    unpairDevice()
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});
