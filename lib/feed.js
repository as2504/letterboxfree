const decode = (s) =>
  s.replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export function parseFeed(xml, user) {
  const channel = xml.split('<item>')[0];
  const name = decode(/<title>(.*?)<\/title>/s.exec(channel)?.[1] ?? '').replace(/^Letterboxd - /, '') || user;
  const entries = [];
  for (const [, item] of xml.matchAll(/<item>(.*?)<\/item>/gs)) {
    const tag = (t) => {
      const m = new RegExp(`<${t}>(.*?)</${t}>`, 's').exec(item);
      return m ? decode(m[1].trim()) : null;
    };
    const title = tag('letterboxd:filmTitle');
    if (!title) continue; // lists and other non-film activity
    const poster = /<img src="(https:\/\/a\.ltrbxd\.com\/[^"]+)"/.exec(item)?.[1] ?? null;
    entries.push({
      title,
      year: Number(tag('letterboxd:filmYear')) || null,
      date: tag('letterboxd:watchedDate'),
      rating: Number(tag('letterboxd:memberRating')) || null,
      rewatch: tag('letterboxd:rewatch') === 'Yes',
      liked: tag('letterboxd:memberLike') === 'Yes',
      tmdb: Number(tag('tmdb:movieId')) || null,
      poster,
    });
  }
  return { user, name, entries };
}
