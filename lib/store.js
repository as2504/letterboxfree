// The database: Supabase over its REST API. Only these server functions can reach it (see supabase.sql).
import { createHash } from 'node:crypto';

const env = () => ({ url: process.env.SUPABASE_URL?.replace(/\/+$/, ''), key: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY });
export const hasStore = () => Boolean(env().url && env().key);
export const hash = (text) => createHash('sha256').update(text).digest('hex');

async function rest(path, { method = 'GET', body, prefer } = {}) {
  const { url, key } = env();
  const r = await fetch(`${url}/rest/v1/${path}`, {
    method, signal: AbortSignal.timeout(10000), body: body && JSON.stringify(body),
    headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('eyJ') && { Authorization: `Bearer ${key}` }), ...(prefer && { Prefer: prefer }) },
  });
  if (!r.ok) throw new Error(`database ${method} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const text = await r.text();
  return text ? JSON.parse(text) : null;
}
const now = () => new Date().toISOString();

// Libraries are filed under a hash of their private link, so the database alone can't open anyone's page.
export const loadLibrary = async (id) => (await rest(`libraries?id=eq.${id}&select=data,updated_at,checked_at`))[0] ?? null;
export const saveLibrary = async (id, data) => {
  const at = now();
  await rest('libraries?on_conflict=id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { id, username: data.user, data, updated_at: at, checked_at: at } });
  return at;
};
export const touchLibrary = (id) => rest(`libraries?id=eq.${id}`, { method: 'PATCH', prefer: 'return=minimal', body: { checked_at: now() } });
export const deleteLibrary = (id) => rest(`libraries?id=eq.${id}`, { method: 'DELETE', prefer: 'return=minimal' });
export const stalest = (limit) => rest(`libraries?select=id&order=checked_at.asc&limit=${limit}`);

// Film details, shared by everyone. Kept for 90 days so corrections on Wikidata get through.
export async function loadFilms(keys) {
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const byId = new Map(keys.map((k) => [hash(k), k]));
  const rows = await rest(`films?select=id,data&id=in.(${[...byId.keys()].join(',')})&saved_at=gte.${since}`);
  return new Map(rows.map((r) => [byId.get(r.id), r.data]));
}
export const saveFilms = (found) => rest('films?on_conflict=id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: found.map(([k, data]) => ({ id: hash(k), data, saved_at: now() })) });
