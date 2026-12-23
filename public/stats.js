// Pure functions: a library plus film details in, numbers out. No DOM.

export const filmKey = (f) => `${f.title.toLowerCase()}|${f.year ?? ''}`;
const DAY = 86400000;
const time = (iso) => Date.parse(iso + 'T00:00:00Z');
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// Merge the export's separate files (or the feed's entries) into one record per film.
export function buildLibrary(raw) {
  const films = new Map();
  const add = (f, extra = {}) => {
    const key = filmKey(f);
    const film = films.get(key) ?? { key, title: f.title, year: f.year, rating: null, liked: false, tmdb: null, poster: null };
    for (const [k, v] of Object.entries(extra)) if (v) film[k] = v;
    films.set(key, film);
    return key;
  };
  raw.watched?.forEach((f) => add(f));
  const entries = raw.entries.map((e) => ({
    key: add(e, { liked: e.liked, tmdb: e.tmdb, poster: e.poster }),
    date: e.date || null, rating: e.rating, rewatch: e.rewatch,
  }));
  // Oldest first, so a later diary rating wins; ratings.csv holds the current one and beats both.
  entries.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  for (const e of entries) if (e.rating) films.get(e.key).rating = e.rating;
  raw.ratings?.forEach((f) => add(f, { rating: f.rating }));
  raw.likes?.forEach((f) => { const film = films.get(filmKey(f)); if (film) film.liked = true; });
  return { source: raw.source, user: raw.user, name: raw.name, films, entries };
}

export const yearsIn = (lib) =>
  [...new Set(lib.entries.filter((e) => e.date).map((e) => Number(e.date.slice(0, 4))))].sort((a, b) => b - a);

function streaks(dates) {
  const days = [...new Set(dates)].sort();
  const weeks = [...new Set(days.map((d) => Math.floor((time(d) / DAY + 3) / 7)))]; // Monday-based
  const longest = (xs, gap) => {
    let best = 0, run = 0;
    xs.forEach((x, i) => { run = i && x - xs[i - 1] === gap ? run + 1 : 1; best = Math.max(best, run); });
    return best;
  };
  return { days: longest(days.map(time), DAY), weeks: longest(weeks, 1) };
}

function rank(items, field, minRated) {
  const groups = new Map();
  for (const item of items) {
    const { film, meta, rating, plays } = item;
    for (const name of new Set(meta?.[field] ?? [])) {
      const g = groups.get(name) ?? { name, count: 0, plays: 0, ratings: [], films: [], items: [] };
      g.count++; g.plays += plays; g.films.push(film.title); g.items.push(item);
      if (rating) g.ratings.push(rating);
      groups.set(name, g);
    }
  }
  const all = [...groups.values()].map(({ ratings, ...g }) => ({ ...g, average: mean(ratings), rated: ratings.length }));
  return {
    total: all.length,
    most: [...all].sort((a, b) => b.count - a.count || (b.average ?? 0) - (a.average ?? 0) || a.name.localeCompare(b.name)),
    best: all.filter((g) => g.rated >= minRated).sort((a, b) => b.average - a.average || b.rated - a.rated || a.name.localeCompare(b.name)),
  };
}

// year = null means all time.
export function computeStats(lib, details, year = null, people = {}) {
  const entries = lib.entries.filter((e) => year === null || e.date?.startsWith(String(year)));
  const dated = entries.filter((e) => e.date);
  const byKey = new Map();
  if (year === null) for (const key of lib.films.keys()) byKey.set(key, []);
  for (const e of entries) byKey.has(e.key) ? byKey.get(e.key).push(e) : byKey.set(e.key, [e]);

  const items = [...byKey].map(([key, es]) => {
    const film = lib.films.get(key);
    // Within a year, use what they thought at the time, falling back to the current rating.
    const rating = (year !== null && es.findLast((e) => e.rating)?.rating) || film.rating;
    return { film, meta: details[key] ?? null, rating, plays: Math.max(1, es.length), rewatched: es.some((e) => e.rewatch) };
  });
  const poster = (i) => i.film.poster || i.meta?.poster || null;
  const card = (i, extra = {}) => ({ title: i.film.title, year: i.film.year, poster: poster(i), art: i.meta?.poster ?? null, rating: i.rating, liked: i.film.liked, tmdb: i.film.tmdb || i.meta?.tmdb || null, ...extra });
  const itemOf = new Map(items.map((i) => [i.film.key, i]));

  const timed = items.filter((i) => i.meta?.runtime);
  const rated = items.filter((i) => i.rating);
  const small = year !== null || items.length < 100;

  const months = Array(12).fill(0), weekdays = Array(7).fill(0), perYear = {};
  for (const e of dated) {
    months[Number(e.date.slice(5, 7)) - 1]++;
    weekdays[(new Date(time(e.date)).getUTCDay() + 6) % 7]++;
    perYear[e.date.slice(0, 4)] = (perYear[e.date.slice(0, 4)] ?? 0) + 1;
  }
  const weeks = year === null ? [] : Array.from({ length: 53 }, (_, i) => [new Date(Date.UTC(year, 0, 1 + i * 7)).toISOString().slice(0, 10), 0]);
  if (year !== null) for (const e of dated) weeks[Math.floor((time(e.date) - Date.UTC(year, 0, 1)) / DAY / 7)][1]++;
  const years = Object.keys(perYear).map(Number);
  const timeline = years.length
    ? Array.from({ length: Math.max(...years) - Math.min(...years) + 1 }, (_, i) => Math.min(...years) + i).map((y) => [y, perYear[y] ?? 0])
    : [];
  const monthly = [];
  if (dated.length) {
    const at = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
    const from = at(dated[0].date);
    for (let m = from; m <= at(dated.at(-1).date); m++) monthly.push([Math.floor(m / 12), m % 12, 0]);
    for (const e of dated) monthly[at(e.date) - from][2]++;
  }
  const perDay = {};
  for (const e of dated) (perDay[e.date] ??= []).push(e.key);
  const busiest = Object.entries(perDay).sort((a, b) => b[1].length - a[1].length)[0];

  const byRating = (list) => [...list].sort((a, b) => b.rating - a.rating || b.film.liked - a.film.liked || b.plays - a.plays || (b.film.year ?? 0) - (a.film.year ?? 0));
  const releases = {};
  for (const i of items) if (i.film.year) { const d = Math.floor(i.film.year / 10) * 10; releases[d] = (releases[d] ?? 0) + 1; }

  const decades = new Map();
  for (const i of rated) if (i.film.year) {
    const d = Math.floor(i.film.year / 10) * 10;
    decades.set(d, [...(decades.get(d) ?? []), i]);
  }

  const histogram = Array.from({ length: 10 }, (_, i) => [(i + 1) / 2, 0]);
  for (const i of rated) histogram[Math.round(i.rating * 2) - 1][1]++;

  const against = rated.filter((i) => i.meta?.average).map((i) => card(i, { average: i.meta.average, gap: i.rating - i.meta.average }));
  // Who is behind and in front of the camera, counting only people whose details are on record.
  const crowd = (field) => {
    const names = new Set(items.flatMap((i) => i.meta?.[field] ?? []));
    const known = [...names].map((n) => people[n]).filter((p) => p?.sex);
    const tally = (k) => known.filter((p) => p.sex === k).length;
    return { total: names.size, known: known.length, women: tally('f'), men: tally('m'), others: tally('x') };
  };
  const directed = items.filter((i) => i.meta?.directors?.some((n) => people[n]?.sex));
  const generations = {};
  for (const n of new Set(items.flatMap((i) => i.meta?.directors ?? []))) {
    const d = people[n]?.born && Math.floor(people[n].born / 10) * 10;
    if (d) generations[d] = (generations[d] ?? 0) + 1;
  }
  const spread = (counts) => {
    const ds = Object.keys(counts).map(Number);
    if (!ds.length) return [];
    const from = Math.min(...ds);
    return Array.from({ length: (Math.max(...ds) - from) / 10 + 1 }, (_, i) => [from + i * 10, counts[from + i * 10] ?? 0]);
  };
  const winners = {};
  for (const i of items) for (const a of new Set(i.meta?.awards ?? [])) (winners[a] ??= []).push(i);

  const byRuntime = [...timed].sort((a, b) => a.meta.runtime - b.meta.runtime);
  const all = (list) => byRating(list).map((i) => card(i, { plays: i.plays }));
  // Each name carries its best-rated films that have a poster, to show beside it, and can list them all.
  const group = (field) => {
    const g = rank(items, field, small ? 2 : 3);
    const finish = ({ items: own, ...rest }) => ({ ...rest, get all() { return all(own); }, shots: byRating(own.filter(poster)).slice(0, 4).map((i) => card(i)) });
    return { total: g.total, most: g.most.map(finish), best: g.best.map(finish) };
  };
  const top = Math.max(...months), monthFilms = new Set(dated.filter((e) => Number(e.date.slice(5, 7)) - 1 === months.indexOf(top)).map((e) => e.key));

  return {
    year,
    films: items.length,
    watches: items.reduce((n, i) => n + i.plays, 0),
    rewatches: entries.filter((e) => e.rewatch).length,
    minutes: timed.reduce((n, i) => n + i.meta.runtime * i.plays, 0),
    matched: items.filter((i) => i.meta).length,
    liked: items.filter((i) => i.film.liked).length,
    ratedCount: rated.length,
    averageRating: mean(rated.map((i) => i.rating)),
    histogram, months, monthFilms: byRating([...monthFilms].map((k) => itemOf.get(k))).filter(poster).slice(0, 4).map((i) => card(i)), weeks, weekdays, timeline, monthly,
    awards: Object.fromEntries(Object.entries(winners).map(([id, list]) => [id, all(list)])),
    releases: spread(releases), generations: spread(generations),
    directorCrowd: crowd('directors'), castCrowd: crowd('cast'),
    byWomen: { films: directed.filter((i) => i.meta.directors.some((n) => people[n]?.sex === 'f')).length, of: directed.length },
    streak: streaks(dated.map((e) => e.date)),
    busiestDay: busiest && busiest[1].length > 1 ? { date: busiest[0], titles: busiest[1].map((k) => lib.films.get(k).title), films: busiest[1].map((k) => card(itemOf.get(k))) } : null,
    first: dated[0] ? card(itemOf.get(dated[0].key), { date: dated[0].date }) : null,
    last: dated.length ? card(itemOf.get(dated.at(-1).key), { date: dated.at(-1).date }) : null,
    top: byRating(rated).slice(0, 15).map((i) => card(i)),
    mostRewatched: items.filter((i) => i.plays > 1).sort((a, b) => b.plays - a.plays).slice(0, 6).map((i) => card(i, { plays: i.plays })),
    decades: [...decades].filter(([, l]) => l.length >= (small ? 2 : 5))
      .map(([decade, l]) => ({ name: `${decade}s`, count: l.length, average: mean(l.map((i) => i.rating)), films: byRating(l).slice(0, 5).map((i) => card(i)) }))
      .sort((a, b) => b.average - a.average),
    longest: byRuntime.length ? card(byRuntime.at(-1), { runtime: byRuntime.at(-1).meta.runtime }) : null,
    shortest: byRuntime.length > 1 ? card(byRuntime[0], { runtime: byRuntime[0].meta.runtime }) : null,
    higher: against.filter((c) => c.gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 6),
    lower: against.filter((c) => c.gap < 0).sort((a, b) => a.gap - b.gap).slice(0, 6),
    genres: group('genres'), countries: group('countries'), languages: group('languages'),
    directors: group('directors'), cast: group('cast'), writers: group('writers'),
    cinematographers: group('cinematographers'), composers: group('composers'), editors: group('editors'), themes: group('themes'), studios: group('studios'),
  };
}
