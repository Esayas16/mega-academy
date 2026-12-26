-- Mega Academy schema (PostgreSQL 13+). Safe to run more than once.
BEGIN;

CREATE TABLE IF NOT EXISTS resources (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  level       TEXT NOT NULL CHECK (level IN ('Remedial', 'High School', 'Freshman')),
  subject     TEXT NOT NULL,
  type        TEXT NOT NULL CHECK (type IN ('Notes', 'Past Exam', 'Syllabus', 'Guide')),
  file_url    TEXT NOT NULL,           -- cloud object or external URL; no binaries in the database
  storage_key TEXT,                    -- set when the file was uploaded to the bucket
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  view_count  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resources_filter_idx ON resources (status, level, subject, type);

CREATE TABLE IF NOT EXISTS quizzes (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       TEXT NOT NULL,
  level       TEXT NOT NULL CHECK (level IN ('Remedial', 'High School', 'Freshman')),
  subject     TEXT NOT NULL,
  topic       TEXT NOT NULL,
  time_limit_seconds INTEGER CHECK (time_limit_seconds BETWEEN 30 AND 14400),
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quizzes_filter_idx ON quizzes (status, level, subject);

CREATE TABLE IF NOT EXISTS quiz_questions (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quiz_id     INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  kind        TEXT NOT NULL CHECK (kind IN ('multiple_choice', 'short_answer')),
  prompt      TEXT NOT NULL,
  topic       TEXT NOT NULL,
  options     JSONB NOT NULL DEFAULT '[]',  -- multiple choice: ["..", ".."]
  answers     JSONB NOT NULL,               -- multiple choice: [correct option index]; short: accepted strings
  explanation TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS quiz_questions_quiz_idx ON quiz_questions (quiz_id, position);

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quiz_id          INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  session_id       UUID NOT NULL,
  nickname         TEXT,
  score            INTEGER NOT NULL,
  total            INTEGER NOT NULL,
  duration_seconds INTEGER,
  results          JSONB NOT NULL,          -- per-question snapshot: topic and correctness
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quiz_attempts_session_idx ON quiz_attempts (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz_idx ON quiz_attempts (quiz_id);

CREATE TABLE IF NOT EXISTS help_requests (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_name   TEXT NOT NULL,
  contact        TEXT NOT NULL,             -- email, Telegram handle or phone
  level          TEXT NOT NULL CHECK (level IN ('Remedial', 'High School', 'Freshman')),
  subject        TEXT NOT NULL,
  question       TEXT NOT NULL,
  attachment_url TEXT,
  resource_id    INTEGER REFERENCES resources(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  replies        JSONB NOT NULL DEFAULT '[]',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS help_requests_status_idx ON help_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS help_requests_resource_idx ON help_requests (resource_id);

-- Accounts and manual payments
ALTER TABLE resources ADD COLUMN IF NOT EXISTS is_free BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE quizzes   ADD COLUMN IF NOT EXISTS is_free BOOLEAN NOT NULL DEFAULT false;

-- Upgrade databases created before the Remedial level existed
ALTER TABLE resources     DROP CONSTRAINT IF EXISTS resources_level_check,
  ADD CONSTRAINT resources_level_check CHECK (level IN ('Remedial', 'High School', 'Freshman'));
ALTER TABLE quizzes       DROP CONSTRAINT IF EXISTS quizzes_level_check,
  ADD CONSTRAINT quizzes_level_check CHECK (level IN ('Remedial', 'High School', 'Freshman'));
ALTER TABLE help_requests DROP CONSTRAINT IF EXISTS help_requests_level_check,
  ADD CONSTRAINT help_requests_level_check CHECK (level IN ('Remedial', 'High School', 'Freshman'));

CREATE TABLE IF NOT EXISTS students (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  login         TEXT NOT NULL UNIQUE,        -- lower-case email or phone number
  password_hash TEXT NOT NULL,
  level         TEXT NOT NULL CHECK (level IN ('Remedial', 'High School', 'Freshman')),
  paid_at       TIMESTAMPTZ,                 -- set when the owner approves a payment
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payments (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  method      TEXT NOT NULL CHECK (method IN ('Telebirr', 'Bank transfer')),
  reference   TEXT NOT NULL,                 -- transaction number, stored upper-case
  amount      INTEGER NOT NULL,              -- price in birr when submitted
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
-- One transaction number can unlock only one account; one waiting payment per student.
CREATE UNIQUE INDEX IF NOT EXISTS payments_reference_idx ON payments (reference) WHERE status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS payments_pending_idx ON payments (student_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS payments_status_idx ON payments (status, created_at DESC);

COMMIT;
