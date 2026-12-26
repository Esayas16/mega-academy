const crypto = require('node:crypto');
const { HttpError } = require('./validate');

const SESSION_MS = 8 * 60 * 60 * 1000;

function secret() {
  const token = process.env.ADMIN_TOKEN || '';
  if (token.length < 24) throw new HttpError(503, 'Admin is disabled: set ADMIN_TOKEN (24+ characters)');
  return token;
}

const hash = (value) => crypto.createHash('sha256').update(value).digest();
const sign = (value) => crypto.createHmac('sha256', secret()).update(value).digest('base64url');
const equal = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));

// Exchange ADMIN_TOKEN for a short-lived signed session. Changing ADMIN_TOKEN ends all sessions.
function login(token) {
  if (typeof token !== 'string' || !equal(token, secret())) throw new HttpError(401, 'Wrong admin token');
  const expires = String(Date.now() + SESSION_MS);
  return { session: `${expires}.${sign(expires)}`, expiresAt: Number(expires) };
}

function requireAdmin(req, res, next) {
  const [expires = '', signature = ''] = (req.get('authorization') || '').replace(/^Bearer /, '').split('.');
  if (!(Number(expires) > Date.now()) || !equal(signature, sign(expires))) {
    throw new HttpError(401, 'Please sign in again');
  }
  next();
}

/* ---------- Students ---------- */
const scrypt = require('node:util').promisify(crypto.scrypt);
const STUDENT_MS = 30 * 24 * 60 * 60 * 1000;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 32)).toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, expected] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(password, salt, 32), Buffer.from(expected, 'hex'));
}

// A different prefix and shape from admin sessions, so one can never pass as the other.
// The password hash is signed too: resetting a password ends that student's sessions.
const studentSignature = (id, expires, passwordHash) => sign(`student:${id}:${expires}:${passwordHash}`);

function studentToken(student) {
  const expires = Date.now() + STUDENT_MS;
  return `${student.id}.${expires}.${studentSignature(student.id, expires, student.password_hash)}`;
}

// Sets req.student when a valid token is sent. Paid status is read fresh from the database.
async function loadStudent(req, res, next) {
  const [id, expires, signature] = (req.get('authorization') || '').replace(/^Bearer /, '').split('.');
  if (/^\d{1,9}$/.test(id || '') && signature && Number(expires) > Date.now()) {
    const { pool } = require('./db');
    const student = (await pool.query('SELECT * FROM students WHERE id = $1', [Number(id)])).rows[0];
    if (student && equal(signature, studentSignature(student.id, expires, student.password_hash))) req.student = student;
  }
  next();
}

module.exports = { login, requireAdmin, hashPassword, checkPassword, studentToken, loadStudent };
