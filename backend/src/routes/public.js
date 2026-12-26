const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { pool } = require('../db');
const { feedback } = require('../grading');
const { notifyOwner } = require('../notify');
const v = require('../validate');
const { loadStudent } = require('../auth');
const { downloadUrl } = require('../storage');

const canOpen = (req, item) => item.is_free || Boolean(req.student?.paid_at);
function requireAccess(req, item) {
  if (!canOpen(req, item)) throw new v.HttpError(402, 'This is locked. Create an account and pay once to unlock it.');
}

const limiter = (limit, minutes) => rateLimit({
  windowMs: minutes * 60 * 1000,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a few minutes and try again.' },
});

const router = express.Router();
const contactLimit = limiter(5, 15);
const quizLimit = limiter(300, 15);   // generous: a whole class may share one IP address
const viewLimit = limiter(200, 15);

const RESOURCE_COLUMNS = 'id, title, description, level, subject, type, is_free, view_count, created_at, updated_at';

router.use(loadStudent);
router.use('/account', require('./account')(limiter));

router.get('/config', (req, res) => {
  const env = process.env;
  res.json({
    price: Number(env.PRICE_ETB || 200),
    telebirr: env.TELEBIRR_ACCOUNT || '',
    bank: env.BANK_ACCOUNT || '',
    ownerName: env.OWNER_NAME || 'The Mega Academy tutor',
    ownerEmail: env.OWNER_EMAIL || '',
    ownerTelegram: (env.OWNER_TELEGRAM || '').replace(/^@/, ''),
    availability: env.OWNER_AVAILABILITY || 'Weekdays, 16:00–20:00',
    responseTime: env.OWNER_RESPONSE_TIME || 'Usually within 2 days',
  });
});

router.get('/resources', async (req, res) => {
  const where = ["status = 'published'"];
  const values = [];
  const filters = { level: v.LEVELS, type: v.TYPES, subject: null };
  for (const [column, allowed] of Object.entries(filters)) {
    if (!req.query[column]) continue;
    values.push(allowed ? v.oneOf(req.query[column], allowed, column) : v.text(req.query[column], column, { max: 80 }));
    where.push(`${column} = $${values.length}`);   // column names come from the fixed list above
  }
  const [{ rows }, subjects] = await Promise.all([
    pool.query(`SELECT ${RESOURCE_COLUMNS} FROM resources WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 200`, values),
    pool.query("SELECT DISTINCT subject FROM resources WHERE status = 'published' ORDER BY subject"),
  ]);
  res.json({ resources: rows.map((row) => ({ ...row, locked: !canOpen(req, row) })), subjects: subjects.rows.map((row) => row.subject) });
});

router.get('/resources/:id', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${RESOURCE_COLUMNS}, file_url, storage_key FROM resources WHERE id = $1 AND status = 'published'`, [v.int(req.params.id, 'id')]);
  if (!rows[0]) throw new v.HttpError(404, 'Resource not found');
  const { file_url, storage_key, ...item } = rows[0];
  // The link leaves the server only for free samples and paid students.
  if (!canOpen(req, item)) return res.json({ ...item, locked: true });
  res.json({ ...item, locked: false, file_url: await downloadUrl(rows[0]) });
});

router.post('/resources/:id/view', viewLimit, async (req, res) => {
  const item = (await pool.query("SELECT is_free FROM resources WHERE id = $1 AND status = 'published'", [v.int(req.params.id, 'id')])).rows[0];
  if (item) requireAccess(req, item);
  const { rows } = await pool.query(
    "UPDATE resources SET view_count = view_count + 1 WHERE id = $1 AND status = 'published' RETURNING view_count",
    [v.int(req.params.id, 'id')]);
  if (!rows[0]) throw new v.HttpError(404, 'Resource not found');
  res.json(rows[0]);
});

router.get('/quizzes', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT z.id, z.title, z.level, z.subject, z.topic, z.time_limit_seconds, z.is_free, count(q.id)::int AS question_count
    FROM quizzes z JOIN quiz_questions q ON q.quiz_id = z.id
    WHERE z.status = 'published'
    GROUP BY z.id ORDER BY z.level DESC, z.subject, z.title`);
  res.json(rows.map((row) => ({ ...row, locked: !canOpen(req, row) })));
});

async function publishedQuiz(req) {
  const rawId = req.params.id;
  const id = v.int(rawId, 'quiz id');
  const quiz = (await pool.query(
    "SELECT id, title, level, subject, topic, time_limit_seconds, is_free FROM quizzes WHERE id = $1 AND status = 'published'", [id])).rows[0];
  if (!quiz) throw new v.HttpError(404, 'Quiz not found');
  requireAccess(req, quiz);
  const questions = (await pool.query(
    'SELECT id, kind, prompt, topic, options, answers, explanation FROM quiz_questions WHERE quiz_id = $1 ORDER BY position, id', [id])).rows;
  return { quiz, questions };
}

router.get('/quizzes/:id', async (req, res) => {
  const { quiz, questions } = await publishedQuiz(req);
  // Answers and explanations are never sent before the student answers.
  res.json({ ...quiz, questions: questions.map(({ answers, explanation, ...safe }) => safe) });
});

router.post('/quizzes/:id/check', quizLimit, async (req, res) => {
  const { questions } = await publishedQuiz(req);
  const question = questions.find((item) => item.id === req.body?.questionId);
  if (!question) throw new v.HttpError(409, 'This quiz has changed. Reload the page.');
  res.json(feedback(question, req.body.answer));
});

router.post('/quizzes/:id/attempts', quizLimit, async (req, res) => {
  const body = req.body || {};
  const sessionId = v.uuid(body.sessionId, 'sessionId');
  const nickname = v.text(body.nickname, 'Nickname', { max: 40, required: false }) || null;
  const duration = body.durationSeconds == null ? null : v.int(body.durationSeconds, 'Duration', { min: 0, max: 86400 });
  if (!body.answers || typeof body.answers !== 'object') v.bad('answers are required');

  const { quiz, questions } = await publishedQuiz(req);
  const results = questions.map((question) => feedback(question, body.answers[question.id]));
  const score = results.filter((result) => result.correct).length;
  await pool.query(
    `INSERT INTO quiz_attempts (quiz_id, session_id, nickname, score, total, duration_seconds, results)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [quiz.id, sessionId, nickname, score, results.length, duration,
      JSON.stringify(results.map(({ questionId, topic, correct }) => ({ questionId, topic, correct })))]);
  res.status(201).json({ score, total: results.length, results });
});

// The random session id lives in the student's browser; it is sent as a header to keep it out of URLs.
router.get('/progress', quizLimit, async (req, res) => {
  const sessionId = v.uuid(req.get('x-session-id'), 'session');
  const [attempts, topics] = await Promise.all([
    pool.query(`
      SELECT a.score, a.total, a.created_at, z.title FROM quiz_attempts a JOIN quizzes z ON z.id = a.quiz_id
      WHERE a.session_id = $1 ORDER BY a.created_at DESC LIMIT 20`, [sessionId]),
    pool.query(`
      SELECT z.subject, r->>'topic' AS topic, count(*)::int AS answered,
             count(*) FILTER (WHERE (r->>'correct')::boolean)::int AS correct
      FROM quiz_attempts a JOIN quizzes z ON z.id = a.quiz_id, jsonb_array_elements(a.results) r
      WHERE a.session_id = $1 GROUP BY z.subject, r->>'topic'
      ORDER BY count(*) FILTER (WHERE (r->>'correct')::boolean)::float / count(*), count(*) DESC`, [sessionId]),
  ]);
  res.json({ attempts: attempts.rows, topics: topics.rows });
});

router.post('/help-requests', contactLimit, async (req, res) => {
  const body = req.body || {};
  if (body.website) return res.status(201).json({ ok: true });   // honeypot field: bots fill it in
  requireAccess(req, { is_free: false });

  const contact = v.text(body.contact, 'Contact', { max: 120 });
  const looksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)
    || /^@[A-Za-z0-9_]{5,32}$/.test(contact)
    || /^\+?[\d\s().-]{7,20}$/.test(contact);
  if (!looksValid) v.bad('Enter an email, a @Telegram handle or a phone number');

  const { rows } = await pool.query(
    `INSERT INTO help_requests (student_name, contact, level, subject, question, attachment_url, resource_id)
     VALUES ($1, $2, $3, $4, $5, $6, (SELECT id FROM resources WHERE id = $7)) RETURNING *`,
    [
      v.text(body.name, 'Name', { max: 80 }),
      contact,
      v.oneOf(body.level, v.LEVELS, 'level'),
      v.text(body.subject, 'Subject', { max: 80 }),
      v.text(body.question, 'Question', { max: 4000 }),
      v.httpsUrl(body.attachmentUrl, 'Attachment link', { required: false }),
      body.resourceId ? v.int(body.resourceId, 'resourceId') : null,
    ]);
  // Don't make the student wait for, or fail because of, the alert provider.
  notifyOwner(rows[0]).catch((error) => console.error('Owner alert failed:', error.message));
  res.status(201).json({ ok: true, id: rows[0].id });
});

module.exports = { router, limiter };
