import { refresh } from '../lib/library.js';
import { hasStore, loadLibrary, stalest, touchLibrary } from '../lib/store.js';

// Runs once a day (see vercel.json) so nobody's diary runs past the 10 entries Letterboxd's feed holds.
// Works through the longest-unchecked libraries first and stops before the function's time limit.
export default async function handler(req, res) {
  const send = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return send(401, {});
  if (!hasStore()) return send(503, {});
  const until = Date.now() + 45000;
  try {
    const queue = await stalest(500);
    let checked = 0, failed = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (queue.length && Date.now() < until) {
        const { id } = queue.shift();
        try { const row = await loadLibrary(id); if (row) await refresh(id, row); checked++; }
        catch { failed++; await touchLibrary(id).catch(() => {}); } // to the back of the queue
      }
    }));
    send(200, { checked, failed, left: queue.length });
  } catch (e) { console.error('daily refresh failed:', e.message); send(502, {}); }
}
