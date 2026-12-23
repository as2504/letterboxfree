import { fromWikidata } from '../lib/wikidata.js';
import { fromTmdb } from '../lib/tmdb.js';
import { hasStore, loadFilms, saveFilms } from '../lib/store.js';

const MAX = 40;
const cache = new Map(); // warm-instance cache; films are shared between visitors
const keyOf = (f) => `${f.tmdb ?? ''}|${f.title.toLowerCase()}|${f.year ?? ''}`;

// Wikidata supplies awards, themes and people. A TMDB key, when set, improves posters and credits on top.
async function look(films, key) {
  if (!key) return fromWikidata(films);
  const wiki = await fromWikidata(films).catch(() => films.map(() => null));
  const tmdb = await fromTmdb(films.map((f, i) => ({ ...f, tmdb: f.tmdb ?? wiki[i]?.tmdb ?? null })), key);
  return films.map((_, i) => {
    const [w, t] = [wiki[i], tmdb[i]];
    if (!w || !t) return w ?? t;
    const better = Object.fromEntries(Object.entries(t).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
    const people = { ...w.people };
    for (const [name, p] of Object.entries(t.people)) people[name] = { photo: p.photo ?? w.people[name]?.photo ?? null, sex: w.people[name]?.sex ?? p.sex, born: w.people[name]?.born ?? null };
    return { ...w, ...better, people, average: t.average }; // never mix critics' and members' averages
  });
}

// POST /api/films {films:[{title,year,tmdb?}]} -> {source, films:[details|null]}
export default async function handler(req, res) {
  const send = (status, body, headers = {}) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') return send(405, { error: 'POST only' });
  const input = req.body?.films;
  if (!Array.isArray(input) || !input.length || input.length > MAX) {
    return send(400, { error: `Send between 1 and ${MAX} films.` });
  }
  const films = input.map((f) => ({
    title: String(f?.title ?? '').slice(0, 300),
    year: Number.isInteger(f?.year) ? f.year : null,
    tmdb: Number.isInteger(f?.tmdb) ? f.tmdb : null,
  }));

  const key = process.env.TMDB_API_KEY;
  try {
    const fresh = new Map();
    let missing = films.filter((f) => !cache.has(keyOf(f)));
    // Films anyone has looked up before come from the database. Without one, or if it's down, look them up as usual.
    const filed = (f) => `${key ? 'tmdb' : 'wikidata'}|${keyOf(f)}`;
    if (missing.length && hasStore()) {
      const known = await loadFilms(missing.map(filed)).catch((e) => { console.error(e.message); return new Map(); });
      for (const f of missing) if (known.has(filed(f))) cache.set(keyOf(f), known.get(filed(f)));
      missing = missing.filter((f) => !cache.has(keyOf(f)));
    }
    if (missing.length) {
      const found = await look(missing, key);
      if (cache.size > 20000) cache.clear();
      missing.forEach((f, i) => { fresh.set(keyOf(f), found[i]); if (!found[i]?.incomplete) cache.set(keyOf(f), found[i]); });
      const keep = new Map(missing.map((f, i) => [filed(f), found[i]]).filter(([, d]) => d && !d.incomplete));
      if (keep.size && hasStore()) await saveFilms([...keep]).catch((e) => console.error(e.message));
    }
    send(200, { source: key ? 'tmdb' : 'wikidata', films: films.map((f) => cache.get(keyOf(f)) ?? fresh.get(keyOf(f)) ?? null) });
  } catch (e) {
    console.error('film lookup failed:', e.message);
    send(e.status === 429 ? 429 : 502, { error: 'Film lookup failed.' }, { 'Retry-After': String(e.retryAfter ?? 5) });
  }
}
