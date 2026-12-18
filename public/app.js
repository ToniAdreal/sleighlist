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
  document.body.classList.add('home');
  app.replaceChildren(h(`
    <section class="hero">
      <div class="hero-copy">
        <p class="eyebrow">The no-spoiler gift list</p>
        <h1>The surprise<br class="desktop-break"> stays sealed.</h1>
        <p class="intro">One list for the gifts you want. Friends claim in secret, so nobody buys the same thing twice.</p>
        <a class="button hero-cta" href="#create-list">Make my list</a>
      </div>
      <picture class="hero-art">
        <source media="(max-width: 720px)" srcset="/assets/hero-mobile.webp">
        <img src="/assets/hero-desktop.webp" alt="" width="647" height="518" fetchpriority="high">
      </picture>
    </section>
    <section id="how" class="how" aria-label="How it works">
      <article><img src="/assets/gift.webp" alt="" width="108" height="108"><div><h2>Make a list</h2><p>Add the gifts you’d love to receive.</p></div></article>
      <article><img src="/assets/share-envelope.webp" alt="" width="108" height="108"><div><h2>Share one link</h2><p>Send your list to friends and family.</p></div></article>
      <article><img src="/assets/private-tag.webp" alt="" width="108" height="108"><div><h2>Keep the surprise</h2><p>Friends claim gifts without showing you who picked what.</p></div></article>
    </section>
    <section id="create-list" class="create-panel" aria-label="Start a gift list">
      <form id="create">
        <div class="field"><label for="name">Your name</label><input id="name" required maxlength="60" placeholder="Alex" autocomplete="off"></div>
        <div class="field"><label for="title">List title</label><input id="title" required maxlength="120" placeholder="My Gift List" autocomplete="off"></div>
        <div class="field"><label for="occasion">Occasion <span>(optional)</span></label><input id="occasion" maxlength="120" placeholder="Birthday" autocomplete="off"></div>
        <button type="submit">Make my list</button>
      </form>
      <p class="sample-note">Sample data only. Lists may reset.</p>
      <div id="msg" aria-live="polite"></div>
    </section>
  `));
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
      card.className = 'card creation-result';
      card.setAttribute('aria-live', 'polite');
      card.append(h(`<p class="eyebrow">List created</p><h2>Your list is ready.</h2>
        <p>Open your private list and add a gift before you send the guest link.</p>`));
      const guest = document.createElement('section');
      guest.className = 'guest-link';
      guest.append(h(`<h3>Send this link to friends</h3><p>Friends use it to view and claim gifts.</p>`));
      guest.append(linkBox(abs(r.share_url), null, 'Copy guest link'));
      const owner = document.createElement('details');
      owner.className = 'owner-link';
      owner.append(h(`<summary>Private owner link: do not share</summary>
        <p>Anyone with this link can edit your list. Save it for yourself only.</p>`));
      owner.append(linkBox(abs(r.owner_url), null, 'Copy private link'));
      const go = document.createElement('a');
      go.className = 'btn'; go.href = r.owner_url; go.textContent = 'Open my private list';
      card.append(go, guest, owner);
      document.querySelector('.creation-result')?.remove();
      app.append(card);
      card.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      msg.append(h(`<div class="error">${esc(err.message)}</div>`));
    }
  };
}

/* ---------- Share view: claim gifts ---------- */
async function viewShare(slug) {
  app.className = 'portal portal-guest';
  let data;
  try { data = await api(`/api/lists/${slug}`); }
  catch { app.replaceChildren(h(`<div class="card"><h2>List not found</h2><p>Check the link and try again.</p></div>`)); return; }
  document.title = `${data.title} - SleighList`;
  const wrap = h(`
    <div class="portal-title"><h1>${esc(data.title)}</h1></div>
    ${data.occasion ? `<p class="eyebrow occasion">${esc(data.occasion)}</p>` : ''}
    <p class="page-intro">Your choice stays a surprise.</p>
    <p class="small guest-note">Claim a gift and keep your private link if you want to view or release the claim later.</p>
    <div class="gift-list" id="items" aria-live="polite"></div>
  `);
  app.replaceChildren(wrap);
  const box = document.getElementById('items');
  if (!data.items.length) { box.append(h(`<p class="small">No gifts on this list yet. Check back soon!</p>`)); return; }
  for (const it of data.items) {
    const row = document.createElement('div');
    row.className = 'item card';
    row.append(h(`<div class="grow">
      <div class="title">${esc(it.title)}</div>
      ${it.note ? `<div class="note">${esc(it.note)}</div>` : ''}
      ${it.url ? `<div class="note"><a href="${esc(it.url)}" target="_blank" rel="noopener">View product ↗</a></div>` : ''}
    </div>`));
    if (it.claimed) {
      row.append(h(`<span class="badge claimed">Claimed</span>`));
    } else {
      const b = document.createElement('button');
      b.textContent = 'Claim this';
      b.onclick = () => claimForm(slug, it, b, row);
      row.append(b);
    }
    box.append(row);
  }
}

function claimForm(slug, item, btn, row) {
  btn.disabled = true;
  const f = document.createElement('form');
  f.className = 'claim-form';
  f.innerHTML = `
    <div class="field"><label for="claimer-${item.id}">Your name</label><input id="claimer-${item.id}" required maxlength="60" placeholder="Not shown on the gift list"></div>
    <div class="field"><label for="claimnote-${item.id}">Note to self <span>(optional)</span></label><input id="claimnote-${item.id}" maxlength="200" placeholder="e.g. get the blue one, size M"></div>
    <button type="submit">Claim it</button><div class="msg" aria-live="polite"></div>`;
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
        Gift claimed. Save your private link to view or release it later:
      </div>`));
      f.append(linkBox(abs(r.claim_url)));
      btn.replaceWith(h(`<span class="badge claimed">Claimed</span>`));
    } catch (err) {
      msg.append(h(`<div class="error">${esc(err.message)}</div>`));
      btn.disabled = false;
    }
  };
}

/* ---------- Owner view ---------- */
async function viewOwner(tokenParam) {
  app.className = 'portal portal-owner';
  let data;
  try { data = await api(`/api/owner/${tokenParam}`); }
  catch { app.replaceChildren(h(`<div class="card"><h2>List not found</h2><p>Check your owner link and try again.</p></div>`)); return; }
  document.title = `${data.title} (owner) - SleighList`;
  app.replaceChildren(h(`
    <div class="portal-title"><h1>${esc(data.title)}</h1><span class="badge private">Private owner view</span></div>
    <section class="banner privacy"><span class="eyebrow">No spoilers</span><strong>${data.gifts_claimed_total} gift${data.gifts_claimed_total === 1 ? '' : 's'} claimed</strong><span class="sr-only">You can see only the total.</span></section>
    <section class="card owner-share">
      <div><h2>Share your list</h2><p>Let friends and family view and claim gifts.</p></div>
      <div id="sharebox"></div>
    </section>
    <section class="card add-gift">
      <h2>Add a gift</h2>
      <form id="add">
        <label for="gtitle">Gift</label><input id="gtitle" required maxlength="120" placeholder="e.g. Espresso machine">
        <label for="gurl">Link <span>(optional)</span></label><input id="gurl" maxlength="400" placeholder="https://...">
        <label for="gnote">Note <span>(optional)</span></label><input id="gnote" maxlength="300" placeholder="size, color, model...">
        <button type="submit">Add gift</button>
      </form>
      <div id="msg" aria-live="polite"></div>
    </section>
    <section class="owner-gifts"><h2>Your gifts</h2><div id="items" class="card" aria-live="polite"></div></section>
  `));
  const share = document.getElementById('sharebox');
  share.append(copyBtn(abs(data.share_url), 'Copy guest link'));
  const raw = document.createElement('details');
  raw.className = 'guest-url';
  const summary = document.createElement('summary'); summary.textContent = 'Show guest link';
  const a = document.createElement('a'); a.href = data.share_url; a.textContent = abs(data.share_url);
  raw.append(summary, a); share.append(raw);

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
  app.className = 'portal portal-claim';
  let data;
  try { data = await api(`/api/claims/${code}`); }
  catch { app.replaceChildren(h(`<div class="card"><h2>Claim not found</h2><p>It may have been released already.</p></div>`)); return; }
  document.title = 'Your claim - SleighList';
  app.replaceChildren(h(`
    <div class="portal-title"><h1>Your claim</h1></div>
    <div class="card claim-card">
      <img class="claim-art" src="/assets/private-tag.webp" alt="" width="205" height="184">
      <h2>${esc(data.item_title)}</h2>
      <p>Claimed by <strong>${esc(data.claimer_name)}</strong></p>
      ${data.message ? `<p class="small">Note: ${esc(data.message)}</p>` : ''}
      <p class="small claim-help">Keep this claim link private. Releasing lets someone else claim this gift.</p>
      <button class="outline" id="release">Release my claim</button>
      <div id="msg" aria-live="polite"></div>
    </div>
  `));
  document.getElementById('release').onclick = async () => {
    try {
      await api(`/api/claims/${code}`, { method: 'DELETE' });
      app.replaceChildren(h(`<div class="card"><h2>Claim released</h2><p>The gift is up for grabs again.</p></div>`));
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
