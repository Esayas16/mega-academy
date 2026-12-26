// Shared helpers. All user content is inserted as text, never as HTML.
const LEVELS = ['Remedial', 'High School', 'Freshman'];
const TYPES = ['Notes', 'Past Exam', 'Syllabus', 'Guide'];

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const $ = (selector) => document.querySelector(selector);
const safeUrl = (url) => (/^https:\/\//i.test(url) ? url : '#');
const options = (values, selected) => values.map((v) => el('option', { value: v, selected: v === selected }, v));

function studentToken(value) {
  try {
    if (value !== undefined) localStorage.setItem('mega-student', value);
    return localStorage.getItem('mega-student') || '';
  } catch {
    return (window.megaStudent = value ?? window.megaStudent ?? '');
  }
}

const unlockLink = () => el('a', { className: 'btn accent', href: 'account.html' }, 'Unlock with a one-time payment');

async function api(path, { method = 'GET', body, token, headers = {} } = {}) {
  let response;
  const bearer = token || studentToken();
  try {
    response = await fetch(`${window.MEGA_CONFIG.API_BASE_URL}/api${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. A free server can take a minute to wake up, so try again shortly.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || `Request failed (${response.status})`), { status: response.status });
  }
  return data;
}

function notice(message, isError = false) {
  const box = $('#notice');
  box.textContent = message;
  box.className = `notice${isError ? ' error' : ''}`;
  box.hidden = !message;
  if (message) box.scrollIntoView({ block: 'nearest' });
}

const fail = (error) => notice(error.message, true);

// Anonymous id for quiz history. Falls back to a per-page id if storage is blocked.
function sessionId() {
  const fresh = () => (crypto.randomUUID ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
  try {
    let id = localStorage.getItem('mega-session');
    if (!id) localStorage.setItem('mega-session', (id = fresh()));
    return id;
  } catch {
    return (window.megaSession ||= fresh());
  }
}
