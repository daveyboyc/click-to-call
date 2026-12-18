import QRCode from 'qrcode';

const DEFAULT_RELAY_URL = 'https://us-central1-click-to-call-76c61.cloudfunctions.net/relay';
const DEFAULT_COUNTRY = 'GB';

const STORAGE_KEYS = {
  relayUrl: 'relayUrl',
  pairingId: 'pairingId',
  apiKey: 'apiKey',
  deviceName: 'deviceName',
  defaultCountry: 'defaultCountry',
  enabled: 'enabled',
  history: 'history'
};

const pairBadge = document.getElementById('pair-badge');
const pairedSummary = document.getElementById('paired-summary');
const pairBtn = document.getElementById('pair-btn');
const unpairBtn = document.getElementById('unpair-btn');
const cancelPairBtn = document.getElementById('cancel-pair-btn');
const qrSection = document.getElementById('qr-section');
const qrCanvas = document.getElementById('qr-code');
const qrHint = document.getElementById('qr-hint');

const form = document.getElementById('settings-form');
const enabledInput = document.getElementById('enabled');
const defaultCountryInput = document.getElementById('default-country');
const relayUrlInput = document.getElementById('relay-url');
const statusNode = document.getElementById('status');
const historyNode = document.getElementById('history');

let activePollTimer = null;

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.dataset.variant = isError ? 'error' : 'ok';
}

function stopPolling() {
  if (activePollTimer) {
    clearInterval(activePollTimer);
    activePollTimer = null;
  }
  qrSection.hidden = true;
}

function renderPairingState({ pairingId, apiKey, deviceName }) {
  const isPaired = Boolean(pairingId && apiKey);
  pairBadge.textContent = isPaired ? 'Paired' : 'Not paired';
  pairBadge.className = `badge ${isPaired ? 'badge-paired' : 'badge-unpaired'}`;

  if (isPaired) {
    pairedSummary.hidden = false;
    pairedSummary.textContent = `Connected to ${deviceName || 'Android Device'}.`;
    pairBtn.textContent = 'Pair Another Phone';
    unpairBtn.hidden = false;
  } else {
    pairedSummary.hidden = true;
    pairedSummary.textContent = '';
    pairBtn.textContent = 'Pair Android Phone';
    unpairBtn.hidden = true;
  }
}

function renderHistory(history = []) {
  historyNode.replaceChildren();

  if (history.length === 0) {
    const item = document.createElement('li');
    item.textContent = 'No numbers sent yet.';
    historyNode.appendChild(item);
    return;
  }

  for (const entry of history) {
    const item = document.createElement('li');
    const time = entry.sentAt ? new Date(entry.sentAt).toLocaleString() : 'Unknown time';
    item.textContent = `${entry.number} — ${time}`;
    historyNode.appendChild(item);
  }
}

async function loadSettings() {
  const stored = await chrome.storage.local.get({
    [STORAGE_KEYS.relayUrl]: DEFAULT_RELAY_URL,
    [STORAGE_KEYS.pairingId]: '',
    [STORAGE_KEYS.apiKey]: '',
    [STORAGE_KEYS.deviceName]: '',
    [STORAGE_KEYS.defaultCountry]: DEFAULT_COUNTRY,
    [STORAGE_KEYS.enabled]: true,
    [STORAGE_KEYS.history]: []
  });

  relayUrlInput.value = stored[STORAGE_KEYS.relayUrl] || DEFAULT_RELAY_URL;
  defaultCountryInput.value = stored[STORAGE_KEYS.defaultCountry] || DEFAULT_COUNTRY;
  enabledInput.checked = Boolean(stored[STORAGE_KEYS.enabled]);
  renderPairingState({
    pairingId: stored[STORAGE_KEYS.pairingId],
    apiKey: stored[STORAGE_KEYS.apiKey],
    deviceName: stored[STORAGE_KEYS.deviceName]
  });
  renderHistory(stored[STORAGE_KEYS.history]);
}

async function startQrPairing() {
  stopPolling();
  setStatus('Starting pairing session...');
  pairBtn.disabled = true;

  try {
    const customRelayUrl = relayUrlInput.value.trim() || DEFAULT_RELAY_URL;
    const response = await chrome.runtime.sendMessage({
      type: 'CLICK_TO_CALL_PAIR_START',
      relayUrl: customRelayUrl
    });

    if (!response?.ok) {
      throw new Error(response?.error || 'Could not start pairing session.');
    }

    const qrPayload = JSON.stringify({
      v: 1,
      url: response.relayUrl,
      sessionId: response.sessionId,
      secret: response.secret
    });

    await QRCode.toCanvas(qrCanvas, qrPayload, {
      width: 200,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' }
    });

    qrSection.hidden = false;
    qrHint.textContent = 'Open the Click to Call Android app and tap "Scan QR Code".';
    setStatus('QR code ready — waiting for phone scan.');

    const { sessionId, secret, relayUrl, expiresAt } = response;
    activePollTimer = setInterval(async () => {
      if (expiresAt && Date.now() > expiresAt) {
        stopPolling();
        setStatus('Pairing QR code expired. Tap "Pair Android Phone" to generate a new one.', true);
        return;
      }

      try {
        const poll = await chrome.runtime.sendMessage({
          type: 'CLICK_TO_CALL_PAIR_POLL',
          sessionId,
          secret,
          relayUrl
        });

        if (!poll?.ok) {
          stopPolling();
          setStatus(poll?.error || 'Pairing failed.', true);
          return;
        }

        if (poll.status === 'paired') {
          stopPolling();
          renderPairingState({
            pairingId: poll.pairingId,
            apiKey: 'stored',
            deviceName: poll.deviceName
          });
          setStatus(`Paired with ${poll.deviceName || 'Android Device'}!`);
        } else if (poll.status === 'expired' || poll.status === 'error') {
          stopPolling();
          setStatus(poll.error || 'Pairing session expired.', true);
        }
      } catch (error) {
        stopPolling();
        setStatus(error.message, true);
      }
    }, 2000);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    pairBtn.disabled = false;
  }
}

pairBtn.addEventListener('click', () => {
  startQrPairing();
});

cancelPairBtn.addEventListener('click', () => {
  stopPolling();
  setStatus('Pairing cancelled.');
});

unpairBtn.addEventListener('click', async () => {
  stopPolling();
  unpairBtn.disabled = true;
  try {
    const response = await chrome.runtime.sendMessage({ type: 'CLICK_TO_CALL_UNPAIR' });
    if (!response?.ok) {
      throw new Error(response?.error || 'Failed to unpair.');
    }
    renderPairingState({ pairingId: '', apiKey: '', deviceName: '' });
    setStatus('Unpaired device and removed cloud pairing record.');
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    unpairBtn.disabled = false;
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  await chrome.storage.local.set({
    [STORAGE_KEYS.relayUrl]: (relayUrlInput.value.trim() || DEFAULT_RELAY_URL).replace(/\/+$/, ''),
    [STORAGE_KEYS.defaultCountry]: defaultCountryInput.value || DEFAULT_COUNTRY,
    [STORAGE_KEYS.enabled]: enabledInput.checked
  });

  setStatus('Settings saved.');
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') {
    return;
  }

  if (changes[STORAGE_KEYS.history]) {
    renderHistory(changes[STORAGE_KEYS.history].newValue || []);
  }
  if (changes[STORAGE_KEYS.pairingId] || changes[STORAGE_KEYS.apiKey] || changes[STORAGE_KEYS.deviceName]) {
    loadSettings().catch(() => {});
  }
});

window.addEventListener('unload', stopPolling);

loadSettings().catch((error) => setStatus(error.message, true));
