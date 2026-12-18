'use strict';
/* SleighList SPA: routes /, /l/:slug, /o/:token, /c/:code */
const app = document.getElementById('app');

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

const abs = (p) => location.origin + p;

/* Loading state with progress: the free demo server can take up to a
   minute to wake, so show elapsed time instead of a blank screen. */
function showLoading(label = 'Loading your list') {
  const started = Date.now();
  app.replaceChildren(h(`
    <div class="card loading-card" role="status" aria-live="polite">
      <h2>🎁 ${esc(label)}…</h2>
      <div class="progress"><div class="progress-bar" id="pbar"></div></div>
      <p class="small" id="ptext">Connecting…</p>
    </div>`));
  const bar = document.getElementById('pbar');
  const text = document.getElementById('ptext');
  const tick = setInterval(() => {
    const s = Math.round((Date.now() - started) / 1000);
    if (bar) bar.style.width = `${Math.min(92, 8 + s * 2)}%`;
    if (text) {
      text.textContent = s < 4
        ? 'Connecting…'
        : s < 20
          ? `Still loading (${s}s). The demo server is waking up.`
          : `Almost there (${s}s). Free demo servers can take up to a minute on first load.`;
    }
  }, 500);
  return () => clearInterval(tick);
}

function copyBtn(text, label = 'Copy') {
  const b = document.createElement('button');
  b.className = 'secondary';
  b.textContent = label;
  b.style.marginTop = '0';
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = 'Copied!'; }
    catch { b.textContent = text; }
    setTimeout(() => (b.textContent = label), 1500);
  };
  return b;
}

function linkBox(url, label, copyLabel) {
  const div = document.createElement('div');
  div.className = 'linkbox';
  const c = document.createElement('code');
  c.textContent = url;
  div.append(c, copyBtn(url, copyLabel));
  if (label) { const w = document.createElement('div'); w.append(document.createTextNode(label), div); return w; }
  return div;
}

/* ---------- Home: create a list ---------- */
function viewHome() {
  document.title = 'SleighList - no-spoilers gift lists';
  app.replaceChildren(h(`
    <h1>🎁 SleighList</h1>
    <p class="tagline">Share a gift list. Friends claim gifts secretly. Your owner view hides who claimed what.</p>
    <div class="card">
      <h2>How it works</h2>
      <ol class="steps">
        <li>Make your list and add the gifts you'd love.</li>
        <li>Share one link with family and friends.</li>
        <li>They claim gifts secretly, so no duplicates and no spoilers for you.</li>
      </ol>
    </div>
    <div class="card">
      <h2>Start your list</h2>
      <form id="create">
        <label for="name">Your name</label>
        <input id="name" required maxlength="60" placeholder="e.g. Alex">
        <label for="title">List title</label>
        <input id="title" required maxlength="120" placeholder="e.g. Winter gift swap">
        <label for="occasion">Occasion (optional)</label>
        <input id="occasion" maxlength="120" placeholder="Christmas, birthday, Secret Santa...">
        <button type="submit">Make my list</button>
      </form>
      <button type="button" class="secondary" id="sample">Try a sample list in one click</button>
      <div id="msg"></div>
    </div>
  `));
  document.getElementById('sample').onclick = async () => {
    const msg = document.getElementById('msg');
    msg.replaceChildren(h(`<p class="small">Making your sample list…</p>`));
    try {
      const r = await api('/api/lists', { method: 'POST', body: {
        owner_name: 'Sample Santa', title: 'Sample: Winter gift swap', occasion: 'Christmas',
      }});
      const tokenParam = r.owner_url.split('/').pop();
      for (const gift of [
        { title: 'Pour-over coffee set', note: 'the ceramic one' },
        { title: 'Trail snack box', note: 'no nuts please' },
        { title: 'Sketch starter set', note: 'pocket size' },
      ]) {
        await api(`/api/owner/${tokenParam}/items`, { method: 'POST', body: gift });
      }
      location.href = r.owner_url;
    } catch (err) {
      msg.replaceChildren(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };
  document.getElementById('create').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('msg');
    msg.replaceChildren();
    try {
      const r = await api('/api/lists', { method: 'POST', body: {
        owner_name: document.getElementById('name').value,
        title: document.getElementById('title').value,
        occasion: document.getElementById('occasion').value,
      }});
      const card = document.createElement('div');
      card.className = 'card';
      card.append(h(`<h2>Your list is ready 🎄</h2>
        <p>Open your private list and add a gift before you send the guest link.</p>`));
      const guest = document.createElement('section');
      guest.className = 'guest-link';
      guest.append(h(`<h3>Send this one to friends 👉</h3><p>This is the only link friends need. They use it to view and claim gifts.</p>`));
      guest.append(linkBox(abs(r.share_url), null, 'Copy guest link'));
      const owner = document.createElement('details');
      owner.className = 'owner-link';
      owner.append(h(`<summary>Private owner link: do not share</summary>
        <p>Anyone with this link can edit your list. Save it for yourself only.</p>`));
      owner.append(linkBox(abs(r.owner_url), null, 'Copy private link'));
      const go = document.createElement('a');
      go.className = 'btn'; go.href = r.owner_url; go.textContent = 'Open my private list';
      card.append(go, guest, owner);
      app.append(card);
      card.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      msg.append(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };
}

/* ---------- Share view: claim gifts ---------- */
async function viewShare(slug) {
  const done = showLoading('Loading this gift list');
  let data;
  try { data = await api(`/api/lists/${slug}`); }
  catch { done(); app.replaceChildren(h(`<div class="card"><h2>List not found</h2><p>Check the link and try again.</p></div>`)); return; }
  done();
  document.title = `${data.title} - SleighList`;
  const wrap = h(`
    <h1>🎁 ${esc(data.title)}</h1>
    <p class="tagline">${esc(data.occasion || 'A gift list')}</p>
    <div class="banner">Pick a gift and claim it. The list owner can't see who claimed what, so surprises stay surprises. After you claim, you get a private link to view or release your claim.</div>
    <div class="card" id="items"></div>
  `);
  app.replaceChildren(wrap);
  const box = document.getElementById('items');
  if (!data.items.length) { box.append(h(`<p class="small">No gifts on this list yet. Check back soon!</p>`)); return; }
  for (const it of data.items) {
    const row = document.createElement('div');
    row.className = 'item';
    row.append(h(`<div class="grow">
      <div class="title">${esc(it.title)}</div>
      ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}
      ${it.url ? `<div class="note"><a href="${esc(it.url)}" target="_blank" rel="noopener">View product ↗</a></div>` : ''}
    </div>`));
    if (it.claimed) {
      row.append(h(`<span class="badge claimed">Claimed 🎀</span>`));
    } else {
      const b = document.createElement('button');
      b.textContent = 'Claim this';
      b.onclick = () => claimForm(slug, it, b, row);
      row.append(h(`<span class="badge open">Up for grabs</span>`), b);
    }
    box.append(row);
  }
}

function claimForm(slug, item, btn, row) {
  btn.disabled = true;
  const f = document.createElement('form');
  f.innerHTML = `
    <label>Your name</label>
    <input required maxlength="60" placeholder="So friends know it's taken (kept secret from the owner)">
    <label>Note to self (optional)</label>
    <input maxlength="200" placeholder="e.g. get the blue one, size M">
    <button type="submit">Claim it</button>
    <div class="msg"></div>`;
  row.append(f);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const msg = f.querySelector('.msg');
    msg.replaceChildren();
    try {
      const r = await api(`/api/lists/${slug}/items/${item.id}/claim`, { method: 'POST', body: {
        name: f.querySelectorAll('input')[0].value,
        message: f.querySelectorAll('input')[1].value,
      }});
      f.replaceChildren(h(`<div class="success">
        Claimed! 🎉 This is your private claim link. Save it to view or release your claim later. It is only for you, not the link you share with friends:
      </div>`));
      f.append(linkBox(abs(r.claim_url)));
      const badge = row.querySelector('.badge.open');
      if (badge) { badge.className = 'badge claimed'; badge.textContent = 'Claimed 🎀'; }
      btn.remove();
    } catch (err) {
      msg.append(h(`<div class="error">${esc(err.message)}</div>`));
      btn.disabled = false;
    }
  };
}

/* ---------- Owner view ---------- */
async function viewOwner(tokenParam) {
  const done = showLoading('Loading your private list');
  let data;
  try { data = await api(`/api/owner/${tokenParam}`); }
  catch { done(); app.replaceChildren(h(`<div class="card"><h2>List not found</h2><p>Check your owner link and try again.</p></div>`)); return; }
  done();
  document.title = `${data.title} (owner) - SleighList`;
  app.replaceChildren(h(`
    <h1>🎁 ${esc(data.title)}</h1>
    <p class="tagline">Hi ${esc(data.owner_name)}, this is your private owner page.</p>
    <div class="banner">🤫 No spoilers: you can see your gifts, but never who claimed what. So far, <strong>${data.gifts_claimed_total}</strong> gift${data.gifts_claimed_total === 1 ? ' has' : 's have'} been claimed by your elves.</div>
    <div class="card">
      <h2>Share your list</h2>
      <p class="small">Send this one to friends 👉 It is the only link they need.</p>
      <div id="sharebox"></div>
    </div>
    <div class="card">
      <h2>✨ AI gift ideas</h2>
      <p class="small">Stuck on what to add? Get ideas matched to interests and budget, powered by Nebius Token Factory.</p>
      <form id="suggest">
        <label for="sinterests">Interests (comma separated)</label>
        <input id="sinterests" maxlength="200" placeholder="books, coffee, outdoors">
        <label for="sbudget">Budget cap in USD (optional)</label>
        <input id="sbudget" type="number" min="0" max="10000" placeholder="25">
        <button type="submit">Suggest gifts</button>
      </form>
      <div id="suggestions"></div>
    </div>
    <div class="card">
      <h2>Add a gift</h2>
      <form id="add">
        <label for="gtitle">Gift</label>
        <input id="gtitle" required maxlength="120" placeholder="e.g. Espresso machine">
        <label for="gurl">Link (optional)</label>
        <input id="gurl" maxlength="400" placeholder="https://...">
        <label for="gnote">Note (optional)</label>
        <input id="gnote" maxlength="300" placeholder="size, color, model...">
        <button type="submit">Add to my list</button>
      </form>
      <div id="msg"></div>
    </div>
    <div class="card"><h2>Your gifts</h2><div id="items"></div></div>
  `));
  document.getElementById('sharebox').append(linkBox(abs(data.share_url), null, 'Copy guest link'));

  const itemsBox = document.getElementById('items');
  const renderItems = () => {
    itemsBox.replaceChildren();
    if (!data.items.length) { itemsBox.append(h(`<p class="small">Nothing yet. Add your first gift above.</p>`)); return; }
    for (const it of data.items) {
      const row = document.createElement('div');
      row.className = 'item';
      row.append(h(`<div class="grow">
        <div class="title">${esc(it.title)}</div>
        ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}
        ${it.url ? `<div class="note"><a href="${esc(it.url)}" target="_blank" rel="noopener">View product ↗</a></div>` : ''}
      </div>`));
      const del = document.createElement('button');
      del.className = 'danger'; del.textContent = 'Remove'; del.style.marginTop = '0';
      del.onclick = async () => {
        await api(`/api/owner/${tokenParam}/items/${it.id}`, { method: 'DELETE' });
        data.items = data.items.filter((x) => x.id !== it.id);
        renderItems();
      };
      row.append(del);
      itemsBox.append(row);
    }
  };
  renderItems();

  document.getElementById('suggest').onsubmit = async (e) => {
    e.preventDefault();
    const box = document.getElementById('suggestions');
    box.replaceChildren(h(`<p class="small">Thinking…</p>`));
    try {
      const r = await api(`/api/owner/${tokenParam}/suggest`, { method: 'POST', body: {
        interests: document.getElementById('sinterests').value.split(',').map((s) => s.trim()).filter(Boolean),
        budget_cap: Number(document.getElementById('sbudget').value) || 0,
      }});
      box.replaceChildren();
      box.append(h(`<p class="small">Source: ${r.source === 'nebius' ? 'Nebius AI (Token Factory)' : 'curated library'}</p>`));
      for (const s of r.suggestions) {
        const row = document.createElement('div');
        row.className = 'item';
        row.append(h(`<div class="grow"><div class="title">${esc(s.title)}</div><div class="note">${esc(s.why)} · ~$${esc(s.estPrice)}</div></div>`));
        const add = document.createElement('button');
        add.className = 'secondary'; add.textContent = 'Add to list'; add.style.marginTop = '0';
        add.onclick = async () => {
          const created = await api(`/api/owner/${tokenParam}/items`, { method: 'POST', body: { title: s.title, note: s.why } });
          data.items.push({ id: created.id, title: s.title, url: '', note: s.why });
          renderItems();
          add.textContent = 'Added ✓'; add.disabled = true;
        };
        row.append(add);
        box.append(row);
      }
    } catch (err) {
      box.replaceChildren(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };

  document.getElementById('add').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('msg');
    msg.replaceChildren();
    try {
      const r = await api(`/api/owner/${tokenParam}/items`, { method: 'POST', body: {
        title: document.getElementById('gtitle').value,
        url: document.getElementById('gurl').value,
        note: document.getElementById('gnote').value,
      }});
      data.items.push({ id: r.id, title: document.getElementById('gtitle').value, url: document.getElementById('gurl').value, note: document.getElementById('gnote').value });
      e.target.reset();
      renderItems();
    } catch (err) {
      msg.append(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };
}

/* ---------- Claim view ---------- */
async function viewClaim(code) {
  let data;
  try { data = await api(`/api/claims/${code}`); }
  catch { app.replaceChildren(h(`<div class="card"><h2>Claim not found</h2><p>It may have been released already.</p></div>`)); return; }
  document.title = 'Your claim - SleighList';
  app.replaceChildren(h(`
    <h1>🎀 Your claim</h1>
    <div class="card">
      <h2>${esc(data.item_title)}</h2>
      <p>Claimed by <strong>${esc(data.claimer_name)}</strong></p>
      ${data.message ? `<p class="small">Note: ${esc(data.message)}</p>` : ''}
      <p class="small">Releasing lets someone else claim this gift.</p>
      <button class="danger" id="release">Release my claim</button>
      <div id="msg"></div>
    </div>
  `));
  document.getElementById('release').onclick = async () => {
    try {
      await api(`/api/claims/${code}`, { method: 'DELETE' });
      app.replaceChildren(h(`<div class="card"><h2>Claim released</h2><p>The gift is up for grabs again. 🎄</p></div>`));
    } catch (err) {
      document.getElementById('msg').append(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };
}

/* ---------- Router ---------- */
const parts = location.pathname.split('/').filter(Boolean);
if (parts.length === 2 && parts[0] === 'l') viewShare(parts[1]);
else if (parts.length === 2 && parts[0] === 'o') viewOwner(parts[1]);
else if (parts.length === 2 && parts[0] === 'c') viewClaim(parts[1]);
else viewHome();
