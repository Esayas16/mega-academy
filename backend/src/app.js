const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { pool } = require('./db');

const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));   // Render runs one proxy in front

// CORS_ORIGIN is an origin only (scheme + host), e.g. https://yourname.github.io
const origins = (process.env.CORS_ORIGIN || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);

app.use(helmet());
app.use(cors({ origin: origins, methods: ['GET', 'POST', 'PUT', 'PATCH'], maxAge: 600 }));
app.use(express.json({ limit: '200kb' }));

app.get('/health', async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
});
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/public').router);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

app.use((error, req, res, next) => {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  const message = error.type === 'entity.parse.failed' ? 'Invalid JSON'
    : status === 500 ? 'Something went wrong on the server' : error.message;
  res.status(status).json({ error: message });
});

module.exports = app;
