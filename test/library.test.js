import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, mergeFeed } from '../lib/library.js';
import { qrMatrix } from '../public/qr.js';

const film = (title, more = {}) => ({ title, year: 2020, ...more });
const base = () => clean({ source: 'export', user: 'Riya', name: 'Riya', watched: [film('A')], ratings: [film('A', { rating: 3 })], likes: [],
  entries: [film('A', { date: '2026-01-01', rating: 3, rewatch: false })] });
const entry = (title, date, more = {}) => film(title, { date, rating: null, rewatch: false, liked: false, tmdb: null, ...more });

test('a new diary entry is added once, with its rating and like', () => {
  const feed = [entry('B', '2026-01-02', { rating: 4, liked: true }), entry('A', '2026-01-01', { rating: 3 })];
  const next = mergeFeed(base(), feed);
  assert.deepEqual([next.entries.length, next.watched.length, next.ratings.at(-1).rating, next.likes.length, next.gap], [2, 2, 4, 1, undefined]);
  assert.equal(mergeFeed(next, feed), null);
});

test('a rewatch adds an entry but not a film, and a changed rating is picked up', () => {
  const next = mergeFeed(base(), [entry('A', '2026-02-01', { rating: 5, rewatch: true }), entry('A', '2026-01-01', { rating: 3 })]);
  assert.deepEqual([next.entries.length, next.watched.length, next.ratings], [2, 1, [film('A', { rating: 5 })]]);
  assert.equal(mergeFeed(base(), [entry('A', '2026-01-01', { rating: 4 })]).entries[0].rating, 4);
});

test('ten unfamiliar entries flag a possible gap', () => {
  const feed = Array.from({ length: 10 }, (_, i) => entry(`N${i}`, `2026-03-0${i % 9 + 1}`));
  assert.equal(mergeFeed(base(), feed).gap, true);
});

test('junk is refused and unknown fields are dropped', () => {
  assert.equal(clean({ source: 'export', entries: [] }), null);
  assert.equal(clean({ source: 'x', entries: [film('A')] }), null);
  assert.equal(clean({ source: 'feed', user: '../a', entries: [film('A')] }), null);
  const kept = clean({ source: 'feed', user: 'a', evil: 1, entries: [film('A', { date: 'nope', rating: 99, evil: 1 })] });
  assert.deepEqual(kept.entries, [film('A', { date: null, rating: null, rewatch: false })]);
  assert.equal(kept.evil, undefined);
});

test('QR codes grow with the text and refuse what won’t fit', () => {
  assert.equal(qrMatrix('x'.repeat(17)).length, 21);
  assert.equal(qrMatrix('x'.repeat(106)).length, 37);
  assert.throws(() => qrMatrix('x'.repeat(107)), RangeError);
});
