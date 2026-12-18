'use strict';
/**
 * AI gift suggestions via Nebius Token Factory.
 *
 * When NEBIUS_API_KEY is configured, suggestions come from a Token Factory
 * chat model (OpenAI-compatible API at api.tokenfactory.nebius.com).
 * Without a key — or if the call fails — a curated library answers instead,
 * and the response says so honestly via `source: "library"`.
 */

const BASE = 'https://api.tokenfactory.nebius.com/v1';
const MODEL = process.env.NEBIUS_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507';

const LIBRARY = [
  { title: 'Cozy reading kit', why: 'A paperback, bookmark and tea sampler suit quiet evenings.', estPrice: 24, tags: ['books', 'cozy'] },
  { title: 'Desk plant duo', why: 'Low-maintenance greenery brightens a workspace.', estPrice: 18, tags: ['home', 'plants'] },
  { title: 'Trail snack box', why: 'Energy bars and dried fruit for weekend hikes.', estPrice: 15, tags: ['outdoors', 'food'] },
  { title: 'Sketch starter set', why: 'Pencils, fineliners and a pocket sketchbook invite daily drawing.', estPrice: 21, tags: ['art', 'creative'] },
  { title: 'Pour-over coffee set', why: 'A dripper and filters upgrade slow mornings.', estPrice: 32, tags: ['coffee', 'kitchen'] },
  { title: 'Board game for two', why: 'A compact two-player game fits small gatherings.', estPrice: 28, tags: ['games', 'social'] },
  { title: 'Warm scarf', why: 'A soft knit scarf is a safe winter classic.', estPrice: 22, tags: ['winter', 'fashion'] },
  { title: 'Phone photo printer', why: 'Instant prints turn phone photos into keepsakes.', estPrice: 45, tags: ['tech', 'photos'] },
];

function librarySuggestions(interests, budgetCap, limit = 4) {
  const wanted = new Set((interests || []).map((s) => String(s).toLowerCase()));
  const scored = LIBRARY
    .filter((item) => !budgetCap || item.estPrice <= budgetCap)
    .map((item) => ({ item, score: item.tags.filter((t) => wanted.has(t)).length }))
    .sort((a, b) => b.score - a.score || a.item.estPrice - b.item.estPrice);
  return scored.slice(0, limit).map(({ item }) => ({ ...item, source: 'library' }));
}

async function nebiusSuggestions(interests, budgetCap, fetchImpl = fetch) {
  const key = process.env.NEBIUS_API_KEY;
  if (!key) return null;
  const prompt = [
    'Suggest 4 gift ideas as JSON only: [{"title":"...","why":"...","estPrice":25,"tags":["..."]}].',
    `Interests: ${(interests || []).join(', ') || 'general'}.`,
    budgetCap ? `Budget cap: $${budgetCap}. Every estPrice must be at or under the cap.` : 'No budget cap.',
    'Keep titles short and whys under 20 words.',
  ].join(' ');
  const res = await fetchImpl(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.7,
      max_tokens: 600,
    }),
  });
  if (!res.ok) throw new Error(`nebius ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('nebius returned no JSON array');
  const parsed = JSON.parse(match[0]);
  return parsed
    .filter((s) => s && typeof s.title === 'string')
    .slice(0, 4)
    .map((s) => ({
      title: String(s.title).slice(0, 80),
      why: String(s.why || '').slice(0, 160),
      estPrice: Math.max(1, Math.min(Number(s.estPrice) || 25, budgetCap || 999)),
      tags: Array.isArray(s.tags) ? s.tags.slice(0, 4).map(String) : [],
      source: 'nebius',
    }));
}

async function suggestGifts({ interests = [], budgetCap = 0 } = {}, fetchImpl = fetch) {
  try {
    const ai = await nebiusSuggestions(interests, budgetCap, fetchImpl);
    if (ai && ai.length) return { suggestions: ai, source: 'nebius', model: MODEL };
  } catch {
    // Fall through to the curated library; the response stays honest.
  }
  return { suggestions: librarySuggestions(interests, budgetCap), source: 'library' };
}

module.exports = { suggestGifts, librarySuggestions, nebiusSuggestions };
