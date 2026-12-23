import { parseFeed } from './feed.js';
import { saveLibrary, touchLibrary } from './store.js';

const same = (a, b) => a.title.toLowerCase() === b.title.toLowerCase() && a.year === b.year;

// Keeps only the fields we know, at sane sizes. Returns null when it isn't a library.
export function clean(raw) {
  if (!['export', 'feed'].includes(raw?.source) || !Array.isArray(raw.entries)) return null;
  const text = (v, max = 300) => String(v ?? '').slice(0, max);
  const user = text(raw.user, 40).toLowerCase();
  if (user && !/^[a-z0-9_]+$/.test(user)) return null;
  const list = (rows, more = () => ({})) => (Array.isArray(rows) ? rows : []).slice(0, 40000)
    .map((f) => ({ title: text(f?.title), year: Number.isInteger(f?.year) ? f.year : null, ...more(f) })).filter((f) => f.title);
  const rating = (f) => (f?.rating > 0 && f.rating <= 5 ? Number(f.rating) : null);
  const library = {
    source: raw.source, user, name: text(raw.name, 100) || user || 'Your films',
    watched: list(raw.watched), likes: list(raw.likes), ratings: list(raw.ratings, (f) => ({ rating: rating(f) })),
    entries: list(raw.entries, (f) => ({
      date: /^\d{4}-\d\d-\d\d$/.test(f?.date) ? f.date : null, rating: rating(f), rewatch: f?.rewatch === true,
      ...(f?.liked === true && { liked: true }), ...(Number.isInteger(f?.tmdb) && { tmdb: f.tmdb }),
    })),
  };
  return library.watched.length || library.entries.length ? library : null;
}

// Adds diary entries the library doesn't have yet. Returns null when there is nothing new.
export function mergeFeed(library, feed) {
  const dated = feed.filter((e) => e.date);
  const known = (e) => library.entries.find((x) => x.date === e.date && same(x, e));
  const next = structuredClone(library);
  const setIn = (rows, film) => { const at = rows.findIndex((f) => same(f, film)); if (at < 0) rows.push(film); else rows[at] = film; };
  let changed = false;
  for (const e of [...dated].reverse()) { // the feed is newest first
    const film = { title: e.title, year: e.year };
    const had = known(e);
    if (had && (had.rating ?? null) === e.rating) continue;
    changed = true;
    if (had) next.entries.find((x) => x.date === e.date && same(x, e)).rating = e.rating;
    else {
      next.entries.push({ ...film, date: e.date, rating: e.rating, rewatch: e.rewatch, ...(e.liked && { liked: true }), ...(e.tmdb && { tmdb: e.tmdb }) });
      setIn(next.watched, film);
      if (e.liked) setIn(next.likes, film);
    }
    if (e.rating) setIn(next.ratings, { ...film, rating: e.rating });
  }
  if (!changed) return null;
  // A feed with nothing familiar in it means older entries may have slipped past between checks.
  if (dated.length >= 10 && !dated.some(known)) next.gap = true;
  return next;
}

export async function fetchFeed(user) {
  const r = await fetch(`https://letterboxd.com/${user}/rss/`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Object.assign(new Error(`feed ${r.status}`), { status: r.status });
  return parseFeed(await r.text(), user);
}

// Brings one saved library up to date with its member's public diary.
export async function refresh(id, row, feedOf = fetchFeed) {
  if (!row.data.user) return row;
  const { entries } = await feedOf(row.data.user);
  const data = mergeFeed(row.data, entries);
  if (!data) { await touchLibrary(id); return row; }
  return { data, updated_at: await saveLibrary(id, data) };
}
