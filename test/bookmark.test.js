import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { bookmarkCode, LETTERBOXD, receiveExport } from '../public/bookmark.js';

const SITE = 'https://example.test';
const run = (page) => vm.runInNewContext(decodeURIComponent(bookmarkCode(SITE).slice('javascript:'.length)), page);
const tick = () => new Promise((r) => setTimeout(r, 10));

function page(bytes, status = 200) {
  const sent = [], listeners = new Set();
  const tab = { postMessage: (data, origin) => sent.push({ data, origin }) };
  const p = {
    sent, tab, asked: [], say: (e) => [...listeners].forEach((f) => f(e)),
    location: { origin: LETTERBOXD }, open(url) { p.opened = url; return tab; },
    fetch(url) { p.asked.push(url); return Promise.resolve({ status, arrayBuffer: async () => new Uint8Array(bytes).buffer }); },
    addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f), Uint8Array, Promise,
  };
  return p;
}

test('bookmark sends the export only to our tab, once it is ready', async () => {
  const p = page([80, 75, 3, 4]);
  run(p);
  await tick();
  p.say({ source: {}, origin: SITE, data: 'letterboxfree:ready' });
  p.say({ source: p.tab, origin: 'https://evil.test', data: 'letterboxfree:ready' });
  await tick();
  assert.equal(p.sent.length, 0);
  p.say({ source: p.tab, origin: SITE, data: 'letterboxfree:ready' });
  await tick();
  assert.equal(p.sent[0].origin, SITE);
  assert.equal(p.sent[0].data.zip.byteLength, 4);
  assert.deepEqual(p.asked, ['/data/export/']);
});

test('bookmark reports a page that is not a ZIP', async () => {
  const p = page([60, 33], 403);
  run(p);
  p.say({ source: p.tab, origin: SITE, data: 'letterboxfree:ready' });
  await tick();
  assert.equal(p.sent[0].data.error, 403);
});

test('bookmark does nothing on other sites', () => {
  const p = { ...page([]), location: { origin: 'https://other.test' }, confirm: () => false };
  run(p);
  assert.equal(p.opened, undefined);
});

test('receiver ignores other origins and accepts Letterboxd', async () => {
  let on;
  const opener = { postMessage() {} };
  const win = { opener, addEventListener: (_, f) => { on = f; }, removeEventListener() {} };
  const got = receiveExport(win, 1000);
  const zip = new ArrayBuffer(4);
  on({ origin: 'https://evil.test', source: opener, data: { type: 'letterboxfree:export', zip: new ArrayBuffer(9) } });
  on({ origin: LETTERBOXD, source: opener, data: { type: 'letterboxfree:export', zip } });
  assert.equal(await got, zip);
  await assert.rejects(receiveExport({ opener: null }), /lost its link/);
});
