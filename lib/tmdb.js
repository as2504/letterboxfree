const API = 'https://api.themoviedb.org/3';

async function get(path, params, key) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = {};
  // TMDB hands out both a short v3 key and a long bearer token; accept either.
  if (key.length > 40) headers.Authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  if (r.status === 404) return null;
  if (!r.ok) {
    const e = new Error(`TMDB ${r.status}`);
    e.status = r.status;
    e.retryAfter = Number(r.headers.get('retry-after')) || 2;
    throw e;
  }
  return r.json();
}

const yearOf = (m) => Number(m.release_date?.slice(0, 4)) || 0;

async function findId({ title, year }, key) {
  const found = await get('/search/movie', { query: title }, key);
  const near = (found?.results ?? []).filter((m) => !year || Math.abs(yearOf(m) - year) <= 1);
  const same = (m) => [m.title, m.original_title].some((t) => t?.toLowerCase() === title.toLowerCase());
  const exact = near.find((m) => same(m) && (!year || yearOf(m) === year)) ?? near.find(same) ?? near[0];
  if (exact || !year) return exact?.id ?? null;
  // Common titles can bury the right film; retry narrowed to its year.
  return (await get('/search/movie', { query: title, primary_release_year: year }, key))?.results?.[0]?.id ?? null;
}

async function details(film, key) {
  const id = film.tmdb ?? (await findId(film, key));
  const m = id && (await get(`/movie/${id}`, { append_to_response: 'credits' }, key));
  if (!m) return null;
  const crew = (...jobs) => [...new Set(m.credits.crew.filter((c) => jobs.includes(c.job)).map((c) => c.name))];
  const names = new Intl.DisplayNames('en', { type: 'language' });
  const language = m.original_language === 'cn' ? 'Cantonese' : m.original_language && names.of(m.original_language);
  const people = {};
  for (const c of [...m.credits.crew.filter((x) => x.job === 'Director'), ...m.credits.cast.slice(0, 30)]) {
    people[c.name] = {
      photo: c.profile_path ? `https://image.tmdb.org/t/p/w342${c.profile_path}` : null,
      sex: { 1: 'f', 2: 'm', 3: 'x' }[c.gender] ?? null, born: null,
    };
  }
  return {
    tmdb: m.id, people,
    runtime: m.runtime || null,
    directors: crew('Director'), cast: m.credits.cast.slice(0, 30).map((c) => c.name),
    writers: crew('Writer', 'Screenplay', 'Story').slice(0, 6),
    editors: crew('Editor'), cinematographers: crew('Director of Photography'), composers: crew('Original Music Composer'),
    studios: m.production_companies.slice(0, 5).map((s) => s.name),
    genres: m.genres.map((g) => g.name),
    countries: m.production_countries.map((c) => (c.iso_3166_1 === 'US' ? 'United States' : c.name)),
    languages: language ? [language] : [],
    poster: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null,
    average: m.vote_count >= 50 ? Math.round(m.vote_average * 50) / 100 : null, // out of 5
  };
}

export async function fromTmdb(films, key) {
  const out = new Array(films.length);
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < films.length) {
      const i = next++;
      out[i] = await details(films[i], key);
    }
  }));
  return out;
}
