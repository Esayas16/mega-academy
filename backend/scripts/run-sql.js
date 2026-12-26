// Runs a .sql file against DATABASE_URL (so you don't need psql installed).
const fs = require('node:fs');
const path = require('node:path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile) && process.loadEnvFile) process.loadEnvFile(envFile);

const { pool } = require('../src/db');

(async () => {
  const file = path.resolve(__dirname, '..', process.argv[2]);
  await pool.query(fs.readFileSync(file, 'utf8'));
  console.log(`Ran ${process.argv[2]}`);
  await pool.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
