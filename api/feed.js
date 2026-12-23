import { parseFeed } from '../lib/feed.js';

// GET /api/feed?user=name -> the member's recent public diary entries.
export default async function handler(req, res) {
  const user = new URL(req.url, 'http://x').searchParams.get('user')?.trim().toLowerCase() ?? '';
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (status === 200) res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=600');
    res.end(JSON.stringify(body));
  };
  if (!/^[a-z0-9_]{1,40}$/.test(user)) {
    return send(400, { error: 'Usernames only contain letters, numbers and underscores.' });
  }
  try {
    const r = await fetch(`https://letterboxd.com/${user}/rss/`, { signal: AbortSignal.timeout(10000) });
    if (r.status === 404) return send(404, { error: `There's no Letterboxd member called “${user}”.` });
    if (!r.ok) return send(502, { error: `Letterboxd didn't return the feed (${r.status}). Try again, or use your export.` });
    send(200, parseFeed(await r.text(), user));
  } catch {
    send(502, { error: "Couldn't reach Letterboxd. Try again in a moment." });
  }
}
