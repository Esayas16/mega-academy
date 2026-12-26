const express = require('express');
const { pool } = require('../db');
const { hashPassword, checkPassword, studentToken } = require('../auth');
const v = require('../validate');

const price = () => Number(process.env.PRICE_ETB || 200);

// Email, or an Ethiopian-style phone number normalised so 09.. and +2519.. match.
function loginName(value) {
  const raw = v.text(value, 'Email or phone', { max: 120 }).toLowerCase();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return raw;
  const digits = raw.replace(/[\s().-]/g, '');
  if (/^\+?\d{9,15}$/.test(digits)) return digits.replace(/^(\+?251|0)(?=\d{9}$)/, '+251');
  return v.bad('Enter an email address or phone number');
}

function password(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 100) v.bad('Password must be 8 to 100 characters');
  return value;
}

module.exports = (limiter) => {
  const router = express.Router();

  router.post('/register', limiter(30, 60), async (req, res) => {
    const body = req.body || {};
    const values = [
      v.text(body.name, 'Name', { max: 80 }),
      loginName(body.login),
      await hashPassword(password(body.password)),
      v.oneOf(body.level, v.LEVELS, 'level'),
    ];
    const { rows } = await pool.query(
      'INSERT INTO students (name, login, password_hash, level) VALUES ($1, $2, $3, $4) ON CONFLICT (login) DO NOTHING RETURNING *', values);
    if (!rows[0]) throw new v.HttpError(409, 'That email or phone already has an account. Sign in instead.');
    res.status(201).json({ token: studentToken(rows[0]) });
  });

  router.post('/login', limiter(30, 15), async (req, res) => {
    const student = (await pool.query('SELECT * FROM students WHERE login = $1', [loginName(req.body?.login)])).rows[0];
    if (!student || !(await checkPassword(password(req.body?.password), student.password_hash))) {
      throw new v.HttpError(401, 'Wrong email/phone or password');
    }
    res.json({ token: studentToken(student) });
  });

  router.get('/me', async (req, res) => {
    const student = req.student;
    if (!student) throw new v.HttpError(401, 'Please sign in');
    const payment = (await pool.query(
      'SELECT method, reference, status, created_at FROM payments WHERE student_id = $1 ORDER BY id DESC LIMIT 1', [student.id])).rows[0];
    res.json({ name: student.name, login: student.login, level: student.level, paid: Boolean(student.paid_at), payment: payment || null });
  });

  router.post('/payments', limiter(20, 60), async (req, res) => {
    if (!req.student) throw new v.HttpError(401, 'Please sign in');
    if (req.student.paid_at) throw new v.HttpError(409, 'Your account is already unlocked');
    const method = v.oneOf(req.body?.method, ['Telebirr', 'Bank transfer'], 'method');
    const reference = v.text(req.body?.reference, 'Transaction number', { max: 40 }).replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9-]{6,40}$/.test(reference)) v.bad('Enter the transaction number from your receipt');
    try {
      await pool.query('INSERT INTO payments (student_id, method, reference, amount) VALUES ($1, $2, $3, $4)',
        [req.student.id, method, reference, price()]);
    } catch (error) {
      if (error.code !== '23505') throw error;
      throw new v.HttpError(409, error.constraint === 'payments_pending_idx'
        ? 'You already have a payment waiting for approval' : 'That transaction number was already submitted');
    }
    res.status(201).json({ ok: true });
  });

  return router;
};
