'use strict';
// SleighList - no-spoilers gift lists.
// Zero-dependency Node server: API + static frontend, SQLite storage.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.SLEIGHLIST_DB || path.join(__dirname, 'sleighlist.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

function openDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS lists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_name TEXT NOT NULL,
      title TEXT NOT NULL,
      occasion TEXT NOT NULL DEFAULT '',
      owner_token TEXT NOT NULL UNIQUE,
      share_slug TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS claims (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      claimer_name TEXT NOT NULL,
      message TEXT NOT NULL DEFAULT '',
      claim_code TEXT NOT NULL UNIQUE,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_items_list ON items(list_id);
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_claim ON claims(item_id) WHERE active = 1;
  `);
  return db;
}

const token = (n) => crypto.randomBytes(n).toString('base64url');
const { suggestGifts } = require('./suggest');

function json(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const validUrl = (v) => v === '' || /^https?:\/\/\S+$/i.test(v);

function createApp(db) {
  const q = {
    insertList: db.prepare('INSERT INTO lists (owner_name, title, occasion, owner_token, share_slug) VALUES (?, ?, ?, ?, ?)'),
    listBySlug: db.prepare('SELECT * FROM lists WHERE share_slug = ?'),
    listByToken: db.prepare('SELECT * FROM lists WHERE owner_token = ?'),
    insertItem: db.prepare('INSERT INTO items (list_id, title, url, note) VALUES (?, ?, ?, ?)'),
    itemsOfList: db.prepare('SELECT * FROM items WHERE list_id = ? ORDER BY id'),
    itemById: db.prepare('SELECT * FROM items WHERE id = ?'),
    deleteItem: db.prepare('DELETE FROM items WHERE id = ? AND list_id = ?'),
    activeClaimOfItem: db.prepare('SELECT * FROM claims WHERE item_id = ? AND active = 1'),
    insertClaim: db.prepare('INSERT INTO claims (item_id, claimer_name, message, claim_code) VALUES (?, ?, ?, ?)'),
    claimByCode: db.prepare('SELECT * FROM claims WHERE claim_code = ? AND active = 1'),
    deactivateClaim: db.prepare('UPDATE claims SET active = 0 WHERE claim_code = ?'),
    claimedCount: db.prepare('SELECT count(*) AS n FROM claims c JOIN items i ON i.id = c.item_id WHERE i.list_id = ? AND c.active = 1'),
  };

  const claimedSet = (items) => {
    const map = new Map();
    for (const it of items) map.set(it.id, !!q.activeClaimOfItem.get(it.id));
    return map;
  };

  async function api(req, res, url) {
    const m = (re) => url.pathname.match(re);

    // Create a list
    if (req.method === 'POST' && url.pathname === '/api/lists') {
      const b = await readBody(req);
      const ownerName = str(b.owner_name, 60);
      const title = str(b.title, 120);
      const occasion = str(b.occasion, 120);
      if (!ownerName || !title) return json(res, 400, { error: 'owner_name and title are required' });
      const ownerToken = token(18);
      const slug = token(9);
      q.insertList.run(ownerName, title, occasion, ownerToken, slug);
      return json(res, 201, { owner_url: `/o/${ownerToken}`, share_url: `/l/${slug}` });
    }

    // Public share view: items + claimed flags (no claimer identities)
    let r = m(/^\/api\/lists\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && r) {
      const list = q.listBySlug.get(r[1]);
      if (!list) return json(res, 404, { error: 'list not found' });
      const items = q.itemsOfList.all(list.id);
      const claims = claimedSet(items);
      return json(res, 200, {
        title: list.title, occasion: list.occasion,
        items: items.map((it) => ({ id: it.id, title: it.title, url: it.url, note: it.note, claimed: claims.get(it.id) })),
      });
    }

    // Owner view: NO claim details (no spoilers), only an aggregate count
    r = m(/^\/api\/owner\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && r) {
      const list = q.listByToken.get(r[1]);
      if (!list) return json(res, 404, { error: 'list not found' });
      const items = q.itemsOfList.all(list.id);
      const n = q.claimedCount.get(list.id).n;
      return json(res, 200, {
        owner_name: list.owner_name, title: list.title, occasion: list.occasion,
        share_url: `/l/${list.share_slug}`, gifts_claimed_total: n,
        items: items.map((it) => ({ id: it.id, title: it.title, url: it.url, note: it.note })),
      });
    }

    // Owner adds item
    r = m(/^\/api\/owner\/([A-Za-z0-9_-]+)\/items$/);
    if (req.method === 'POST' && r) {
      const list = q.listByToken.get(r[1]);
      if (!list) return json(res, 404, { error: 'list not found' });
      const b = await readBody(req);
      const title = str(b.title, 120);
      const iurl = str(b.url, 400);
      const note = str(b.note, 300);
      if (!title) return json(res, 400, { error: 'title is required' });
      if (!validUrl(iurl)) return json(res, 400, { error: 'url must start with http:// or https://' });
      const info = q.insertItem.run(list.id, title, iurl, note);
      return json(res, 201, { id: Number(info.lastInsertRowid) });
    }

    // AI gift ideas for the owner (Nebius Token Factory, library fallback)
    r = m(/^\/api\/owner\/([A-Za-z0-9_-]+)\/suggest$/);
    if (req.method === 'POST' && r) {
      const list = q.listByToken.get(r[1]);
      if (!list) return json(res, 404, { error: 'list not found' });
      const b = await readBody(req);
      const interests = Array.isArray(b.interests) ? b.interests.slice(0, 8).map((s) => str(s, 40)).filter(Boolean) : [];
      const budgetCap = Number.isFinite(b.budget_cap) ? Math.max(0, Math.min(10000, b.budget_cap)) : 0;
      const out = await suggestGifts({ interests, budgetCap });
      return json(res, 200, out);
    }

    // Owner deletes item
    r = m(/^\/api\/owner\/([A-Za-z0-9_-]+)\/items\/(\d+)$/);
    if (req.method === 'DELETE' && r) {
      const list = q.listByToken.get(r[1]);
      if (!list) return json(res, 404, { error: 'list not found' });
      q.deleteItem.run(Number(r[2]), list.id);
      return json(res, 200, { ok: true });
    }

    // Claim an item
    r = m(/^\/api\/lists\/([A-Za-z0-9_-]+)\/items\/(\d+)\/claim$/);
    if (req.method === 'POST' && r) {
      const b = await readBody(req);
      const list = q.listBySlug.get(r[1]);
      const item = q.itemById.get(Number(r[2]));
      if (!list || !item || item.list_id !== list.id) return json(res, 404, { error: 'item not found' });
      const name = str(b.name, 60);
      const message = str(b.message, 200);
      if (!name) return json(res, 400, { error: 'name is required' });
      if (q.activeClaimOfItem.get(item.id)) return json(res, 409, { error: 'already claimed' });
      const code = token(12);
      try {
        q.insertClaim.run(item.id, name, message, code);
      } catch (e) {
        if (q.activeClaimOfItem.get(item.id)) return json(res, 409, { error: 'already claimed' });
        throw e;
      }
      return json(res, 201, { claim_code: code, claim_url: `/c/${code}` });
    }

    // Claimer views their own claim (so they remember what they picked)
    r = m(/^\/api\/claims\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'GET' && r) {
      const claim = q.claimByCode.get(r[1]);
      if (!claim) return json(res, 404, { error: 'claim not found' });
      const item = q.itemById.get(claim.item_id);
      return json(res, 200, { item_title: item ? item.title : '(removed)', claimer_name: claim.claimer_name, message: claim.message });
    }

    // Unclaim
    r = m(/^\/api\/claims\/([A-Za-z0-9_-]+)$/);
    if (req.method === 'DELETE' && r) {
      const claim = q.claimByCode.get(r[1]);
      if (!claim) return json(res, 404, { error: 'claim not found' });
      q.deactivateClaim.run(r[1]);
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: 'not found' });
  }

  const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

  const server = http.createServer(async (req, res) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      // SPA routes serve index.html; assets served from /public
      const file = url.pathname === '/' || /^\/(l|o|c)\//.test(url.pathname) ? 'index.html' : url.pathname.slice(1);
      const p = path.normalize(path.join(PUBLIC_DIR, file));
      if (!p.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
      fs.readFile(p, (err, data) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
        res.end(data);
      });
    } catch (e) {
      const invalid = e.message === 'invalid JSON' || e.message === 'body too large';
      json(res, invalid ? 400 : 500, { error: invalid ? e.message : 'internal server error' });
    }
  });
  return server;
}

if (require.main === module) {
  const db = openDb(DB_PATH);
  createApp(db).listen(PORT, () => console.log(`SleighList listening on :${PORT}`));
}

module.exports = { createApp, openDb };
