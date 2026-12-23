import { randomBytes } from 'node:crypto';
import { clean, refresh } from '../lib/library.js';
import { deleteLibrary, hash, hasStore, loadLibrary, saveLibrary } from '../lib/store.js';

// One saved library per private link. The link's key travels in the Authorization header, never in the address.
// GET -> {library, updated}, with new diary entries added; POST {library} -> {key, updated}; DELETE -> {}
export default async function handler(req, res) {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  if (!hasStore()) return send(503, { error: 'Saving isn’t switched on yet.' });
  const key = /^Bearer ([\w-]{22})$/.exec(req.headers.authorization ?? '')?.[1];
  const gone = () => send(404, { error: 'These stats were deleted, or the link is incomplete.' });
  try {
    if (req.method === 'POST') {
      const library = clean(req.body?.library);
      if (!library) return send(400, { error: 'That doesn’t look like a film history.' });
      // A key only updates a library that still exists; otherwise it gets a new one.
      const keep = key && await loadLibrary(hash(key)) ? key : randomBytes(16).toString('base64url');
      return send(200, { key: keep, updated: await saveLibrary(hash(keep), library) });
    }
    if (!key) return gone();
    const id = hash(key);
    if (req.method === 'DELETE') { await deleteLibrary(id); return send(200, {}); }
    if (req.method !== 'GET') return send(405, { error: 'GET, POST or DELETE only' });
    let row = await loadLibrary(id);
    if (!row) return gone();
    if (Date.now() - Date.parse(row.checked_at) > 60000) {
      try { row = await refresh(id, row); } catch (e) { console.error('refresh failed:', e.message); } // what's saved still opens
    }
    send(200, { library: row.data, updated: row.updated_at });
  } catch (e) {
    console.error('library failed:', e.message);
    send(502, { error: 'Couldn’t reach your saved films. Try again in a moment.' });
  }
}
