const E164_REGEX = /^\+[1-9]\d{6,14}$/;
const ID_REGEX = /^[a-f0-9]{16,64}$/i;

function isValidE164(value) {
  return typeof value === 'string' && E164_REGEX.test(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIdentifier(value) {
  return typeof value === 'string' && ID_REGEX.test(value);
}

function sanitizeDeviceName(value) {
  if (typeof value !== 'string') {
    return 'Android Device';
  }
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60);
  return cleaned || 'Android Device';
}

module.exports = {
  E164_REGEX,
  ID_REGEX,
  isValidE164,
  isNonEmptyString,
  isValidIdentifier,
  sanitizeDeviceName,
};
