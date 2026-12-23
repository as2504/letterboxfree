import test from 'node:test';
import assert from 'node:assert/strict';
import { askExtension } from '../public/extension.js';

const page = (answer) => {
  const win = new EventTarget();
  const origin = 'https://letterboxfree.test';
  win.location = { origin };
  win.postMessage = (data) => { win.sent = data; answer((d, from = {}) => win.dispatchEvent(Object.assign(new Event('message'), { source: win, origin, data: d, ...from }))); };
  return win;
};

test('the extension hands over the export byte for byte', async () => {
  const win = page((send) => send({ type: 'letterboxfree:got', zip: btoa('PK\x03\x04\xff') }));
  assert.deepEqual([...new Uint8Array(await askExtension(true, win))], [80, 75, 3, 4, 255]);
  assert.deepEqual(win.sent, { type: 'letterboxfree:get', openTab: true });
});

test('a signed-out member is reported as such', async () => {
  await assert.rejects(askExtension(false, page((send) => send({ type: 'letterboxfree:got', problem: 'signin' }))), { problem: 'signin' });
});

test('answers from other windows and origins are ignored', async () => {
  const win = page((send) => {
    send({ type: 'letterboxfree:got', zip: btoa('PKbad') }, { source: {} });
    send({ type: 'letterboxfree:got', zip: btoa('PKbad') }, { origin: 'https://evil.test' });
  });
  await assert.rejects(askExtension(false, win, 20), { problem: 'busy' });
});
