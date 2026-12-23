import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { buildLibrary, computeStats, yearsIn } from '../public/stats.js';
import { parseCsv, readExport } from '../public/export.js';
import { parseFeed } from '../lib/feed.js';
import { critics, foldGenres } from '../lib/wikidata.js';
import { fromTmdb } from '../lib/tmdb.js';
import films from '../api/films.js';

function zip(files) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = deflateRawSync(Buffer.from(text));
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt32LE(d.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    locals.push(l, n, d); central.push(c, n); offset += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...locals, dir, e]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

const sample = {
  'profile.csv': 'Date Joined,Username,Given Name,Email Address\n2020-01-01,sam,Sam,private@example.com\n',
  'watched.csv': 'Date,Name,Year,Letterboxd URI\n2024-01-01,Heat,1995,u\n2024-01-01,"Good, the Bad",1966,u\n2024-01-01,Old One,1950,u\n',
  'diary.csv': 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-01-02,Heat,1995,u,4,,,2023-12-31\n2024-01-03,Heat,1995,u,5,Yes,,2024-01-01\n2024-01-03,"Good, the Bad",1966,u,3,,,2024-01-02\n',
  'ratings.csv': 'Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,Heat,1995,u,4.5\n',
  'likes/films.csv': 'Date,Name,Year,Letterboxd URI\n2024-01-01,Heat,1995,u\n',
};
const details = { 'heat|1995': { runtime: 170, directors: ['Michael Mann'], cast: ['Al Pacino'], genres: ['Crime'], average: 4 } };

test('export to stats', async () => {
  const raw = await readExport(zip(sample));
  assert.equal(raw.name, 'Sam');
  assert.ok(!JSON.stringify(raw).includes('private@example.com'), 'email must not be kept');
  const lib = buildLibrary(raw);
  assert.deepEqual(yearsIn(lib), [2024, 2023]);
  const all = computeStats(lib, details);
  assert.equal(all.films, 3);
  assert.equal(all.watches, 4);
  assert.equal(all.minutes, 340);
  assert.equal(all.streak.days, 3); // crosses New Year
  assert.equal(all.top[0].rating, 4.5); // ratings.csv is current
  assert.equal(all.higher[0].gap, 0.5);
  const y = computeStats(lib, details, 2024);
  assert.equal(y.films, 2);
  assert.equal(y.top[0].rating, 5); // rating given that year
  assert.equal(y.rewatches, 1);
  assert.equal(y.weekdays[0], 1); // 2024-01-01 was a Monday
  assert.equal(y.directors.most[0].name, 'Michael Mann');
});

test('names and prizes list every film behind their count', () => {
  const titles = ['A', 'B', 'C', 'D', 'E', 'F'];
  const lib = buildLibrary({ entries: titles.map((title, i) => ({ title, year: 2000, date: `${i < 5 ? 2025 : 2024}-01-0${i + 1}`, rating: i < 5 ? i + 1 : null })) });
  const meta = Object.fromEntries(titles.map((x) => [`${x.toLowerCase()}|2000`, { cast: ['Z'], countries: ['India'], awards: ['Q102427'] }]));
  const all = computeStats(lib, meta), y = computeStats(lib, meta, 2025);
  assert.deepEqual(all.cast.most[0].all.map((f) => f.title), ['E', 'D', 'C', 'B', 'A', 'F']); // best first, unrated last, no poster needed
  assert.equal(all.awards.Q102427.length, 6);
  assert.equal(y.countries.most[0].all.length, 5);
});

test('stats survive an empty library', () => {
  const s = computeStats(buildLibrary({ entries: [] }), {});
  assert.equal(s.films, 0);
  assert.equal(s.averageRating, null);
});

test('csv handles quotes, escaped quotes and newlines', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x ""y"", z","1\n2"\r\n'), [{ a: 'x "y", z', b: '1\n2' }]);
});

test('a non-ZIP is rejected', async () => {
  await assert.rejects(readExport(new ArrayBuffer(50)), /something unexpected/);
});

test('feed parsing skips lists and decodes entities', () => {
  const f = parseFeed(`<channel><title>Letterboxd - A &amp; B</title><item><title>list</title></item>
    <item><letterboxd:watchedDate>2026-01-02</letterboxd:watchedDate><letterboxd:filmTitle>Tom &amp; Jerry&#039;s</letterboxd:filmTitle><letterboxd:filmYear>2021</letterboxd:filmYear></item>`, 'ab');
  assert.equal(f.name, 'A & B');
  assert.equal(f.entries.length, 1);
  assert.equal(f.entries[0].title, "Tom & Jerry's");
});

test('genre folding', () => {
  assert.deepEqual(foldGenres(['neo-noir', 'drama film']).sort(), ['Crime', 'Drama']);
});

test('tmdb search picks the right year', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(url.pathname === '/3/search/movie'
    ? { results: [{ id: 1, title: 'Heat', release_date: '1986-01-01' }, { id: 2, title: 'Heat', release_date: '1995-12-15' }] }
    : { id: 2, runtime: 170, credits: { cast: [{ name: 'Al Pacino' }], crew: [{ job: 'Director', name: 'Michael Mann' }] },
        production_companies: [], genres: [{ name: 'Crime' }], production_countries: [{ iso_3166_1: 'US', name: 'United States of America' }],
        original_language: 'en', poster_path: '/x.jpg', vote_average: 7.9, vote_count: 900, asked: assert.match(url.pathname, /movie\/2$/) }));
  const [m] = await fromTmdb([{ title: 'Heat', year: 1995 }], 'k');
  assert.deepEqual([m.directors[0], m.languages[0], m.countries[0], m.average], ['Michael Mann', 'English', 'United States', 3.95]);
});

test('films endpoint rejects bad input', async () => {
  for (const body of [undefined, { films: [] }, { films: Array(41).fill({ title: 'x' }) }]) {
    const res = { setHeader() {}, end() {} };
    await films({ method: 'POST', body }, res);
    assert.equal(res.statusCode, 400);
  }
});

test('demographics, awards, weeks and critics', () => {
  const lib = buildLibrary({ entries: [
    { title: 'A', year: 1995, date: '2024-01-01', rating: 4 }, { title: 'B', year: 2003, date: '2024-12-31', rating: 2 }, { title: 'C', year: 2004, date: '2024-06-01' }] });
  const d = { 'a|1995': { directors: ['Ann'], cast: ['Bo'], awards: ['Q1'] }, 'b|2003': { directors: ['Bo'], awards: ['Q1'] }, 'c|2004': { directors: ['Unknown'] } };
  const people = { Ann: { sex: 'f', born: 1962 }, Bo: { sex: 'm', born: 1981 } };
  const s = computeStats(lib, d, 2024, people);
  assert.deepEqual(s.byWomen, { films: 1, of: 2 }); // films with no known director details are left out
  assert.deepEqual(s.directorCrowd, { total: 3, known: 2, women: 1, men: 1, others: 0 });
  assert.deepEqual(s.generations, [[1960, 1], [1970, 0], [1980, 1]]);
  assert.deepEqual(s.releases, [[1990, 1], [2000, 2]]);
  assert.equal(s.awards.Q1.length, 2);
  assert.equal(s.monthly.length, 12);
  assert.deepEqual(s.monthly[11], [2024, 11, 1]);
  assert.equal(s.weeks.length, 53);
  assert.equal(s.weeks[52][1], 1); // 31 December of a leap year
  assert.equal(critics([['c', '81/100'], ['r', '7.4/10'], ['r', '96%']]), 3.7);
  assert.equal(critics([['r', '96%']]), null);
});
