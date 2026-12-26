const express = require('express');
const { pool, transaction } = require('../db');
const { login, requireAdmin, hashPassword } = require('../auth');
const { presignUpload } = require('../storage');
const { limiter } = require('./public');
const v = require('../validate');

const router = express.Router();

router.post('/login', limiter(10, 15), (req, res) => res.json(login(req.body?.token)));
router.use(requireAdmin);

/* ---------- Resources ---------- */
function resourceValues(body = {}) {
  return [
    v.text(body.title, 'Title'),
    v.text(body.description, 'Description', { max: 2000, required: false }),
    v.oneOf(body.level, v.LEVELS, 'level'),
    v.text(body.subject, 'Subject', { max: 80 }),
    v.oneOf(body.type, v.TYPES, 'type'),
    v.httpsUrl(body.fileUrl, 'File link', { hosts: process.env.ALLOWED_RESOURCE_HOSTS }),
    v.text(body.storageKey, 'Storage key', { max: 300, required: false }) || null,
    v.oneOf(body.status, v.STATUSES, 'status'),
    body.isFree === true,
  ];
}

router.get('/resources', async (req, res) => {
  res.json((await pool.query('SELECT * FROM resources ORDER BY updated_at DESC, id DESC')).rows);
});

router.post('/resources', async (req, res) => {
  const { rows } = await pool.query(
    `INSERT INTO resources (title, description, level, subject, type, file_url, storage_key, status, is_free)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`, resourceValues(req.body));
  res.status(201).json(rows[0]);
});

router.put('/resources/:id', async (req, res) => {
  const { rows } = await pool.query(
    `UPDATE resources SET title = $1, description = $2, level = $3, subject = $4, type = $5, file_url = $6,
       storage_key = $7, status = $8, is_free = $9, updated_at = now() WHERE id = $10 RETURNING *`,
    [...resourceValues(req.body), v.int(req.params.id, 'id')]);
  if (!rows[0]) throw new v.HttpError(404, 'Resource not found');
  res.json(rows[0]);
});

router.post('/uploads', async (req, res) => res.json(await presignUpload(req.body || {})));

/* ---------- Quizzes ---------- */
function parseQuestion(input = {}, index) {
  const label = `Question ${index + 1}`;
  const kind = v.oneOf(input.kind, ['multiple_choice', 'short_answer'], `${label} kind`);
  if (!Array.isArray(input.answers)) v.bad(`${label} needs a correct answer`);
  let options = [];
  let answers;
  if (kind === 'multiple_choice') {
    if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 8) v.bad(`${label} needs 2 to 8 options`);
    options = input.options.map((option) => v.text(option, `${label} option`, { max: 300 }));
    answers = [v.int(input.answers[0], `${label} correct option`, { min: 0, max: options.length - 1 })];
  } else {
    if (input.answers.length < 1 || input.answers.length > 10) v.bad(`${label} needs 1 to 10 accepted answers`);
    answers = input.answers.map((answer) => v.text(answer, `${label} answer`, { max: 300 }));
  }
  return {
    id: input.id ? v.int(input.id, `${label} id`) : null,
    kind,
    prompt: v.text(input.prompt, `${label} prompt`, { max: 2000 }),
    topic: v.text(input.topic, `${label} topic`, { max: 80 }),
    options: JSON.stringify(options),
    answers: JSON.stringify(answers),
    explanation: v.text(input.explanation, `${label} explanation`, { max: 2000 }),
  };
}

async function saveQuiz(quizId, body = {}) {
  if (!Array.isArray(body.questions) || body.questions.length > 100) v.bad('Provide a list of up to 100 questions');
  const questions = body.questions.map(parseQuestion);
  const status = v.oneOf(body.status, v.STATUSES, 'status');
  if (status === 'published' && !questions.length) v.bad('Add a question before publishing');
  const values = [
    v.text(body.title, 'Title'),
    v.oneOf(body.level, v.LEVELS, 'level'),
    v.text(body.subject, 'Subject', { max: 80 }),
    v.text(body.topic, 'Topic', { max: 80 }),
    body.timeLimitSeconds ? v.int(body.timeLimitSeconds, 'Time limit', { min: 30, max: 14400 }) : null,
    status,
    body.isFree === true,
  ];

  return transaction(async (db) => {
    const { rows } = quizId
      ? await db.query(`UPDATE quizzes SET title = $1, level = $2, subject = $3, topic = $4, time_limit_seconds = $5,
                          status = $6, is_free = $7, updated_at = now() WHERE id = $8 RETURNING id`, [...values, quizId])
      : await db.query(`INSERT INTO quizzes (title, level, subject, topic, time_limit_seconds, status, is_free)
                          VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, values);
    if (!rows[0]) throw new v.HttpError(404, 'Quiz not found');
    const id = rows[0].id;

    // Keep existing question ids so students who are mid-quiz can still submit.
    const kept = questions.map((question) => question.id).filter(Boolean);
    await db.query('DELETE FROM quiz_questions WHERE quiz_id = $1 AND NOT (id = ANY($2::int[]))', [id, kept]);
    for (const [index, q] of questions.entries()) {
      const fields = [id, index + 1, q.kind, q.prompt, q.topic, q.options, q.answers, q.explanation];
      if (q.id) {
        const updated = await db.query(
          `UPDATE quiz_questions SET position = $2, kind = $3, prompt = $4, topic = $5, options = $6, answers = $7,
             explanation = $8 WHERE quiz_id = $1 AND id = $9`, [...fields, q.id]);
        if (!updated.rowCount) v.bad('A question does not belong to this quiz');
      } else {
        await db.query(
          `INSERT INTO quiz_questions (quiz_id, position, kind, prompt, topic, options, answers, explanation)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, fields);
      }
    }
    return { id };
  });
}

router.get('/quizzes', async (req, res) => {
  res.json((await pool.query('SELECT id, title, level, subject, status, is_free FROM quizzes ORDER BY updated_at DESC, id DESC')).rows);
});

router.get('/quizzes/:id', async (req, res) => {
  const id = v.int(req.params.id, 'id');
  const quiz = (await pool.query('SELECT * FROM quizzes WHERE id = $1', [id])).rows[0];
  if (!quiz) throw new v.HttpError(404, 'Quiz not found');
  const questions = (await pool.query('SELECT * FROM quiz_questions WHERE quiz_id = $1 ORDER BY position, id', [id])).rows;
  res.json({ ...quiz, questions });
});

router.post('/quizzes', async (req, res) => res.status(201).json(await saveQuiz(null, req.body)));
router.put('/quizzes/:id', async (req, res) => res.json(await saveQuiz(v.int(req.params.id, 'id'), req.body)));

/* ---------- Help requests ---------- */
const HELP_STATUSES = ['open', 'answered', 'closed'];

router.get('/help-requests', async (req, res) => {
  const status = req.query.status ? v.oneOf(req.query.status, HELP_STATUSES, 'status') : null;
  const { rows } = await pool.query(
    'SELECT * FROM help_requests WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC, id DESC LIMIT 200', [status]);
  res.json(rows);
});

router.patch('/help-requests/:id', async (req, res) => {
  const id = v.int(req.params.id, 'id');
  const status = req.body?.status ? v.oneOf(req.body.status, HELP_STATUSES, 'status') : null;
  const reply = v.text(req.body?.reply, 'Reply', { max: 4000, required: false });
  const entry = reply ? JSON.stringify([{ message: reply, at: new Date().toISOString() }]) : '[]';
  const { rows } = await pool.query(
    `UPDATE help_requests SET status = COALESCE($1, status), replies = replies || $2::jsonb, updated_at = now()
     WHERE id = $3 RETURNING *`, [status, entry, id]);
  if (!rows[0]) throw new v.HttpError(404, 'Request not found');
  res.json(rows[0]);
});

/* ---------- Payments and students ---------- */
router.get('/payments', async (req, res) => {
  const status = req.query.status ? v.oneOf(req.query.status, ['pending', 'approved', 'rejected'], 'status') : null;
  const { rows } = await pool.query(
    `SELECT p.*, s.name, s.login, s.level FROM payments p JOIN students s ON s.id = p.student_id
     WHERE ($1::text IS NULL OR p.status = $1) ORDER BY p.id DESC LIMIT 200`, [status]);
  res.json(rows);
});

// Approving unlocks the student; rejecting an approved payment locks them again.
router.patch('/payments/:id', async (req, res) => {
  const id = v.int(req.params.id, 'id');
  const status = v.oneOf(req.body?.status, ['approved', 'rejected'], 'status');
  const payment = await transaction(async (db) => {
    const { rows } = await db.query('UPDATE payments SET status = $1, reviewed_at = now() WHERE id = $2 RETURNING *', [status, id]);
    if (!rows[0]) throw new v.HttpError(404, 'Payment not found');
    await db.query(
      `UPDATE students SET paid_at = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE student_id = $1 AND status = 'approved')
         THEN COALESCE(paid_at, now()) END WHERE id = $1`, [rows[0].student_id]);
    return rows[0];
  }).catch((error) => {
    if (error.code === '23505') throw new v.HttpError(409, 'Another payment already uses this number, or one is pending');
    throw error;
  });
  res.json(payment);
});

router.post('/students/password', async (req, res) => {
  const login = v.text(req.body?.login, 'Student login', { max: 120 }).toLowerCase();
  const next = v.text(req.body?.password, 'New password', { max: 100 });
  if (next.length < 8) v.bad('Password must be at least 8 characters');
  const { rowCount } = await pool.query('UPDATE students SET password_hash = $1 WHERE login = $2', [await hashPassword(next), login]);
  if (!rowCount) throw new v.HttpError(404, 'No student with that login');
  res.json({ ok: true });
});

module.exports = router;
