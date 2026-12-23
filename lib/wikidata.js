const ENDPOINT = 'https://query.wikidata.org/sparql';
const AGENT = { 'User-Agent': 'letterboxfree/0.1' };

// Top prizes we count towards milestones; the browser holds their names and totals.
const AWARDS = ['Q102427', 'Q179808', 'Q209459', 'Q154590', 'Q105304', 'Q139184', 'Q106800', 'Q1435633', 'Q1414525'];
const SEX = { Q6581097: 'm', Q2449503: 'm', Q6581072: 'f', Q1052281: 'f' };

// Wikidata allows five queries at once per address, so everything shares one queue.
let active = 0;
const queue = [];
async function slot(job) {
  if (active >= 5) await new Promise((r) => queue.push(r));
  active++;
  try { return await job(); } finally { active--; queue.shift()?.(); }
}

const PROPS = {
  P57: 'directors', P161: 'cast', P58: 'writers', P344: 'cinematographers', P86: 'composers',
  P1040: 'editors', P272: 'studios', P136: 'genres', P495: 'countries', P364: 'languages', P921: 'themes',
};

// Wikidata genres are very granular ("neo-noir", "film based on a novel"); fold to familiar ones.
const GENRES = [
  ['Science Fiction', /science fiction|sci-fi|cyberpunk|dystopia|space opera|kaiju/],
  ['Comedy', /comed|satir|parody|slapstick/], ['Drama', /drama|coming-of-age/],
  ['Action', /action|martial arts|superhero|swashbuckler/], ['Adventure', /adventure/],
  ['Horror', /horror|slasher|zombie|giallo|vampire/], ['Thriller', /thriller|suspense/],
  ['Romance', /romance|romantic/], ['Crime', /crime|gangster|heist|noir|mafia/],
  ['Mystery', /mystery|detective|whodunit|giallo/], ['Fantasy', /fantas|fairy tale/],
  ['Animation', /animat|anime/], ['Documentary', /documentary|mockumentary/],
  ['Family', /family|children/], ['Music', /music/], ['War', /\bwar\b/], ['Western', /western/],
  ['History', /histor|biograph|biopic|period/],
];

export const foldGenres = (raw) => {
  const hit = GENRES.filter(([, re]) => raw.some((g) => re.test(g.toLowerCase()))).map(([g]) => g);
  return hit;
};

const sparql = (query) => slot(async () => {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Accept: 'application/sparql-results+json',
      'Content-Type': 'application/x-www-form-urlencoded',
      ...AGENT,
    },
    body: new URLSearchParams({ query }),
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) {
    const e = new Error(`Wikidata ${r.status}`);
    e.status = r.status;
    e.retryAfter = Number(r.headers.get('retry-after')) || 10;
    throw e;
  }
  return (await r.json()).results.bindings;
});

const literal = (s) => JSON.stringify(s.replace(/[\u0000-\u001f\u007f]/g, ' '));
const qid = (uri) => uri.slice(uri.lastIndexOf('/') + 1);

async function match(films) {
  const ids = new Array(films.length).fill(null);

  const known = [...new Set(films.map((f) => f.tmdb).filter(Boolean))];
  if (known.length) {
    const rows = await sparql(`SELECT ?f ?id WHERE { VALUES ?id { ${known.map((i) => `"${i}"`).join(' ')} } ?f wdt:P4947 ?id }`);
    const byTmdb = new Map(rows.map((r) => [Number(r.id.value), qid(r.f.value)]));
    films.forEach((f, i) => { ids[i] = byTmdb.get(f.tmdb) ?? null; });
  }

  const titles = [...new Set(films.filter((f, i) => !ids[i] && f.title).map((f) => f.title))];
  if (titles.length) {
    const values = titles.flatMap((t) => [`${literal(t)}@en`, `${literal(t)}@mul`]).join(' ');
    // Requiring a TMDB id keeps out books, songs and albums that share the title.
    const rows = await sparql(`SELECT ?f ?l ?y ?n WHERE {
      VALUES ?l { ${values} }
      ?f rdfs:label|skos:altLabel ?l ; wdt:P4947 ?t ; wdt:P577 ?d ; wikibase:sitelinks ?n . BIND(YEAR(?d) AS ?y) }`);
    films.forEach((f, i) => {
      if (ids[i]) return;
      const candidates = new Map();
      for (const r of rows) {
        if (r.l.value !== f.title || !r.y) continue;
        const id = qid(r.f.value);
        const c = candidates.get(id) ?? { id, years: [], fame: Number(r.n.value) };
        c.years.push(Number(r.y.value));
        candidates.set(id, c);
      }
      // Closest first-release year wins; same-year namesakes go to the better-known film.
      const gap = (c) => (f.year ? Math.abs(Math.min(...c.years) - f.year) : 0);
      const ranked = [...candidates.values()].sort((a, b) => gap(a) - gap(b) || b.fame - a.fame);
      ids[i] = (ranked.find((c) => gap(c) <= 1) ?? ranked.find((c) => c.years.includes(f.year)))?.id ?? null;
    });
  }
  return ids;
}

// Posters come from each film's English Wikipedia article, one request at a time as Wikipedia asks.
// Resolves with null when Wikipedia won't answer, so callers know to try again later.
let line = Promise.resolve();
const posters = (byTitle) => (line = line.then(async () => {
  const found = new Map();
  if (!byTitle.size) return found;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await fetch('https://en.wikipedia.org/w/api.php', {
        method: 'POST', headers: { ...AGENT, 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(12000),
        body: new URLSearchParams({ format: 'json', formatversion: 2, action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: 500, pilicense: 'any', pilimit: 50, titles: [...byTitle.keys()].join('|') }),
      });
      if (r.ok) {
        for (const { title, thumbnail: t } of (await r.json()).query.pages) {
          if (t && t.height > t.width) found.set(byTitle.get(title), t.source.split('?')[0]); // landscape images are stills or logos
        }
        return found;
      }
      await new Promise((ok) => setTimeout(ok, 1000 * Math.min(Number(r.headers.get('retry-after')) || 2 ** attempt, 8)));
    } catch (e) { console.error('poster lookup failed:', e.message); }
  }
  return null;
}));

// Critics' average out of 5, from "7.4/10" or "81/100".
export function critics(scores) {
  for (const [source, scale] of [['r', 10], ['c', 100]]) {
    const hit = scores.find(([k, v]) => k === source && v.endsWith(`/${scale}`));
    const n = hit && (parseFloat(hit[1]) / scale) * 5;
    if (n > 0 && n <= 5) return Math.round(n * 100) / 100;
  }
  return null;
}

export async function fromWikidata(films) {
  const ids = await match(films);
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return ids;

  const subjects = `VALUES ?f { ${unique.map((i) => `wd:${i}`).join(' ')} }`;
  const [links, facts, crew] = await Promise.all([
    sparql(`SELECT ?f ?p ?v ?l WHERE {
      ${subjects} VALUES ?p { ${Object.keys(PROPS).map((p) => `wdt:${p}`).join(' ')} }
      ?f ?p ?v . ?v rdfs:label ?l . FILTER(LANG(?l) IN ("en", "mul")) }`),
    sparql(`SELECT ?f ?k ?x WHERE { ${subjects}
      { ?f wdt:P2047 ?x BIND("minutes" AS ?k) } UNION { ?f wdt:P4947 ?x BIND("tmdb" AS ?k) }
      UNION { ?f p:P444 ?s . ?s ps:P444 ?x ; pq:P447 wd:Q105584 BIND("r" AS ?k) }
      UNION { ?f p:P444 ?s . ?s ps:P444 ?x ; pq:P447 wd:Q150248 BIND("c" AS ?k) }
      UNION { ?x schema:about ?f ; schema:isPartOf <https://en.wikipedia.org/> BIND("article" AS ?k) }
      UNION { VALUES ?x { ${AWARDS.map((a) => `wd:${a}`).join(' ')} } ?f wdt:P166 ?x BIND("award" AS ?k) } }`),
    sparql(`SELECT ?f ?v (SAMPLE(?i) AS ?photo) (SAMPLE(?g) AS ?sex) (MIN(YEAR(?b)) AS ?born) WHERE {
      ${subjects} ?f wdt:P57|wdt:P161 ?v .
      OPTIONAL { ?v wdt:P18 ?i } OPTIONAL { ?v wdt:P21 ?g } OPTIONAL { ?v wdt:P569 ?b } } GROUP BY ?f ?v`),
  ]);
  const articles = facts.filter((r) => r.k.value === 'article').map((r) => [decodeURIComponent(r.x.value.split('/wiki/')[1]).replaceAll('_', ' '), qid(r.f.value)]);
  const images = await posters(new Map(articles.slice(0, 50)));

  const details = new Map(unique.map((id) => [id, { labels: {}, facts: [], crew: new Map() }]));
  for (const r of links) {
    const bucket = (details.get(qid(r.f.value)).labels[PROPS[qid(r.p.value)]] ??= new Map());
    if (!bucket.has(r.v.value) || r.l['xml:lang'] === 'en') bucket.set(r.v.value, r.l.value);
  }
  for (const r of facts) details.get(qid(r.f.value)).facts.push([r.k.value, r.x.value]);
  for (const r of crew) details.get(qid(r.f.value)).crew.set(r.v.value, r);

  return ids.map((id) => {
    if (!id) return null;
    const { labels, facts: known, crew: about } = details.get(id);
    const list = (k, n) => [...new Set(labels[k]?.values() ?? [])].slice(0, n);
    const values = (k) => known.filter(([key]) => key === k).map(([, v]) => v);
    const sane = values('minutes').map((m) => Math.round(Number(m))).filter((m) => m > 0 && m < 900).sort((a, b) => a - b);
    const film = {
      tmdb: Number(values('tmdb')[0]) || null,
      runtime: sane.find((m) => m >= 40) ?? sane.at(-1) ?? null, // prefer the theatrical cut
      directors: list('directors', 6), cast: list('cast', 30), writers: list('writers', 6), editors: list('editors', 3),
      cinematographers: list('cinematographers', 3), composers: list('composers', 3), studios: list('studios', 5),
      genres: foldGenres(list('genres', 30)), themes: list('themes', 8),
      countries: list('countries', 6).map((c) => (c === 'United States of America' ? 'United States' : c)),
      languages: list('languages', 5),
      awards: values('award').map(qid),
      poster: images?.get(id) ?? null, average: critics(known),
      ...(images ? {} : { incomplete: true }), // posters unavailable just now: don't remember this answer
    };
    const names = new Set([...film.directors, ...film.cast]);
    film.people = {};
    for (const [uri, r] of about) {
      const name = labels.directors?.get(uri) ?? labels.cast?.get(uri);
      if (!names.has(name)) continue;
      film.people[name] = {
        photo: r.photo ? r.photo.value.replace(/^http:/, 'https:') : null,
        sex: r.sex ? SEX[qid(r.sex.value)] ?? 'x' : null,
        born: Number(r.born?.value) || null,
      };
    }
    return film;
  });
}
