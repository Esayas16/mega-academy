const form = $('#filters');
form.level.append(...options(LEVELS));
form.type.append(...options(TYPES));
let latest = 0;

async function load() {
  const ticket = ++latest;
  const query = new URLSearchParams([...new FormData(form)].filter(([, value]) => value));
  notice('Loading…');
  try {
    const { resources, subjects } = await api(`/resources?${query}`);
    if (ticket !== latest) return;   // a newer filter change already started
    if (form.subject.options.length === 1) form.subject.append(...options(subjects));
    notice(resources.length ? '' : 'No resources match these filters.');
    $('#list').replaceChildren(...resources.map((item) => el('article', { className: 'card' },
      el('span', { className: 'tag' }, item.level), el('span', { className: 'tag' }, item.type),
      el('span', { className: 'tag' }, item.locked ? '🔒 Locked' : item.is_free ? 'Free sample' : 'Unlocked'),
      el('h3', {}, el('a', { href: `resource.html?id=${item.id}` }, item.title)),
      el('p', {}, item.description),
      el('div', { className: 'meta' }, `${item.subject} · ${item.view_count} views`))));
  } catch (error) { fail(error); }
}

form.addEventListener('change', load);
form.addEventListener('submit', (event) => event.preventDefault());
load();
