// The optional online copy of a library, opened by a private link: /#my=<key>. The part after # never reaches a server log.
const KEY = 'letterboxfree.key';
export const mine = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const remember = (key, user) => localStorage.setItem(KEY, JSON.stringify({ key, user }));
export const forget = () => localStorage.removeItem(KEY);
export const keyInLink = () => /^#my=([\w-]{22})$/.exec(location.hash)?.[1] ?? null;
export const linkFor = (key) => `${location.origin}/#my=${key}`;

async function call(method, key, library) {
  let r;
  try {
    r = await fetch('/api/library', {
      method, signal: AbortSignal.timeout(25000), body: library && JSON.stringify({ library }),
      headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(library && { 'Content-Type': 'application/json' }) },
    });
  } catch { throw new Error('Couldn’t connect. Check your internet and try again.'); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error ?? (r.status === 413 ? 'That history is too big to save.' : 'Something went wrong. Try again in a moment.')), { status: r.status });
  return body;
}
export const pull = (key) => call('GET', key);
export const push = (library, key) => call('POST', key, library);
export const erase = (key) => call('DELETE', key);
