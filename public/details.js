// Looks films up in batches and remembers the answers in this browser (IndexedDB: big libraries outgrow localStorage).
const CHUNK = 40, PARALLEL = 2;
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

const store = (mode, act) => new Promise((resolve, reject) => {
  const open = indexedDB.open('letterboxfree', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, tx = db.transaction('kv', mode), req = act(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  };
});
const KEY = 'details-3';
export const forgetDetails = () => store('readwrite', (s) => s.clear()).catch(() => {});

async function fetchChunk(films) {
  for (let attempt = 0; ; attempt++) {
    let pause = 3;
    try {
      const r = await fetch('/api/films', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ films: films.map(({ title, year, tmdb }) => ({ title, year, tmdb })) }),
      });
      if (r.ok) return await r.json();
      pause = Math.min(Number(r.headers.get('retry-after')) || 3, 30);
    } catch { /* offline or dropped; retry below */ }
    if (attempt === 2) return null;
    await wait(pause);
  }
}

// onProgress(done, total, result) fires after every batch; result fills in as it goes.
export async function loadDetails(films, onProgress) {
  localStorage.removeItem('letterboxfree.details'); // older, smaller cache
  const saved = (await store('readonly', (s) => s.get(KEY)).catch(() => null)) ?? { films: {}, people: {}, source: null };
  const result = { details: {}, people: saved.people, source: saved.source, failed: false };
  const todo = [];
  for (const f of films) {
    if (saved.films[f.key]) result.details[f.key] = saved.films[f.key]; else todo.push(f);
  }
  // Saved after every batch, so closing the tab midway loses nothing.
  const save = () => {
    const keep = Object.fromEntries(Object.entries(result.details).filter(([, f]) => !f.incomplete));
    return store('readwrite', (s) => s.put({ source: result.source, people: result.people, films: { ...saved.films, ...keep } }, KEY)).catch(() => {});
  };
  let done = films.length - todo.length;
  onProgress(done, films.length, result);
  if (!todo.length) return result;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (todo.length) {
      const chunk = todo.splice(0, CHUNK);
      const answer = await fetchChunk(chunk);
      if (answer) {
        result.source = answer.source;
        chunk.forEach((f, i) => {
          if (!answer.films[i]) return;
          const { people, ...film } = answer.films[i];
          Object.assign(result.people, people);
          result.details[f.key] = film;
        });
      } else result.failed = true;
      await save();
      done += chunk.length;
      onProgress(done, films.length, result);
    }
  }));
  return result;
}
