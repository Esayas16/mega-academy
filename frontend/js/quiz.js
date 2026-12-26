let ticker;

const feedbackBox = (result) => el('div', { className: `feedback ${result.correct ? 'good' : 'bad'}` },
  el('strong', {}, result.correct ? 'Correct' : 'Not quite'),
  el('div', {}, `Your answer: ${result.yourAnswer ?? 'none'}`),
  !result.correct && el('div', {}, `Correct answer: ${result.correctAnswer}`),
  el('div', {}, result.explanation));

async function loadPicker() {
  notice('Loading…');
  try {
    const quizzes = await api('/quizzes');
    notice(quizzes.length ? '' : 'No quizzes yet.');
    $('#quizzes').replaceChildren(...quizzes.map((quiz) => el('article', { className: 'card' },
      el('span', { className: 'tag' }, quiz.level),
      el('h3', {}, quiz.title),
      el('p', { className: 'meta' }, `${quiz.subject} · ${quiz.topic} · ${quiz.question_count} questions`),
      quiz.locked ? unlockLink() : el('button', { className: 'btn', type: 'button', onclick: () => setup(quiz) }, quiz.is_free ? 'Try free sample' : 'Set up quiz'))));
    await loadProgress();
  } catch (error) { fail(error); }
}

async function loadProgress() {
  const { attempts, topics } = await api('/progress', { headers: { 'X-Session-Id': sessionId() } });
  const box = $('#progress');
  if (!attempts.length) return box.replaceChildren(el('p', {}, 'Finish a quiz to see your weak topics here.'));
  box.replaceChildren(
    el('div', { className: 'scroll' }, el('table', {},
      el('tr', {}, el('th', {}, 'Topic (weakest first)'), el('th', {}, 'Correct')),
      topics.map((t) => el('tr', {}, el('td', {}, `${t.subject}: ${t.topic}`),
        el('td', {}, `${t.correct}/${t.answered} (${Math.round((100 * t.correct) / t.answered)}%)`))))),
    el('h3', {}, 'Recent attempts'),
    el('ul', {}, attempts.map((a) => el('li', {}, `${a.title}: ${a.score}/${a.total} on ${new Date(a.created_at).toLocaleString()}`))));
}

function setup(quiz) {
  const minutes = quiz.time_limit_seconds ? Math.round(quiz.time_limit_seconds / 60) : 10;
  const form = el('form', { onsubmit: (event) => { event.preventDefault(); start(quiz.id, form); } },
    el('h1', {}, quiz.title),
    el('label', {}, 'Nickname (optional)', el('input', { name: 'nickname', maxLength: 40 })),
    el('label', {}, el('input', { type: 'checkbox', name: 'timed', checked: Boolean(quiz.time_limit_seconds) }), `Use a ${minutes}-minute timer`),
    el('label', {}, 'Explanations', el('select', { name: 'mode' },
      el('option', { value: 'immediate' }, 'Show after each question'),
      el('option', { value: 'review' }, 'Show when I finish'))),
    el('button', { className: 'btn' }, 'Start'));
  form.dataset.seconds = minutes * 60;
  $('#picker').hidden = true;
  $('#player').hidden = false;
  $('#player').replaceChildren(form);
}

async function start(id, settings) {
  const timed = settings.timed.checked;
  const immediate = settings.mode.value === 'immediate';
  const nickname = settings.nickname.value;
  const limit = Number(settings.dataset.seconds);
  try {
    const quiz = await api(`/quizzes/${id}`);
    notice('');
    const answers = {};
    const startedAt = Date.now();
    let done = false;

    const clock = el('div', { className: 'timer', role: 'timer' });
    const submit = el('button', { className: 'btn accent', type: 'submit' }, 'Finish quiz');

    async function finish() {
      if (done) return;
      done = true;
      submit.disabled = true;
      try {
        const report = await api(`/quizzes/${id}/attempts`, {
          method: 'POST',
          body: { sessionId: sessionId(), nickname, answers, durationSeconds: Math.round((Date.now() - startedAt) / 1000) },
        });
        clearInterval(ticker);
        showReport(quiz, report);
      } catch (error) {
        done = false;
        submit.disabled = false;
        fail(error);
      }
    }

    const questions = quiz.questions.map((question, index) => {
      const result = el('div', { 'aria-live': 'polite' });
      const set = el('fieldset', {}, el('legend', {}, `Question ${index + 1} of ${quiz.questions.length}`), el('p', {}, question.prompt));
      const inputs = question.kind === 'multiple_choice'
        ? question.options.map((option, i) => {
          const input = el('input', { type: 'radio', name: `q${question.id}`, onchange: () => { answers[question.id] = i; } });
          set.append(el('label', { className: 'option' }, input, option));
          return input;
        })
        : [el('input', { maxLength: 300, oninput: (event) => { answers[question.id] = event.target.value; } })];
      if (question.kind === 'short_answer') set.append(el('label', {}, 'Your answer', inputs[0]));

      if (immediate) {
        const check = el('button', {
          className: 'btn ghost',
          type: 'button',
          onclick: async () => {
            if (answers[question.id] === undefined || answers[question.id] === '') return result.replaceChildren(el('p', {}, 'Choose or type an answer first.'));
            check.disabled = true;
            try {
              const checked = await api(`/quizzes/${id}/check`, { method: 'POST', body: { questionId: question.id, answer: answers[question.id] } });
              inputs.forEach((input) => { input.disabled = true; });   // answer is locked once explained
              result.replaceChildren(feedbackBox(checked));
            } catch (error) {
              check.disabled = false;
              fail(error);
            }
          },
        }, 'Check answer');
        set.append(check);
      }
      set.append(result);
      return set;
    });

    const paper = el('form', { onsubmit: (event) => { event.preventDefault(); finish(); } }, questions, submit);
    $('#player').replaceChildren(el('h1', {}, quiz.title), ...(timed ? [clock] : []), paper);

    if (timed) {
      const tick = () => {
        const left = Math.max(0, limit - Math.floor((Date.now() - startedAt) / 1000));
        clock.textContent = `Time left ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        if (!left) { clearInterval(ticker); finish(); }
      };
      tick();
      ticker = setInterval(tick, 1000);
    }
  } catch (error) { fail(error); }
}

function showReport(quiz, report) {
  $('#player').replaceChildren(
    el('h1', {}, `You scored ${report.score} of ${report.total}`),
    el('p', {}, quiz.title),
    ...report.results.map((result) => el('div', { className: 'card' }, el('span', { className: 'tag' }, result.topic), el('p', {}, result.prompt), feedbackBox(result))),
    el('div', { className: 'row' }, el('button', {
      className: 'btn',
      type: 'button',
      onclick: () => { $('#player').hidden = true; $('#picker').hidden = false; loadPicker(); },
    }, 'Back to quizzes')));
  window.scrollTo(0, 0);
}

loadPicker();
