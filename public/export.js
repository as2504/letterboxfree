// Reads a Letterboxd export ZIP in the browser. The file itself is never uploaded.

export async function unzip(buffer, wanted) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That file isn't a ZIP. Choose the one Letterboxd gave you, without unpacking it.");
  const files = {};
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!wanted.includes(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const blob = new Blob([new Uint8Array(buffer, start, size)]);
    const stream = method === 8 ? blob.stream().pipeThrough(new DecompressionStream('deflate-raw')) : blob.stream();
    files[name] = await new Response(stream).text();
  }
  return files;
}

export function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length && r.some(Boolean))
    .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export async function readExport(buffer) {
  const files = await unzip(buffer, ['profile.csv', 'watched.csv', 'diary.csv', 'ratings.csv', 'likes/films.csv']);
  if (!files['watched.csv'] && !files['diary.csv']) {
    throw new Error("That ZIP doesn't look like a Letterboxd export: it has no watched.csv or diary.csv.");
  }
  const rows = (name) => (files[name] ? parseCsv(files[name]) : []);
  const film = (r) => ({ title: r.Name, year: Number(r.Year) || null });
  const profile = rows('profile.csv')[0] ?? {};
  return {
    source: 'export',
    user: profile.Username || '',
    name: profile['Given Name'] || profile.Username || 'Your films',
    watched: rows('watched.csv').map(film),
    ratings: rows('ratings.csv').map((r) => ({ ...film(r), rating: Number(r.Rating) || null })),
    likes: rows('likes/films.csv').map(film),
    entries: rows('diary.csv').map((r) => ({
      ...film(r), date: r['Watched Date'] || r.Date, rating: Number(r.Rating) || null, rewatch: r.Rewatch === 'Yes',
    })),
  };
}
