export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const num = (n) => Math.round(n).toLocaleString('en');
export const plural = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
export const stars = (r) => (r ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : '');
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const niceDate = (iso, year = true) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}${year ? ` ${y}` : ''}`; };
export const duration = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`);

const HOSTS = /^https:\/\/(a\.ltrbxd\.com|image\.tmdb\.org|(upload|thumb)\.wikimedia\.org|commons\.wikimedia\.org)\//;
const safe = (url) => (HOSTS.test(url ?? '') ? url : null);
// Wikimedia only serves certain thumbnail widths; 330, 500 and 960 are three of them.
export const portraitUrl = (url, width = 330) => (url?.includes('Special:FilePath') ? `${url}?width=${width}` : url);

const frame = (kind, url, title) => {
  const src = safe(url);
  return `<span class="${kind}${src ? '' : ' blank'}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" data-title="${esc(title)}">` : `<b aria-hidden="true">${esc(title)}</b>`}</span>`;
};
export const poster = (film) => frame('poster', film.poster, film.title);
export const portrait = (name, person, width) => frame('portrait', portraitUrl(person?.photo, width), name.split(' ').map((w) => w[0]).slice(0, 2).join(''));

// A dead image link falls back to the typeset card.
document.addEventListener('error', (e) => {
  if (e.target.tagName !== 'IMG' || !e.target.dataset.title) return;
  const b = Object.assign(document.createElement('b'), { textContent: e.target.dataset.title });
  e.target.parentElement.classList.add('blank');
  e.target.replaceWith(b);
}, true);

// Single-series columns. data: [label, value, axisLabel?][]; only the peak carries a number, unless all are asked for.
export function columns(data, unit, all = false) {
  const max = Math.max(...data.map((d) => d[1]), 1);
  const peak = data.findIndex((d) => d[1] === max);
  const many = unit === 'watch' ? 'watches' : undefined;
  const named = data.filter((d) => d[2]).length;
  let seen = 0; // on phones every other label is hidden when a long chart has many of them
  const alt = (d) => (data.length > 30 && named > 6 && d[2] && seen++ % 2 ? ' class="alt"' : '');
  return `<div class="cols" role="img" aria-label="${esc(data.map(([label, v]) => `${label}: ${plural(v, unit, many)}`).join(', '))}">${data.map(([label, v], i) => `<div data-tip="${esc(`${label}: ${plural(v, unit, many)}`)}">${
    i === peak || (all && v) ? `<em>${num(v)}</em>` : ''}<i style="height:${v ? Math.max(1, (v / max) * 88) : 0}%"></i></div>`).join('')}</div>
    <div class="axis" aria-hidden="true">${data.map((d) => `<span${alt(d)}>${esc(d[2] ?? d[0])}</span>`).join('')}</div>`;
}

// For the share card. Resolves with null if the image can't be drawn to a canvas.
export const loadImage = (url) => new Promise((resolve) => {
  if (!safe(url)) return resolve(null);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = url;
});
