class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = (message) => { throw new HttpError(400, message); };

const LEVELS = ['Remedial', 'High School', 'Freshman'];
const TYPES = ['Notes', 'Past Exam', 'Syllabus', 'Guide'];
const STATUSES = ['draft', 'published', 'archived'];

function text(value, name, { max = 200, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    return required ? bad(`${name} is required`) : '';
  }
  if (typeof value !== 'string') bad(`${name} must be text`);
  const clean = value.replace(/\u0000/g, '').trim();
  if (required && !clean) bad(`${name} is required`);
  if (clean.length > max) bad(`${name} must be at most ${max} characters`);
  return clean;
}

function oneOf(value, list, name) {
  return list.includes(value) ? value : bad(`${name} must be one of: ${list.join(', ')}`);
}

function int(value, name, { min = 1, max = 2147483647 } = {}) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(number) || number < min || number > max) bad(`${name} is invalid`);
  return number;
}

function uuid(value, name) {
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return typeof value === 'string' && pattern.test(value) ? value : bad(`${name} is invalid`);
}

// Only https links; optionally restricted to ALLOWED_RESOURCE_HOSTS (comma separated).
function httpsUrl(value, name, { required = true, hosts = '' } = {}) {
  const raw = text(value, name, { max: 1000, required });
  if (!raw) return null;
  let url;
  try { url = new URL(raw); } catch { bad(`${name} must be a valid URL`); }
  if (url.protocol !== 'https:' || url.username || url.password) bad(`${name} must be an https:// link`);
  const allowed = hosts.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(url.hostname)) bad(`${name} host is not on the allowed list`);
  return url.href;
}

module.exports = { HttpError, bad, text, oneOf, int, uuid, httpsUrl, LEVELS, TYPES, STATUSES };
