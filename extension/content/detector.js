import { DEFAULT_COUNTRY, extractPhoneMatches, shouldSkipNode } from '../utils/phone-utils.js';

const LINK_CLASS = 'click-to-call-link';
const WRAPPER_ATTR = 'data-click-to-call-processed';
const TOAST_ID = 'click-to-call-toast';

let currentEnabled = true;
let currentDefaultCountry = DEFAULT_COUNTRY;
let observer = null;
let toastTimer = null;

function showToast(message, variant = 'info') {
  let toast = document.getElementById(TOAST_ID);
  if (!toast) {
    toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.className = 'click-to-call-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body?.appendChild(toast);
  }

  toast.textContent = message;
  toast.dataset.variant = variant;
  toast.classList.add('is-visible');

  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
  }, 3500);
}

function createLink(number, label) {
  const link = document.createElement('button');
  link.type = 'button';
  link.className = LINK_CLASS;
  link.textContent = label;
  link.dataset.number = number;
  link.setAttribute('aria-label', `Call ${label}`);
  link.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();

    showToast(`Sending ${number} to your phone...`, 'info');

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'CLICK_TO_CALL_SEND',
        number
      });

      if (!response?.ok) {
        throw new Error(response?.error || 'Unknown relay error');
      }

      const device = response.entry?.deviceName || 'your phone';
      showToast(`Sent ${number} to ${device}`, 'success');
    } catch (error) {
      console.error('click-to-call relay failed', error);
      showToast(`Click to Call failed: ${error.message}`, 'error');
    }
  });

  return link;
}

function replaceTextNode(textNode) {
  if (!currentEnabled || !textNode || textNode.nodeType !== Node.TEXT_NODE || shouldSkipNode(textNode)) {
    return;
  }

  const text = textNode.textContent;
  if (!text || !text.trim()) {
    return;
  }

  const matches = extractPhoneMatches(text, currentDefaultCountry);
  if (matches.length === 0) {
    return;
  }

  const fragment = document.createDocumentFragment();
  let cursor = 0;

  for (const match of matches) {
    if (match.startsAt > cursor) {
      fragment.appendChild(document.createTextNode(text.slice(cursor, match.startsAt)));
    }

    fragment.appendChild(createLink(match.number, text.slice(match.startsAt, match.endsAt)));
    cursor = match.endsAt;
  }

  if (cursor < text.length) {
    fragment.appendChild(document.createTextNode(text.slice(cursor)));
  }

  const wrapper = document.createElement('span');
  wrapper.setAttribute(WRAPPER_ATTR, 'true');
  wrapper.dataset.originalText = text;
  wrapper.appendChild(fragment);
  textNode.parentNode?.replaceChild(wrapper, textNode);
}

function unwrapAll() {
  const wrappers = document.querySelectorAll(`span[${WRAPPER_ATTR}]`);
  for (const wrapper of wrappers) {
    const original = wrapper.dataset.originalText ?? wrapper.textContent ?? '';
    wrapper.parentNode?.replaceChild(document.createTextNode(original), wrapper);
  }
}

function scanNode(root) {
  if (!currentEnabled || !root) {
    return;
  }

  if (root.nodeType === Node.TEXT_NODE) {
    replaceTextNode(root);
    return;
  }

  if (root.nodeType !== Node.ELEMENT_NODE) {
    return;
  }

  const element = root;
  if (element.id === TOAST_ID || element.closest(`[${WRAPPER_ATTR}]`)) {
    return;
  }

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (shouldSkipNode(node) || !node.textContent?.trim()) {
        return NodeFilter.FILTER_REJECT;
      }
      if (node.parentElement?.closest(`#${TOAST_ID}, [${WRAPPER_ATTR}]`)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const textNodes = [];
  let current;
  while ((current = walker.nextNode())) {
    textNodes.push(current);
  }

  for (const textNode of textNodes) {
    replaceTextNode(textNode);
  }
}

function startObserver() {
  if (!document.body || observer) {
    return;
  }

  scanNode(document.body);

  observer = new MutationObserver((mutations) => {
    if (!currentEnabled) {
      return;
    }
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        scanNode(node);
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
}

async function init() {
  try {
    const stored = await chrome.storage.local.get({
      enabled: true,
      defaultCountry: DEFAULT_COUNTRY
    });
    currentEnabled = Boolean(stored.enabled);
    currentDefaultCountry = stored.defaultCountry || DEFAULT_COUNTRY;
  } catch {
    currentEnabled = true;
    currentDefaultCountry = DEFAULT_COUNTRY;
  }

  if (currentEnabled) {
    startObserver();
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') {
      return;
    }

    const enabledChanged = 'enabled' in changes;
    const countryChanged = 'defaultCountry' in changes;

    if (enabledChanged) {
      currentEnabled = Boolean(changes.enabled.newValue);
    }
    if (countryChanged) {
      currentDefaultCountry = changes.defaultCountry.newValue || DEFAULT_COUNTRY;
    }

    if (enabledChanged || countryChanged) {
      stopObserver();
      unwrapAll();
      if (currentEnabled) {
        startObserver();
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
