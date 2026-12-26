const registerForm = $('#register');
registerForm.level.append(...options(LEVELS));

function signOut() {
  studentToken('');
  render();
}

async function render() {
  const signedIn = $('#signed-in');
  if (!studentToken()) {
    signedIn.hidden = true;
    $('#signed-out').hidden = false;
    return;
  }
  try {
    const [me, config] = await Promise.all([api('/account/me'), api('/config')]);
    $('#signed-out').hidden = true;
    signedIn.hidden = false;
    const out = el('button', { className: 'btn ghost', type: 'button', onclick: signOut }, 'Sign out');
    const heading = el('p', {}, `${me.name} · ${me.login} · ${me.level}`);
    if (me.paid) {
      return signedIn.replaceChildren(heading, el('div', { className: 'feedback good' }, 'Your account is unlocked. You have full access.'),
        el('div', { className: 'row' }, el('a', { className: 'btn', href: 'library.html' }, 'Open the library'), out));
    }
    if (me.payment?.status === 'pending') {
      return signedIn.replaceChildren(heading,
        el('div', { className: 'notice' }, `Payment ${me.payment.reference} is waiting for approval. Check back later.`),
        el('div', { className: 'row' }, el('button', { className: 'btn', type: 'button', onclick: render }, 'Check again'), out));
    }
    const form = el('form', {
      onsubmit: async (event) => {
        event.preventDefault();
        try {
          await api('/account/payments', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
          notice('Payment sent for approval.');
          render();
        } catch (error) { fail(error); }
      },
    },
    el('label', {}, 'How did you pay?', el('select', { name: 'method' }, options(['Telebirr', 'Bank transfer']))),
    el('label', {}, 'Transaction number from your receipt', el('input', { name: 'reference', required: true, maxLength: 40 })),
    el('button', { className: 'btn accent' }, 'Submit payment'));
    signedIn.replaceChildren(heading,
      me.payment?.status === 'rejected' && el('div', { className: 'notice error' }, `Payment ${me.payment.reference} was not accepted. Check the number or contact the tutor on the Get help page.`) || '',
      el('div', { className: 'card' }, el('h2', {}, `Pay ${config.price} birr once for full access`),
        config.telebirr && el('p', {}, `Telebirr: ${config.telebirr}`),
        config.bank && el('p', {}, `Bank: ${config.bank}`),
        !config.telebirr && !config.bank && el('p', {}, 'Payment details are not set up yet. Contact the tutor on the Get help page.'),
        form),
      el('div', { className: 'row' }, out));
  } catch (error) {
    if (error.status === 401) return signOut();
    fail(error);
  }
}

for (const [selector, path] of [['#login', '/account/login'], ['#register', '/account/register']]) {
  $(selector).addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target;
    try {
      const { token } = await api(path, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      studentToken(token);
      form.reset();
      notice('');
      render();
    } catch (error) { fail(error); }
  });
}

render();
