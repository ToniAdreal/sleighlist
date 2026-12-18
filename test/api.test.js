'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, openDb } = require('../server');

let server, base;

test.before(async () => {
  const db = openDb(':memory:');
  server = createApp(db);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = (p) => fetch(base + p);
const del = (p) => fetch(base + p, { method: 'DELETE' });

test('create list requires owner_name and title', async () => {
  const r = await post('/api/lists', { owner_name: '', title: 'x' });
  assert.equal(r.status, 400);
});

test('full flow: create, add items, share, claim, no spoilers', async () => {
  // create
  let r = await post('/api/lists', { owner_name: 'Alex', title: "Alex's Christmas", occasion: 'Christmas 2026' });
  assert.equal(r.status, 201);
  const { owner_url, share_url } = await r.json();
  assert.ok(owner_url.startsWith('/o/'));
  assert.ok(share_url.startsWith('/l/'));
  const token = owner_url.slice(3);
  const slug = share_url.slice(3);

  // add items
  r = await post(`/api/owner/${token}/items`, { title: 'Espresso machine', url: 'https://example.com/esp', note: 'any brand' });
  assert.equal(r.status, 201);
  const item1 = (await r.json()).id;
  r = await post(`/api/owner/${token}/items`, { title: 'Wool scarf' });
  assert.equal(r.status, 201);
  const item2 = (await r.json()).id;

  // bad url rejected
  r = await post(`/api/owner/${token}/items`, { title: 'bad', url: 'javascript:alert(1)' });
  assert.equal(r.status, 400);

  // share view shows items as open
  r = await get(`/api/lists/${slug}`);
  assert.equal(r.status, 200);
  let view = await r.json();
  assert.equal(view.items.length, 2);
  assert.equal(view.items[0].claimed, false);
  assert.ok(!('claimer_name' in view.items[0]));

  // A guest must have the correct list link to claim an item.
  const other = await (await post('/api/lists', { owner_name: 'Guest', title: 'Other list' })).json();
  const otherSlug = other.share_url.slice(3);
  assert.equal((await post(`/api/lists/${otherSlug}/items/${item1}/claim`, { name: 'Guest' })).status, 404);

  // claim item 1
  r = await post(`/api/lists/${slug}/items/${item1}/claim`, { name: 'Riley', message: 'blue one' });
  assert.equal(r.status, 201);
  const claim = await r.json();
  assert.ok(claim.claim_code);

  // double claim rejected
  r = await post(`/api/lists/${slug}/items/${item1}/claim`, { name: 'Someone else' });
  assert.equal(r.status, 409);

  // share view now shows claimed flag but no identity
  view = await (await get(`/api/lists/${slug}`)).json();
  assert.equal(view.items[0].claimed, true);
  assert.equal(view.items[1].claimed, false);
  assert.ok(JSON.stringify(view).includes('Riley') === false);

  // owner view: aggregate count only, no identity, no per-item claim flags
  const owner = await (await get(`/api/owner/${token}`)).json();
  assert.equal(owner.gifts_claimed_total, 1);
  assert.ok(JSON.stringify(owner).includes('Riley') === false);
  assert.ok(!('claimed' in owner.items[0]));

  // claimer view
  const mine = await (await get(`/api/claims/${claim.claim_code}`)).json();
  assert.equal(mine.item_title, 'Espresso machine');
  assert.equal(mine.claimer_name, 'Riley');

  // release claim, item reopens
  r = await del(`/api/claims/${claim.claim_code}`);
  assert.equal(r.status, 200);
  view = await (await get(`/api/lists/${slug}`)).json();
  assert.equal(view.items[0].claimed, false);

  // claim item 2, then owner deletes it: claim view degrades gracefully
  r = await post(`/api/lists/${slug}/items/${item2}/claim`, { name: 'Casey' });
  const c2 = await r.json();
  r = await del(`/api/owner/${token}/items/${item2}`);
  assert.equal(r.status, 200);
  const gone = await (await get(`/api/claims/${c2.claim_code}`)).json();
  assert.equal(gone.item_title, '(removed)');
});

test('unknown routes 404', async () => {
  assert.equal((await get('/api/lists/nope')).status, 404);
  assert.equal((await get('/api/owner/nope')).status, 404);
  assert.equal((await get('/api/claims/nope')).status, 404);
});

test('owner token and share slug are not interchangeable', async () => {
  const r = await post('/api/lists', { owner_name: 'A', title: 'B' });
  const { owner_url, share_url } = await r.json();
  assert.equal((await get(`/api/lists/${owner_url.slice(3)}`)).status, 404);
  assert.equal((await get(`/api/owner/${share_url.slice(3)}`)).status, 404);
});

test('serves SPA and assets', async () => {
  const home = await get('/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('referrer-policy'), 'no-referrer');
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await home.text(), /SleighList/);
  for (const p of ['/l/abc', '/o/abc', '/c/abc']) {
    const r = await get(p);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
  }
  const css = await get('/app.css');
  assert.equal(css.status, 200);
  const js = await get('/app.js');
  assert.equal(js.status, 200);
  // path traversal blocked
  assert.equal((await get('/../server.js')).status, 404);
});

test('suggest returns library ideas without a Nebius key', async () => {
  const { suggestGifts } = require('../suggest');
  const out = await suggestGifts({ interests: ['books'], budgetCap: 25 });
  assert.equal(out.source, 'library');
  assert.ok(out.suggestions.length > 0);
  assert.ok(out.suggestions.every((s) => s.estPrice <= 25));
});

test('suggest uses Nebius Token Factory when a key is configured', async () => {
  const { suggestGifts } = require('../suggest');
  process.env.NEBIUS_API_KEY = 'test-key';
  try {
    const fakeFetch = async (url, opts) => {
      assert.match(String(url), /api\.tokenfactory\.nebius\.com\/v1\/chat\/completions/);
      assert.equal(opts.headers.authorization, 'Bearer test-key');
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: '[{"title":"Nebius pick","why":"fits","estPrice":20,"tags":["books"]}]' } }] }),
      };
    };
    const out = await suggestGifts({ interests: ['books'], budgetCap: 25 }, fakeFetch);
    assert.equal(out.source, 'nebius');
    assert.equal(out.suggestions[0].title, 'Nebius pick');
  } finally {
    delete process.env.NEBIUS_API_KEY;
  }
});

test('suggest endpoint requires a valid owner token', async () => {
  const res = await fetch(`${base}/api/owner/nope/suggest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 404);
});
