let token = '';
try { token = sessionStorage.getItem('mega-admin') || ''; } catch { /* storage blocked */ }

const view = $('#view');
const admin = (path, opts = {}) => api(`/admin${path}`, { ...opts, token });

function setToken(value) {
  token = value;
  try { sessionStorage.setItem('mega-admin', value); } catch { /* stays in memory */ }
  $('#login').hidden = Boolean(value);
  $('#console').hidden = !value;
  if (!value) view.replaceChildren();
}

function handle(error) {
  if (error.status === 401) setToken('');
  fail(error);
}

const field = (label, name, value = '', props = {}) => el('label', {}, label, el('input', { name, value: value ?? '', ...props }));
const area = (label, name, value = '') => el('label', {}, label, el('textarea', { name, rows: 3, value: value ?? '' }));
const choose = (label, name, values, value) => el('label', {}, label, el('select', { name }, options(values, value)));
const STATUSES = ['draft', 'published', 'archived'];
const freeBox = (checked) => el('label', {}, el('input', { type: 'checkbox', name: 'isFree', checked: Boolean(checked) }), 'Free sample (open to students who have not paid)');

function listView(title, items, onEdit) {
  view.replaceChildren(
    el('h2', {}, title),
    el('button', { className: 'btn accent', type: 'button', onclick: () => onEdit() }, 'Add new'),
    el('div', { className: 'grid' }, items.map((item) => el('div', { className: 'card' },
      el('span', { className: 'tag' }, item.status), item.is_free && el('span', { className: 'tag' }, 'Free sample'), el('h3', {}, item.title),
      el('p', { className: 'meta' }, `${item.level} · ${item.subject}`),
      el('button', { className: 'btn ghost', type: 'button', onclick: () => onEdit(item) }, 'Edit')))));
}

/* ---------- Resources ---------- */
async function resources() {
  listView('Resources', await admin('/resources'), editResource);
}

function editResource(item = {}) {
  let storageKey = item.storage_key || '';
  const link = field('File link (https)', 'fileUrl', item.file_url, { type: 'url', required: true });
  const picker = el('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg' });
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    const save = form.querySelector('[type=submit]');
    save.disabled = true;
    notice('Uploading…');
    try {
      const upload = await admin('/uploads', { method: 'POST', body: { fileName: file.name, contentType: file.type, size: file.size } });
      const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!response.ok) throw new Error(`Upload failed (${response.status}). Check the bucket CORS rules.`);
      link.querySelector('input').value = upload.fileUrl;
      storageKey = upload.key;
      notice('Uploaded. Press Save to attach it.');
    } catch (error) { handle(error); }
    save.disabled = false;
  });

  const form = el('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(form));
      try {
        await admin(item.id ? `/resources/${item.id}` : '/resources', { method: item.id ? 'PUT' : 'POST', body: { ...body, storageKey, isFree: form.querySelector('[name=isFree]').checked } });
        await resources();
        notice('Saved.');
      } catch (error) { handle(error); }
    },
  },
  el('h2', {}, item.id ? 'Edit resource' : 'New resource'),
  field('Title', 'title', item.title, { required: true, maxLength: 200 }),
  area('Description', 'description', item.description),
  choose('Level', 'level', LEVELS, item.level),
  field('Subject', 'subject', item.subject, { required: true, maxLength: 80 }),
  choose('Type', 'type', TYPES, item.type),
  link,
  el('label', {}, 'Or upload a file (PDF, PNG, JPEG, up to 25 MB)', picker),
  choose('Status', 'status', STATUSES, item.status || 'draft'),
  freeBox(item.is_free),
  el('button', { className: 'btn', type: 'submit' }, 'Save'));
  view.replaceChildren(form);
}

/* ---------- Quizzes ---------- */
async function quizzes() {
  listView('Quizzes', await admin('/quizzes'), async (item) => {
    try {
      editQuiz(item ? await admin(`/quizzes/${item.id}`) : {});
    } catch (error) { handle(error); }
  });
}

function questionEditor(question = {}) {
  const isChoice = question.kind !== 'short_answer';
  const lines = isChoice ? (question.options || []) : (question.answers || []);
  const kind = el('select', {}, el('option', { value: 'multiple_choice' }, 'Multiple choice'), el('option', { value: 'short_answer' }, 'Short answer'));
  kind.value = isChoice ? 'multiple_choice' : 'short_answer';
  const set = el('fieldset', {}, el('legend', {}, 'Question'),
    el('label', {}, 'Kind', kind),
    area('Prompt', 'prompt', question.prompt),
    field('Topic (used for weak-topic tracking)', 'topic', question.topic),
    area('Multiple choice: one option per line. Short answer: one accepted answer per line.', 'lines', lines.join('\n')),
    field('Multiple choice only: number of the correct line', 'correct', isChoice && question.answers ? question.answers[0] + 1 : 1, { type: 'number', min: 1, max: 8 }),
    area('Explanation', 'explanation', question.explanation),
    el('button', { className: 'btn ghost', type: 'button', onclick: () => set.remove() }, 'Remove question'));
  set.read = () => {
    const value = (name) => set.querySelector(`[name=${name}]`).value;
    const entries = value('lines').split('\n').map((line) => line.trim()).filter(Boolean);
    const choice = kind.value === 'multiple_choice';
    return {
      id: question.id,
      kind: kind.value,
      prompt: value('prompt'),
      topic: value('topic'),
      explanation: value('explanation'),
      options: choice ? entries : [],
      answers: choice ? [Number(value('correct')) - 1] : entries,
    };
  };
  return set;
}

function editQuiz(quiz) {
  const list = el('div', {}, (quiz.questions || []).map(questionEditor));
  const meta = el('div', {},
    field('Title', 'title', quiz.title, { required: true }),
    choose('Level', 'level', LEVELS, quiz.level),
    field('Subject', 'subject', quiz.subject, { required: true }),
    field('Topic', 'topic', quiz.topic, { required: true }),
    field('Time limit in seconds (blank for none)', 'timeLimitSeconds', quiz.time_limit_seconds, { type: 'number', min: 30 }),
    choose('Status', 'status', STATUSES, quiz.status || 'draft'),
    freeBox(quiz.is_free));
  const form = el('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      const value = (name) => meta.querySelector(`[name=${name}]`).value;
      const body = Object.fromEntries(['title', 'level', 'subject', 'topic', 'status'].map((n) => [n, value(n)]));
      body.timeLimitSeconds = Number(value('timeLimitSeconds')) || null;
      body.isFree = meta.querySelector('[name=isFree]').checked;
      body.questions = [...list.children].map((set) => set.read());
      try {
        await admin(quiz.id ? `/quizzes/${quiz.id}` : '/quizzes', { method: quiz.id ? 'PUT' : 'POST', body });
        await quizzes();
        notice('Saved.');
      } catch (error) { handle(error); }
    },
  },
  el('h2', {}, quiz.id ? 'Edit quiz' : 'New quiz'), meta, list,
  el('div', { className: 'row' },
    el('button', { className: 'btn ghost', type: 'button', onclick: () => list.append(questionEditor()) }, 'Add question'),
    el('button', { className: 'btn', type: 'submit' }, 'Save quiz')));
  view.replaceChildren(form);
}

/* ---------- Help requests ---------- */
async function requests(status = 'open') {
  const items = await admin(`/help-requests${status === 'all' ? '' : `?status=${status}`}`);
  const filter = el('select', { onchange: () => requests(filter.value).catch(handle) }, options(['open', 'answered', 'closed', 'all'], status));
  view.replaceChildren(el('h2', {}, 'Help requests'), el('label', {}, 'Show', filter),
    ...(items.length ? items.map((item) => requestCard(item, status)) : [el('p', {}, 'Nothing here.')]));
}

function requestCard(item, filter) {
  const reply = el('textarea', { rows: 3, maxLength: 4000 });
  const state = el('select', {}, options(['open', 'answered', 'closed'], item.status));
  const isEmail = item.contact.includes('@') && !item.contact.startsWith('@');
  const handleName = item.contact.startsWith('@') ? item.contact.slice(1) : '';
  return el('article', { className: 'card' },
    el('h3', {}, `#${item.id} ${item.subject}`),
    el('p', { className: 'meta' }, `${item.student_name} · ${item.contact} · ${item.level} · ${new Date(item.created_at).toLocaleString()}`),
    el('p', { className: 'pre' }, item.question),
    item.attachment_url && el('p', {}, el('a', { href: safeUrl(item.attachment_url), target: '_blank', rel: 'noopener noreferrer' }, 'Attachment (check the address before opening)')),
    item.replies.map((r) => el('p', { className: 'notice pre' }, `${new Date(r.at).toLocaleString()}: ${r.message}`)),
    el('label', {}, 'Reply', reply),
    el('label', {}, 'Status', state),
    el('div', { className: 'row' },
      isEmail && el('button', {
        className: 'btn ghost',
        type: 'button',
        onclick: () => { location.href = `mailto:${encodeURIComponent(item.contact).replace('%40', '@')}?subject=${encodeURIComponent(`Re: ${item.subject}`)}&body=${encodeURIComponent(reply.value)}`; },
      }, 'Open email draft'),
      handleName && el('a', { className: 'btn ghost', href: `https://t.me/${encodeURIComponent(handleName)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open Telegram'),
      el('button', {
        className: 'btn',
        type: 'button',
        onclick: async () => {
          try {
            await admin(`/help-requests/${item.id}`, { method: 'PATCH', body: { status: state.value, reply: reply.value } });
            await requests(filter);
            notice('Saved. Logging a reply does not send it; use the email or Telegram button.');
          } catch (error) { handle(error); }
        },
      }, 'Save status and log reply')));
}

/* ---------- Payments ---------- */
async function payments(status = 'pending') {
  const items = await admin(`/payments${status === 'all' ? '' : `?status=${status}`}`);
  const filter = el('select', { onchange: () => payments(filter.value).catch(handle) }, options(['pending', 'approved', 'rejected', 'all'], status));
  const review = async (item, next) => {
    if (!window.confirm(`${next === 'approved' ? 'Approve' : 'Reject'} ${item.reference} from ${item.name}?`)) return;
    try {
      await admin(`/payments/${item.id}`, { method: 'PATCH', body: { status: next } });
      await payments(status);
      notice('Saved.');
    } catch (error) { handle(error); }
  };
  const reset = el('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        await admin('/students/password', { method: 'POST', body: Object.fromEntries(new FormData(reset)) });
        reset.reset();
        notice('Password changed.');
      } catch (error) { handle(error); }
    },
  },
  el('h3', {}, 'Reset a student password'),
  field('Student email or phone (as shown above)', 'login', '', { required: true }),
  field('New password', 'password', '', { required: true, minLength: 8 }),
  el('button', { className: 'btn ghost' }, 'Change password'));

  view.replaceChildren(el('h2', {}, 'Payments'),
    el('p', {}, 'Check each transaction number and amount in your own Telebirr or bank records before approving.'),
    el('label', {}, 'Show', filter),
    ...(items.length ? items.map((item) => el('article', { className: 'card' },
      el('span', { className: 'tag' }, item.status),
      el('h3', {}, `${item.reference} · ${item.amount} birr`),
      el('p', { className: 'meta' }, `${item.name} · ${item.login} · ${item.level} · ${item.method} · ${new Date(item.created_at).toLocaleString()}`),
      el('div', { className: 'row' },
        item.status !== 'approved' && el('button', { className: 'btn', type: 'button', onclick: () => review(item, 'approved') }, 'Approve'),
        item.status !== 'rejected' && el('button', { className: 'btn ghost', type: 'button', onclick: () => review(item, 'rejected') }, 'Reject'))))
      : [el('p', {}, 'Nothing here.')]),
    reset);
}

const tabs = { payments, resources, quizzes, requests };
const open = (name) => { notice(''); return tabs[name]().catch(handle); };

$('#tabs').addEventListener('click', (event) => {
  if (event.target.dataset.tab) open(event.target.dataset.tab);
});
$('#logout').addEventListener('click', () => setToken(''));
$('#login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    const { session } = await api('/admin/login', { method: 'POST', body: { token: form.token.value } });
    form.reset();
    setToken(session);
    open('payments');
  } catch (error) { fail(error); }
});

setToken(token);
if (token) open('payments');
