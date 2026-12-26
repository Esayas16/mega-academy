(async () => {
  const id = new URLSearchParams(location.search).get('id');
  if (!/^\d+$/.test(id || '')) return notice('No resource selected.', true);
  notice('Loading…');
  try {
    const item = await api(`/resources/${id}`);
    document.title = `${item.title} · Mega Academy`;
    if (item.locked) {
      notice('');
      return $('#detail').append(el('h1', {}, item.title), el('p', {}, item.description),
        el('p', { className: 'meta' }, `${item.level} · ${item.subject} · ${item.type}`),
        el('p', {}, '🔒 This resource is for paid students.'), unlockLink());
    }
    let views = item.view_count;
    // Count one view per browser tab session.
    let seen = false;
    try { seen = sessionStorage.getItem(`viewed-${id}`); } catch { /* storage blocked */ }
    if (!seen) {
      views = (await api(`/resources/${id}/view`, { method: 'POST' }).catch(() => ({ view_count: views }))).view_count;
      try { sessionStorage.setItem(`viewed-${id}`, '1'); } catch { /* storage blocked */ }
    }
    notice('');
    const url = safeUrl(item.file_url);
    const frame = el('div');
    const canPreview = /\.pdf($|\?)/i.test(url);
    $('#detail').append(
      el('h1', {}, item.title),
      el('p', {}, item.description),
      el('p', { className: 'meta' }, `${item.level} · ${item.subject} · ${item.type} · ${views} views · Updated ${new Date(item.updated_at).toLocaleDateString()}`),
      el('div', { className: 'row' },
        el('a', { className: 'btn', href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open or download'),
        canPreview && el('button', {
          className: 'btn ghost',
          type: 'button',
          onclick: () => frame.replaceChildren(el('iframe', { className: 'preview', src: url, title: `Preview of ${item.title}`, sandbox: 'allow-scripts allow-same-origin' })),
        }, 'Preview here')),
      canPreview && el('p', { className: 'meta' }, 'Some file hosts block previews. Use "Open or download" if it stays blank.'),
      frame);
  } catch (error) { fail(error); }
})();
