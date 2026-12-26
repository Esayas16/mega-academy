// Needs a throwaway database with schema.sql + seed.sql applied: DATABASE_URL=... npm test
process.env.ADMIN_TOKEN = 'test-token-test-token-test-token';
process.env.CORS_ORIGIN = 'https://student.github.io';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const app = require('../src/app');
const { pool } = require('../src/db');

let server;
let base;
let paid;   // Authorization header of an approved student
let admin;
const session = '11111111-2222-4333-8444-555555555555';

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, headers: response.headers, data: await response.json().catch(() => null) };
}

before(async () => {
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

test('CORS allows only the configured origin', async () => {
  const ok = await call('/api/config', { headers: { Origin: 'https://student.github.io' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://student.github.io');
  const other = await call('/api/config', { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

const unique = Date.now();
const adminLogin = async () => {
  const { data } = await call('/api/admin/login', { method: 'POST', body: { token: process.env.ADMIN_TOKEN } });
  return { Authorization: `Bearer ${data.session}` };
};

test('unpaid students get only free samples; approval unlocks', async () => {
  const list = (await call('/api/resources')).data.resources;
  assert.ok(list.every((r) => !('file_url' in r)));
  const locked = list.find((r) => !r.is_free);
  const free = list.find((r) => r.is_free);
  assert.equal((await call(`/api/resources/${locked.id}`)).data.file_url, undefined);
  assert.ok((await call(`/api/resources/${free.id}`)).data.file_url);

  const account = { name: 'Lia', login: `lia${unique}@example.com`, password: 'password123', level: 'Remedial' };
  const made = await call('/api/account/register', { method: 'POST', body: account });
  assert.equal(made.status, 201);
  assert.equal((await call('/api/account/register', { method: 'POST', body: account })).status, 409);
  paid = { Authorization: `Bearer ${made.data.token}` };
  assert.equal((await call(`/api/resources/${locked.id}/view`, { method: 'POST', headers: paid })).status, 402);
  assert.equal((await call('/api/admin/payments', { headers: paid })).status, 401);
  const quiz = (await call('/api/quizzes')).data.find((q) => q.locked);
  assert.equal((await call(`/api/quizzes/${quiz.id}`, { headers: paid })).status, 402);
  assert.equal((await call(`/api/quizzes/${quiz.id}/check`, { method: 'POST', body: {}, headers: paid })).status, 402);
  assert.equal((await call('/api/help-requests', { method: 'POST', body: {}, headers: paid })).status, 402);

  const payment = { method: 'Telebirr', reference: `TX${unique}` };
  assert.equal((await call('/api/account/payments', { method: 'POST', body: payment, headers: paid })).status, 201);
  assert.equal((await call('/api/account/payments', { method: 'POST', body: payment, headers: paid })).status, 409);
  assert.equal((await call(`/api/resources/${locked.id}`, { headers: paid })).data.locked, true);

  const owner = await adminLogin();
  const pending = (await call('/api/admin/payments?status=pending', { headers: owner })).data.find((p) => p.reference === payment.reference);
  assert.equal(pending.amount, 200);
  await call(`/api/admin/payments/${pending.id}`, { method: 'PATCH', body: { status: 'approved' }, headers: owner });
  assert.ok((await call(`/api/resources/${locked.id}`, { headers: paid })).data.file_url);
  assert.equal((await call(`/api/quizzes/${quiz.id}`, { headers: paid })).status, 200);

  await call(`/api/admin/payments/${pending.id}`, { method: 'PATCH', body: { status: 'rejected' }, headers: owner });
  assert.equal((await call(`/api/resources/${locked.id}`, { headers: paid })).data.locked, true);
  await call(`/api/admin/payments/${pending.id}`, { method: 'PATCH', body: { status: 'approved' }, headers: owner });
});

test('library filters, views and injection attempts', async () => {
  const list = await call('/api/resources?level=Freshman&type=Notes');
  assert.ok(list.data.resources.length > 0);
  assert.ok(list.data.resources.every((r) => r.level === 'Freshman' && r.type === 'Notes'));
  const injected = await call(`/api/resources?subject=${encodeURIComponent("x' OR '1'='1")}`);
  assert.equal(injected.data.resources.length, 0);
  const id = list.data.resources[0].id;
  const first = await call(`/api/resources/${id}/view`, { method: 'POST', headers: paid });
  const second = await call(`/api/resources/${id}/view`, { method: 'POST', headers: paid });
  assert.equal(second.data.view_count, first.data.view_count + 1);
  assert.equal((await call('/api/resources/abc')).status, 400);
});

test('quiz hides answers, grades, and records weak topics', async () => {
  const quizzes = (await call('/api/quizzes')).data;
  const quiz = (await call(`/api/quizzes/${quizzes.find((q) => q.title === 'Algebra readiness').id}`)).data;
  assert.ok(quiz.questions.every((q) => !('answers' in q) && !('explanation' in q)));
  const [a, b, c] = quiz.questions;
  const result = await call(`/api/quizzes/${quiz.id}/attempts`, {
    method: 'POST', body: { sessionId: session, answers: { [a.id]: 0, [b.id]: 0, [c.id]: ' 5.0 ' } },
  });
  assert.equal(result.status, 201);
  assert.equal(result.data.score, 2);
  const progress = await call('/api/progress', { headers: { 'X-Session-Id': session } });
  assert.equal(progress.data.topics[0].topic, 'Factoring');
});

test('help requests validate and are rate limited', async () => {
  const body = { name: 'Sam', contact: 'sam@example.com', level: 'Freshman', subject: 'Physics', question: 'Help?' };
  assert.equal((await call('/api/help-requests', { method: 'POST', body: { ...body, contact: 'nope' }, headers: paid })).status, 400);
  assert.equal((await call('/api/help-requests', { method: 'POST', body: { ...body, attachmentUrl: 'javascript:alert(1)' }, headers: paid })).status, 400);
  assert.equal((await call('/api/help-requests', { method: 'POST', body, headers: paid })).status, 201);
  const statuses = [];
  for (let i = 0; i < 4; i += 1) statuses.push((await call('/api/help-requests', { method: 'POST', body, headers: paid })).status);
  assert.equal(statuses.at(-1), 429);
});

test('admin needs a session and can manage content', async () => {
  assert.equal((await call('/api/admin/resources')).status, 401);
  assert.equal((await call('/api/admin/resources', { headers: { Authorization: 'Bearer 9999999999999.forged' } })).status, 401);
  assert.equal((await call('/api/admin/login', { method: 'POST', body: { token: 'wrong' } })).status, 401);
  const login = await call('/api/admin/login', { method: 'POST', body: { token: process.env.ADMIN_TOKEN } });
  admin = { Authorization: `Bearer ${login.data.session}` };

  const resource = { title: 'Draft', level: 'Freshman', subject: 'Chemistry', type: 'Guide', fileUrl: 'https://example.com/a.pdf', status: 'draft' };
  const made = await call('/api/admin/resources', { method: 'POST', body: resource, headers: admin });
  assert.equal(made.status, 201);
  assert.equal((await call(`/api/resources/${made.data.id}`)).status, 404);
  await call(`/api/admin/resources/${made.data.id}`, { method: 'PUT', body: { ...resource, status: 'published' }, headers: admin });
  assert.equal((await call(`/api/resources/${made.data.id}`)).status, 200);

  const quiz = {
    title: 'New', level: 'Freshman', subject: 'Chemistry', topic: 'Atoms', status: 'published',
    questions: [{ kind: 'short_answer', prompt: 'Symbol for gold?', topic: 'Elements', answers: ['Au'], explanation: 'From Latin aurum.' }],
  };
  const created = await call('/api/admin/quizzes', { method: 'POST', body: quiz, headers: admin });
  assert.equal(created.status, 201);
  const full = (await call(`/api/admin/quizzes/${created.data.id}`, { headers: admin })).data;
  const saved = await call(`/api/admin/quizzes/${created.data.id}`, { method: 'PUT', body: { ...quiz, questions: full.questions }, headers: admin });
  assert.equal(saved.status, 200);
  const after = (await call(`/api/admin/quizzes/${created.data.id}`, { headers: admin })).data;
  assert.equal(after.questions[0].id, full.questions[0].id);

  const open = (await call('/api/admin/help-requests?status=open', { headers: admin })).data;
  const patched = await call(`/api/admin/help-requests/${open[0].id}`, { method: 'PATCH', body: { status: 'answered', reply: 'Done' }, headers: admin });
  assert.equal(patched.data.status, 'answered');
  assert.equal(patched.data.replies.length, 1);

  assert.equal((await call('/api/admin/uploads', { method: 'POST', body: {}, headers: admin })).status, 503);
});
