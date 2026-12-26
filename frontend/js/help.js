const form = $('#help-form');
form.level.append(...options(LEVELS));

api('/config').then((owner) => {
  const link = (href, label) => el('a', { className: 'btn ghost', href, target: '_blank', rel: 'noopener noreferrer' }, label);
  $('#owner').replaceChildren(
    el('h3', {}, owner.ownerName),
    el('p', {}, `Available: ${owner.availability}. Response time: ${owner.responseTime}.`),
    el('div', { className: 'row' },
      owner.ownerEmail && link(`mailto:${encodeURIComponent(owner.ownerEmail).replace('%40', '@')}?subject=Mega%20Academy%20question`, 'Email directly'),
      owner.ownerTelegram && link(`https://t.me/${encodeURIComponent(owner.ownerTelegram)}`, 'Message on Telegram')));
}).catch(fail);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const { id } = await api('/help-requests', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
    form.reset();
    notice(`Sent. Your request number is ${id ?? 'recorded'}. The tutor will reply to the contact you gave.`);
  } catch (error) { fail(error); }
  button.disabled = false;
});

// The tutor form is for paid students; direct contact above stays open for payment problems.
(async () => {
  const me = studentToken() ? await api('/account/me').catch(() => null) : null;
  if (me?.paid) return;
  form.hidden = true;
  form.before(el('div', { className: 'card' }, el('p', {}, '🔒 Sending questions to the tutor is for paid students.'), unlockLink()));
})();
