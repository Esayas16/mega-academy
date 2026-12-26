const normalize = (value) => String(value ?? '')
  .normalize('NFKC')
  .toLowerCase()
  .replace(/\u2212/g, '-')
  .replace(/\s+/g, ' ')
  .trim()
  .replace(/[.!]+$/, '');

const isNumber = (value) => /^-?(\d+(\.\d+)?|\.\d+)$/.test(value);

function isCorrect(question, answer) {
  if (question.kind === 'multiple_choice') return Number.isInteger(answer) && answer === question.answers[0];
  const given = normalize(answer);
  if (!given) return false;
  return question.answers.some((accepted) => {
    const expected = normalize(accepted);
    return expected === given || (isNumber(expected) && isNumber(given) && Number(expected) === Number(given));
  });
}

// What the student sees after answering.
function feedback(question, answer) {
  return {
    questionId: question.id,
    prompt: question.prompt,
    topic: question.topic,
    correct: isCorrect(question, answer),
    yourAnswer: question.kind === 'multiple_choice' ? question.options[answer] ?? null : String(answer ?? '').slice(0, 300) || null,
    correctAnswer: question.kind === 'multiple_choice' ? question.options[question.answers[0]] : question.answers[0],
    explanation: question.explanation,
  };
}

module.exports = { isCorrect, feedback };
