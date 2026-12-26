-- Local/demo data. Does nothing if resources or quizzes already exist.
BEGIN;

INSERT INTO resources (title, description, level, subject, type, file_url, status)
SELECT * FROM (VALUES
  ('Precalculus 2e (OpenStax)', 'Free textbook covering functions, trigonometry and limits.', 'High School', 'Mathematics', 'Guide', 'https://openstax.org/details/books/precalculus-2e', 'published'),
  ('Calculus Volume 1 (OpenStax)', 'Free textbook for a first university calculus course.', 'Freshman', 'Mathematics', 'Notes', 'https://openstax.org/details/books/calculus-volume-1', 'published'),
  ('College Physics 2e (OpenStax)', 'Algebra-based mechanics and more.', 'Freshman', 'Physics', 'Notes', 'https://openstax.org/details/books/college-physics-2e', 'published'),
  ('Biology 2e (OpenStax)', 'Free introductory biology textbook.', 'Freshman', 'Biology', 'Guide', 'https://openstax.org/details/books/biology-2e', 'published'),
  ('Sample past exam: Algebra', 'Placeholder link. Replace with your own file.', 'High School', 'Mathematics', 'Past Exam', 'https://example.com/sample-algebra-exam.pdf', 'published'),
  ('Sample syllabus: Intro to Physics', 'Placeholder link. Replace with your own file.', 'Freshman', 'Physics', 'Syllabus', 'https://example.com/sample-physics-syllabus.pdf', 'published')
) AS v
WHERE NOT EXISTS (SELECT 1 FROM resources);

WITH q AS (
  INSERT INTO quizzes (title, level, subject, topic, time_limit_seconds, status)
  SELECT 'Algebra readiness', 'High School', 'Mathematics', 'Algebra', 300, 'published'
  WHERE NOT EXISTS (SELECT 1 FROM quizzes)
  RETURNING id
)
INSERT INTO quiz_questions (quiz_id, position, kind, prompt, topic, options, answers, explanation)
SELECT q.id, v.position, v.kind, v.prompt, v.topic, v.options::jsonb, v.answers::jsonb, v.explanation
FROM q, (VALUES
  (1, 'multiple_choice', 'Solve 2x + 6 = 14.', 'Linear equations', '["x = 4", "x = 10", "x = 7", "x = 3"]', '[0]', 'Subtract 6 from both sides to get 2x = 8, then divide by 2.'),
  (2, 'multiple_choice', 'Which is the factored form of x² − 9?', 'Factoring', '["(x − 9)(x + 1)", "(x − 3)(x + 3)", "(x − 3)²", "(x + 9)(x − 1)"]', '[1]', 'This is a difference of squares: a² − b² = (a − b)(a + b).'),
  (3, 'short_answer', 'What is the slope of the line y = 5x − 2?', 'Linear functions', '[]', '["5"]', 'In y = mx + b, the slope is m.')
) AS v(position, kind, prompt, topic, options, answers, explanation);

WITH q AS (
  INSERT INTO quizzes (title, level, subject, topic, status)
  SELECT 'First derivatives', 'Freshman', 'Mathematics', 'Calculus', 'published'
  WHERE NOT EXISTS (SELECT 1 FROM quizzes WHERE title = 'First derivatives')
    AND EXISTS (SELECT 1 FROM quizzes WHERE title = 'Algebra readiness')
  RETURNING id
)
INSERT INTO quiz_questions (quiz_id, position, kind, prompt, topic, options, answers, explanation)
SELECT q.id, v.position, v.kind, v.prompt, v.topic, v.options::jsonb, v.answers::jsonb, v.explanation
FROM q, (VALUES
  (1, 'multiple_choice', 'What is the derivative of x³?', 'Power rule', '["x²", "3x²", "3x", "x⁴/4"]', '[1]', 'The power rule gives d/dx xⁿ = n·xⁿ⁻¹.'),
  (2, 'short_answer', 'If f(x) = 4x² + x, what is f′(1)?', 'Power rule', '[]', '["9"]', 'f′(x) = 8x + 1, so f′(1) = 9.'),
  (3, 'multiple_choice', 'What is the derivative of sin x?', 'Trig derivatives', '["cos x", "−cos x", "−sin x", "tan x"]', '[0]', 'The derivative of sin x is cos x.')
) AS v(position, kind, prompt, topic, options, answers, explanation);

INSERT INTO resources (title, description, level, subject, type, file_url, status)
SELECT 'Sample remedial notes: English', 'Placeholder link. Replace with your own file.', 'Remedial', 'English', 'Notes', 'https://example.com/sample-remedial-english.pdf', 'published'
WHERE NOT EXISTS (SELECT 1 FROM resources WHERE level = 'Remedial');

-- Free samples: visible without paying
UPDATE resources SET is_free = true WHERE title IN ('Precalculus 2e (OpenStax)', 'Sample remedial notes: English');
UPDATE quizzes SET is_free = true WHERE title = 'Algebra readiness';

COMMIT;
