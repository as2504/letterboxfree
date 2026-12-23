import { readExport } from './export.js';
import { buildLibrary, computeStats, yearsIn } from './stats.js';
import * as cloud from './cloud.js';
import { qrSvg } from './qr.js';
import { askExtension, hasExtension, STORE_URL } from './extension.js';
import { forgetDetails, loadDetails } from './details.js';
import { openWrapped, WRAPPED_MIN } from './wrapped.js';
import { WORLD } from './world.js';
import { columns, DAYS, duration, esc, MONTHS, niceDate, num, plural, portrait, poster, stars } from './ui.js';

const app = document.querySelector('#app');
const fresh = () => ({ raw: null, lib: null, details: {}, people: {}, source: null, key: null, scope: null, by: 'most', view: 'overview', failed: false });
const state = fresh();
let cycle = 0;
let run = 0; // cancels lookups that belong to a library we've since left

// Out-of-copyright film posters from Wikimedia Commons, for the landing page.
const VINTAGE = ['CABINETOFDRCALIGARI-poster.jpg', 'Voyage dans la Lune affiche.jpg', 'Sherlock jr poster.jpg', 'The Phantom of the Opera (1925 film).jpg', 'Nanook of the north.jpg', 'Safety last poster.jpg', 'The Thief of Bagdad (1924) - film poster.jpg', 'Golem 1920 Poster.jpg', 'The Kid (1921) poster.jpg', 'Vintage Potemkin.jpg']
  .map((f) => (width) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}?width=${width}`);

/* ---------- landing ---------- */
const UA = navigator.userAgent;
const PHONE = /Android|iPhone|iPad|Mobile/.test(UA) || (/Mac/.test(UA) && navigator.maxTouchPoints > 1);
const IOS = PHONE && !/Android/.test(UA);
const INSTALLED = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const WANTED = 'letterboxfree.wanted';
const CREDIT = '<a href="https://sumitsk.in" target="_blank" rel="noopener">Created by Sumit<span class="yr"> / sumitsk.in</span></a>';

function landing(error = '', user = '') {
  run++;
  document.title = 'letterboxfree: film stats and a yearly Wrapped from your Letterboxd';
  app.innerHTML = `<div class="shell landing">
    <header class="top"><span class="brand">letterboxfree</span><div class="end">${CREDIT}</div></header>
    <div class="rail" aria-hidden="true">${VINTAGE.slice(0, 7).map((src, i) => `<button type="button" tabindex="-1" data-hero="${i}">${poster({ title: '', poster: src(330) })}</button>`).join('')}</div>
    <div class="stage"><div class="enter">
      <div>${error ? `<p class="error" role="alert" style="margin-bottom:22px;width:fit-content">${esc(error)}</p>` : ''}
        <h1>Every film you’ve logged, added up</h1></div>
      <div>
        <div class="start ${PHONE ? 'phone' : ''}">
          <div>
            <h2>Your full history</h2>
            ${PHONE ? `<p>This needs a computer for now. Open letterboxfree there to load everything you’ve logged.</p>
            <button class="btn quiet" type="button" data-send style="margin-top:14px">Send myself the link</button>` : `<p>${hasExtension() ? 'Uses the Letterboxd sign-in already in this browser.' : 'One click, with a small browser extension you add once.'}</p>
            <button class="btn" type="button" data-get style="margin-top:14px">Get my stats</button>`}
            <p id="hint" role="status" hidden></p>
          </div>
          <form>
            <h2>${PHONE ? 'Your latest films' : 'Just a quick look'}</h2>
            <p>Any public username works, but Letterboxd only shares a member’s latest few films this way.</p>
            <div class="go"><input name="user" value="${esc(user)}" aria-label="Letterboxd username" placeholder="Username" autocomplete="off" autocapitalize="none" spellcheck="false" required><button>Show films</button></div>
          </form>
        </div>
        <p class="fine" style="margin-top:26px">Your history stays in this browser unless you choose to save it for your phone. We never ask for your Letterboxd password. Only film titles and years are sent, to look up cast and crew. letterboxfree isn’t affiliated with Letterboxd.</p>
      </div>
    </div></div>
    <div class="hero" aria-hidden="true"></div>
  </div>`;

  // The strip on the left picks the poster behind the page; left alone, it moves on by itself.
  const tiles = [...app.querySelectorAll('[data-hero]')];
  const hero = (i) => {
    tiles.forEach((t, n) => t.classList.toggle('on', n === i));
    const img = Object.assign(new Image(), { alt: '', src: VINTAGE[i](1280) });
    img.onload = () => { const box = app.querySelector('.hero'); if (!box) return; box.append(img); while (box.children.length > 2) box.firstChild.remove(); };
  };
  let at = 3;
  hero(at);
  tiles.forEach((t, i) => { t.onclick = () => hero(at = i); });
  clearInterval(cycle);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) cycle = setInterval(() => (app.querySelector('.hero') ? hero(at = (at + 1) % tiles.length) : clearInterval(cycle)), 7000);

  const hint = (text) => { const el = app.querySelector('#hint'); el.textContent = text; el.hidden = false; };
  const get = app.querySelector('[data-get]');
  if (get) get.onclick = () => {
    if (hasExtension()) return fromExtension();
    if (!/Chrome\//.test(UA)) return hint('This needs Chrome, Edge or Brave for now. Open letterboxfree in one of those.');
    if (!STORE_URL) return hint('The extension isn’t in the Chrome Web Store yet. It’s coming soon.');
    sessionStorage.setItem(WANTED, '1'); // adding the extension reloads this page, which then carries on by itself
    open(STORE_URL, '_blank', 'noopener');
    hint('Click “Add to Chrome” in the new tab. Your stats will load here by themselves.');
  };
  const send = app.querySelector('[data-send]');
  if (send) send.onclick = async () => {
    const link = `${location.origin}/`;
    try { if (navigator.share) await navigator.share({ title: 'letterboxfree', url: link }); else { await navigator.clipboard.writeText(link); hint('Link copied.'); } }
    catch (e) { if (e.name !== 'AbortError') hint(`Open ${location.host} on your computer.`); }
  };
  app.querySelector('form').onsubmit = (e) => { e.preventDefault(); fromUser(e.target.user.value.trim().replace(/^@/, '')); };
}

async function fromExport(buffer) {
  try {
    const raw = await readExport(buffer);
    history.replaceState(null, '', location.pathname);
    // Already saved for their phone? Then this fuller copy replaces the online one.
    const saved = cloud.mine();
    const ours = saved && saved.user === raw.user.toLowerCase();
    if (ours) keepOnline(raw, saved.key).catch(() => {}); // still works here; the next click tries again
    start(raw, ours ? saved.key : null);
  } catch (e) { landing(e instanceof RangeError ? 'The download from Letterboxd was cut short. Try again.' : e.message); }
}

// Asks the extension for the export. If Letterboxd wants a sign-in first, its page opens and we go on once they're back.
async function fromExtension(openTab = true) {
  sessionStorage.removeItem(WANTED);
  const mine = ++run;
  loading('Getting your films', 'Letterboxd is putting your history together.');
  let zip;
  try { zip = await askExtension(openTab); }
  catch (e) {
    if (mine !== run) return;
    if (e.problem !== 'signin' || !openTab) return landing(e.message);
    loading('Sign in to Letterboxd', 'Its page is open in a new tab. Sign in there, then come back here.');
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', back);
      if (mine === run) fromExtension(false);
    };
    document.addEventListener('visibilitychange', back);
    return;
  }
  if (mine === run) fromExport(zip);
}

async function fromUser(user) {
  const mine = ++run;
  loading(`@${user}`, 'Getting the latest films from Letterboxd.');
  try {
    const r = await fetch(`/api/feed?user=${encodeURIComponent(user)}`);
    const body = await r.json();
    if (mine !== run) return;
    if (!r.ok) return landing(body.error, user);
    if (!body.entries.length) return landing(`${body.name} hasn’t logged any films in their public diary yet.`, user);
    history.replaceState(null, '', `?user=${encodeURIComponent(user)}`);
    start({ source: 'feed', ...body });
  } catch { if (mine === run) landing('Couldn’t load that profile. Check your connection and try again.', user); }
}

/* ---------- loading ---------- */
// One big counter, with posters lining up below it as they're found. Without a total it shows the wait alone.
function loading(name, text, total = 0) {
  clearInterval(counter);
  app.innerHTML = `<div class="loading"><header class="top"><span class="brand">letterboxfree</span></header>
    <div class="back" aria-hidden="true"></div>
    <div class="tally"><p class="k">${esc(name)}</p>
      <p class="count100" ${total ? 'role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Loading your films"' : 'aria-hidden="true"'}>${total ? '0%' : '<i></i><i></i><i></i>'}</p>
      <p role="status">${esc(text)}</p>${total ? '<p class="soft left">&nbsp;</p><p class="soft now" aria-hidden="true">&nbsp;</p>' : ''}</div>
    <div class="found" aria-hidden="true"></div>
    ${total ? '<div class="line"><i></i></div>' : ''}</div>`;
}
let counter = 0;

// Answers arrive in batches, so the counter runs on at the speed measured so far, but never past the batch in hand.
function tally(order) {
  const total = order.length;
  const began = Date.now(), AT_ONCE = 80;
  let from = null, done = 0, shown = 0, last = began, speed = 7;
  const seen = new Set();
  const paint = () => {
    const el = app.querySelector('.count100');
    if (!el) return clearInterval(counter);
    const percent = Math.min(100, Math.floor((shown / total) * 100));
    el.textContent = `${percent}%`;
    el.setAttribute('aria-valuenow', percent);
    app.querySelector('.line i').style.width = `${(shown / total) * 100}%`;
    const film = order[Math.min(total - 1, done + (Math.floor((Date.now() - began) / 700) % Math.min(AT_ONCE, Math.max(1, total - done))))]; // one of those being looked up right now
    app.querySelector('.now').textContent = done >= total ? '' : film.title;
    const secs = (total - shown) / speed;
    app.querySelector('.left').textContent = done >= total ? 'Done' : `${num(shown)} of ${plural(total, 'film')}${done > from ? `, ${secs > 90 ? `about ${Math.round(secs / 60)} minutes left` : secs > 40 ? 'about a minute left' : 'less than a minute left'}` : ''}`;
  };
  counter = setInterval(() => {
    const now = Date.now(), dt = (now - last) / 1000;
    last = now;
    const limit = done + Math.min(AT_ONCE, total - done) * 0.97;
    shown = shown < done ? Math.min(done, shown + Math.max(speed * 3 * dt, (done - shown) * Math.min(1, dt * 4))) : shown + speed * dt * Math.max(0, Math.min(1, (limit - shown) / 30)); // slows near the edge of the batch rather than stopping
    paint();
  }, 60);
  return {
    update(now, details) {
      if (from === null) from = shown = now;
      done = now;
      if (done > from) speed = Math.max(1, (done - from) / ((Date.now() - began) / 1000));
      const row = app.querySelector('.found');
      if (!row) return;
      const fresh = Object.entries(details).filter(([key, f]) => f.poster && !seen.has(key)).slice(0, 14);
      for (const [key, f] of fresh) { seen.add(key); row.insertAdjacentHTML('beforeend', poster({ title: state.lib.films.get(key)?.title ?? '', poster: f.poster }).replace('loading="lazy"', '')); }
      while (row.children.length > 14) row.firstChild.remove();
      if (fresh.length) backdrop(fresh.at(-1)[1]);
    },
    async finish() {
      done = total;
      if (Date.now() - began > 400) { // already saved films load at once, with nothing to count
        for (let i = 0; i < 25 && shown < total && app.querySelector('.count100'); i++) await new Promise((r) => setTimeout(r, 60));
        shown = total; paint();
        await new Promise((r) => setTimeout(r, 450));
      }
      clearInterval(counter);
    },
  };
}

/* ---------- library ---------- */
function start(raw, key = null, keep = true) {
  const mine = ++run;
  const lib = buildLibrary(raw);
  if (!lib.films.size) return landing('There are no films in that account yet.');
  if (keep && (raw.source === 'export' || key)) try { localStorage.setItem('letterboxfree.library', JSON.stringify(raw)); } catch { /* too big to remember; still works */ }
  Object.assign(state, fresh(), { raw, lib, key });
  document.title = `${lib.name} on letterboxfree`;
  lookup(mine);
}

async function lookup(mine) {
  const total = state.lib.films.size;
  state.failed = false;
  loading(state.lib.name, 'Finding posters, cast and crew. This is only slow the first time.', total);
    // Favourites first, so their posters are the first to show up.
  const order = [...state.lib.films.values()].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.liked - a.liked || (b.year ?? 0) - (a.year ?? 0));
  const meter = tally(order);
  const result = await loadDetails(order, (done, _, partial) => { if (mine === run) meter.update(done, partial.details); });
  if (mine !== run) return;
  await meter.finish();
  if (mine !== run) return;
  Object.assign(state, result);
  render();
  if (state.key) offerInstall();
}

/* ---------- stats: a strip of tiles on the left, one screen per section ---------- */
const attr = (f) => esc(`${f.title}${f.rating ? `, ${f.rating} out of 5` : ''}`);
const url = (f) => `https://letterboxd.com/tmdb/${Number(f.tmdb)}`;
const tile = (f) => (f.tmdb ? `<a class="frame" href="${url(f)}" target="_blank" rel="noopener" aria-label="${attr(f)}" data-tip="${attr(f)}">${poster(f)}</a>` : `<span class="frame" role="img" aria-label="${attr(f)}" data-tip="${attr(f)}">${poster(f)}</span>`);
const film = (f, note) => {
  const body = `${poster(f)}<div style="max-width:100%"><strong>${esc(f.title)}</strong><small>${note}</small></div>`;
  return f.tmdb ? `<a class="film" href="${url(f)}" target="_blank" rel="noopener">${body}</a>` : `<div class="film">${body}</div>`;
};
const films = (list, note, across) => `<ul class="films" style="--c:${across}">${list.map((f) => `<li>${film(f, note(f))}</li>`).join('')}</ul>`;
const tipFor = (g) => esc(`${g.name}: ${plural(g.count, 'film')}${g.average ? `, average ${g.average.toFixed(2)}` : ''}. ${g.films.slice(0, 4).join(', ')}${g.films.length > 4 ? '…' : ''}`);
const valueOf = (g) => (state.by === 'best' ? g.average.toFixed(2) : num(g.count));
const nothing = () => `<p class="empty">${state.by === 'best' ? 'Not enough rated films to rank yet.' : 'Nothing on record for these films.'}</p>`;
const opens = (field, name) => `data-open="${field}" data-name="${esc(name)}"`;
const ranks = (field, list, value = valueOf, cls = '') => (list.length ? `<ol class="ranks ${cls}">${list.map((g) => `<li><button ${opens(field, g.name)} data-tip="${tipFor(g)}"><span>${esc(g.name)}</span><b>${value(g)}</b></button></li>`).join('')}</ol>` : nothing());
const tab = (key, value, on, label) => `<button data-${key}="${value}" aria-pressed="${on}">${label}</button>`;
const toggle = () => `<div class="tabs" role="group" aria-label="Rank by">${tab('by', 'most', state.by === 'most', 'Most watched')}${tab('by', 'best', state.by === 'best', 'Highest rated')}</div>`;
const title = (text, count, extra = '') => `<div class="head"><h1>${text}${count ? `<sup>[${num(count)}]</sup>` : ''}</h1>${extra}</div>`;
const box = (label, body) => `<div class="box"><h3>${label}</h3>${body}</div>`;
const decadeTicks = (list) => list.map(([d, v]) => [`${d}s`, v, list.length > 7 ? `’${String(d).slice(2)}` : `${d}s`]);
const CREW = { writers: 'Writers', cinematographers: 'Cinematography', composers: 'Music', editors: 'Editing', studios: 'Studios' };

// Names on record that differ from the map's, including countries that no longer exist.
const MAP_NAMES = {
  'United States': 'United States of America', 'Czech Republic': 'Czechia', Czechoslovakia: 'Czechia', 'Soviet Union': 'Russia', 'Russian Empire': 'Russia',
  'West Germany': 'Germany', 'East Germany': 'Germany', 'German Democratic Republic': 'Germany', 'Nazi Germany': 'Germany', 'Weimar Republic': 'Germany', 'German Reich': 'Germany',
  "People's Republic of China": 'China', 'Republic of Ireland': 'Ireland', 'Kingdom of Italy': 'Italy', 'Kingdom of the Netherlands': 'Netherlands', 'Kingdom of Denmark': 'Denmark',
  'Bosnia and Herzegovina': 'Bosnia and Herz.', 'North Macedonia': 'Macedonia', 'Dominican Republic': 'Dominican Rep.', 'State of Palestine': 'Palestine', Türkiye: 'Turkey',
  'Democratic Republic of the Congo': 'Dem. Rep. Congo', 'Ivory Coast': "Côte d'Ivoire", 'Dominion of India': 'India', 'British Raj': 'India', 'Empire of Japan': 'Japan', 'British Hong Kong': 'Hong Kong',
};
function map(countries) {
  const counts = {};
  for (const { name, count } of countries.most) { const key = MAP_NAMES[name] ?? name; counts[key] = (counts[key] ?? 0) + count; }
  const top = Math.log(Math.max(...Object.values(counts)) + 1);
  return `<svg class="map" viewBox="0 0 1000 460" role="img" aria-label="World map of where your films were made. The same numbers are in the countries list.">${Object.entries(WORLD).map(([name, d]) => {
    const n = counts[name];
    return `<path d="${d}"${n ? ` class="hit" ${opens('map', name)} style="--a:${Math.round(18 + (Math.log(n + 1) / top) * 82)}%" data-tip="${esc(`${name}: ${plural(n, 'film')}`)}"` : ''}/>`;
  }).join('')}</svg>`;
}

// Winners on record at Wikidata, December 2026. Some prizes have older winners it doesn't list.
const PRIZES = [['Q102427', 'Best Picture, Academy Awards', 98], ['Q179808', 'Palme d’Or, Cannes', 84], ['Q209459', 'Golden Lion, Venice', 68], ['Q154590', 'Golden Bear, Berlin', 90],
  ['Q105304', 'Best International Feature, Academy Awards', 71], ['Q106800', 'Best Animated Feature, Academy Awards', 25], ['Q139184', 'Best Film, BAFTA', 50], ['Q1435633', 'Best Feature Film, National Film Awards', 62], ['Q1414525', 'Best Film, Filmfare Awards', 64]];

const crowd = (title, c) => {
  if (!c.known) return '';
  const parts = [['women', c.women], ['men', c.men], ['other genders', c.others]].filter(([, n]) => n);
  return `<div><h3>${title}</h3><div class="share" role="img" aria-label="${parts.map(([k, n]) => `${num(n)} ${k}`).join(', ')}">${parts.map(([k, n]) => `<i style="--n:${n}" data-tip="${esc(`${num(n)} ${k}, ${Math.round((n / c.known) * 100)}%`)}"></i>`).join('')}</div><p class="sub">${parts.map(([k, n]) => `${num(n)} ${k}`).join(', ')}</p></div>`;
};

const shotRow = (field, g) => `<div><div class="four">${g.shots.map(tile).join('')}</div>${g.count > g.shots.length ? `<button class="link more" ${opens(field, g.name)}>See all ${num(g.count)} films</button>` : ''}</div>`;
function person(field, g) {
  const photo = state.people[g.name]?.photo;
  return `<div class="face ${photo ? '' : 'dim'}" aria-hidden="true">${photo ? portrait(g.name, state.people[g.name]) + portrait(g.name, state.people[g.name], 960) : g.shots[0] ? poster(g.shots[0]) : ''}</div>
    <div class="person" aria-live="polite"><p class="k">${plural(g.count, 'film')}${g.average ? `, ${g.average.toFixed(2)} average` : ''}</p><p class="big">${esc(g.name)}</p>${shotRow(field, g)}</div>`;
}
function cast(s, field, name) {
  const list = s[field][state.by].slice(0, 9);
  return `<div class="view who">${title(name, s[field].total, toggle())}${list.length ? `<div class="swap" style="display:contents">${person(field, list[0])}</div>
    <div class="heads" role="group" aria-label="${name}">${list.map((g, i) => `<button data-person="${i}" data-field="${field}" class="${i ? '' : 'on'}" aria-label="${esc(g.name)}" data-tip="${esc(g.name)}: ${valueOf(g)}">${portrait(g.name, state.people[g.name])}</button>`).join('')}</div>` : nothing()}</div>`;
}

// Each view returns one screen. `needs` says when it has something to show; `tile` picks the picture for the strip.
const VIEWS = {
  overview: { label: 'Overview', needs: () => true, tile: (s) => s.top, draw(s) {
    const { lib, scope } = state;
    const feed = lib.source === 'feed';
    const facts = [['Hours', s.minutes && num(s.minutes / 60)], ['Directors', s.directors.total && num(s.directors.total)], ['Countries', s.countries.total && num(s.countries.total)], ['Average', s.averageRating?.toFixed(2)], ['Liked', s.liked && num(s.liked)], ['Rewatches', s.rewatches && num(s.rewatches)]].filter((f) => f[1]);
    return `<div class="view over"><div class="lead"><p class="k">${esc(lib.name)}, ${feed ? 'lately' : scope ?? 'all time'}</p>
      <h1>${plural(s.films, 'film')}</h1>
      <dl class="stats">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      ${state.failed ? '<p style="margin-top:20px">Some film details didn’t load, so a few numbers are low. <button class="link" data-act="retry">Try again</button></p>'
        : feed ? `<p style="margin-top:20px">Only the ${plural(lib.entries.length, 'latest entry', 'latest entries')} from the public feed. <button class="link" data-act="home">Get my full history</button></p>` : ''}
      ${state.raw.gap ? '<p style="margin-top:20px">You’ve logged a lot lately, so some films may be missing. Click Get my stats on a computer to catch up.</p>' : ''}
      ${PHONE && !INSTALLED ? `<p style="margin-top:20px"><button class="btn quiet" data-act="phone">${state.key ? 'Install the app' : 'Keep this on my phone'}</button></p>` : ''}</div>
      ${s.top.length ? `<div class="card"><h3>Highest rated</h3><div class="strip">${s.top.map(tile).join('')}</div></div>` : ''}
      <div class="links"><button class="btn quiet" data-act="home">Change account</button><button class="btn quiet" data-view="about">About</button></div></div>`;
  } },
  diary: { label: 'Diary', needs: () => true, tile: (s) => [s.last, s.first], draw(s) {
    const { scope } = state, feed = state.lib.source === 'feed', ages = s.timeline.length;
    if (!s.weekdays.some(Boolean)) return `<div class="view">${title('Diary')}<p class="empty">No diary dates here. Films marked as watched without a diary entry don’t have one.</p></div>`;
    const timeline = scope
      ? columns(s.weeks.map(([d, v], i, all) => [`Week of ${niceDate(d, false)}`, v, i === 0 || d.slice(5, 7) !== all[i - 1][0].slice(5, 7) ? MONTHS[Number(d.slice(5, 7)) - 1].slice(0, 3) : '']), 'watch')
      : ages <= 4 ? columns(s.monthly.map(([y, m, v], i) => [`${MONTHS[m]} ${y}`, v, m === 0 || i === 0 ? String(y) : '']), 'watch')
      : columns(s.timeline.map(([y, v], i) => [String(y), v, ages > 10 && (ages - 1 - i) % Math.ceil(ages / 8) ? '' : String(y)]), 'watch');
    const week = box('Days of the week', columns(s.weekdays.map((v, i) => [DAYS[i], v, DAYS[i].slice(0, 3)]), 'watch'));
    return `<div class="view">${title('Diary', s.watches)}<div class="rows">
      ${feed ? week : box(scope ? 'Films per week' : ages <= 4 ? 'Films per month' : 'Films per year', timeline)}
      <div class="g3">${feed ? '' : week}
        <ul class="notes">
          ${!feed && s.streak.weeks > 1 ? `<li><b>${plural(s.streak.weeks, 'week')}</b><span class="soft">without missing one</span></li>` : ''}
          ${!feed && s.streak.days > 1 ? `<li><b>${plural(s.streak.days, 'day')}</b><span class="soft">in a row</span></li>` : ''}
          ${s.busiestDay ? `<li><b>${num(s.busiestDay.titles.length)} in a day</b><span class="soft">${niceDate(s.busiestDay.date)}</span></li>` : ''}
        </ul>
        ${box(scope ? 'First and last' : 'First and latest', films([s.first, s.last], (f) => niceDate(f.date), 2))}
      </div></div></div>`;
  } },
  ratings: { label: 'Ratings', needs: (s) => s.ratedCount, tile: (s) => s.top, draw: (s) => `<div class="view">${title('Ratings', s.ratedCount)}<div class="g2 even">
      <div class="box" style="justify-content:center"><div class="num">${s.averageRating.toFixed(2)}</div><p class="soft" style="margin-top:20px">your average</p></div>
      ${box('Ratings given', columns(s.histogram.map(([v, n]) => [`${v} stars`, n, v % 1 ? '' : v]), 'film'))}
      ${box('Your highest-rated decades', s.decades.length ? `<div class="decades">${s.decades.slice(0, 3).map((d) => `<div class="decade"><div><p>${d.name}</p><small>${d.average.toFixed(2)} average</small></div><ul>${d.films.map((f) => `<li data-tip="${attr(f)}">${poster(f)}</li>`).join('')}</ul></div>`).join('')}</div>` : '<p class="empty">Rate a few more films to see this.</p>')}
      ${box('Films by release decade', columns(decadeTicks(s.releases), 'film'))}</div></div>` },
  genres: { label: 'Genres', needs: (s) => s.genres.total, tile: (s) => s.genres.most.flatMap((g) => g.shots), draw(s) {
    const list = s.genres[state.by].slice(0, 8);
    const themes = state.by === 'best' ? s.themes.best : s.themes.most.filter((t) => t.count > 1);
    return `<div class="view">${title('Genres', s.genres.total, toggle())}${list.length ? `<div class="g2"><div class="genres">${list.map((g, i) => `<button data-genre="${i}" aria-pressed="${!i}">${esc(g.name)}<sup>[${valueOf(g)}]</sup></button>`).join('')}</div>
      <div class="gside"><div class="swap">${shotRow('genres', list[0])}</div><div class="g2">${box('Themes', themes.length ? ranks('themes', themes.slice(0, 7)) : nothing())}${box('Languages', ranks('languages', s.languages[state.by].slice(0, 7)))}</div></div></div>` : nothing()}</div>`;
  } },
  countries: { label: 'Countries', needs: (s) => s.countries.total, tile: (s) => s.countries.most.slice(2).flatMap((g) => g.shots), draw: (s) => `<div class="view">${title('Countries', s.countries.total)}<div class="g2 land">${map(s.countries)}<div class="box">${ranks('countries', s.countries.most, (g) => num(g.count), 'long')}</div></div></div>` },
  cast: { label: 'Cast', needs: (s) => s.cast.total, face: 'cast', draw: (s) => cast(s, 'cast', 'Cast') },
  directors: { label: 'Directors', needs: (s) => s.directors.total, face: 'directors', draw: (s) => cast(s, 'directors', 'Directors') },
  crew: { label: 'Crew', needs: (s) => s.directors.total, face: 'cinematographers', draw: (s) => `<div class="view">${title('Crew')}<div class="rows even">
      <div class="g3 born">
        ${s.byWomen.of ? `<div class="box" style="justify-content:center"><div class="num">${Math.round((s.byWomen.films / s.byWomen.of) * 100)}%</div><p class="soft" style="margin-top:18px">of your films had a woman directing</p></div>
        <div class="box" style="justify-content:center;gap:26px">${crowd('Directors', s.directorCrowd)}${crowd('Actors', s.castCrowd)}</div>` : '<div></div><div></div>'}
        ${s.generations.length > 1 ? box('When your directors were born', columns(decadeTicks(s.generations), 'director')) : ''}</div>
      <div class="crew">${Object.entries(CREW).map(([k, label]) => box(label, ranks(k, s[k].most.slice(0, 7), (g) => num(g.count)))).join('')}</div></div></div>` },
  records: { label: 'Records', needs: (s) => s.longest || s.mostRewatched.length || Object.keys(s.awards).length, tile: (s) => [s.longest, ...s.mostRewatched], draw(s) {
    const won = PRIZES.filter(([id]) => s.awards[id]);
    const extremes = [...s.mostRewatched.slice(0, 4).map((f) => [f, `${f.plays} times`]), ...(s.shortest ? [[s.longest, `Longest, ${duration(s.longest.runtime)}`], [s.shortest, `Shortest, ${duration(s.shortest.runtime)}`]] : [])];
    return `<div class="view">${title('Records')}<div class="g2">
      <div class="box"><h3>Prizewinners you’ve seen</h3>${won.length ? `<ul class="prizes">${won.map(([id, name, total]) => `<li><button ${opens('awards', id)}><b>${s.awards[id].length}</b> <span class="soft">of ${total}</span><div>${name}</div></button></li>`).join('')}</ul>` : '<p class="empty">None on record yet.</p>'}</div>
      ${extremes.length ? box(s.mostRewatched.length ? 'Most rewatched, longest and shortest' : 'Longest and shortest', films(extremes.map(([f, note]) => ({ ...f, note })), (f) => f.note, 3)) : ''}</div></div>`;
  } },
  critics: { label: 'Critics', needs: (s) => s.higher.length || s.lower.length, tile: (s) => [...s.higher, ...s.lower], draw(s) {
    const who = state.source === 'tmdb' ? 'TMDB' : 'critics';
    const note = (f) => `You ${f.rating}, ${who} ${f.average.toFixed(1)}`;
    return `<div class="view">${title(`You vs ${state.source === 'tmdb' ? 'the crowd' : 'the critics'}`)}<div class="rows even">
      ${box('You liked these more', s.higher.length ? films(s.higher, note, 6) : '<p class="empty">None yet.</p>')}${box('And these less', s.lower.length ? films(s.lower, note, 6) : '<p class="empty">None yet.</p>')}</div></div>`;
  } },
  about: { label: 'About', hidden: true, needs: () => true, draw(s) {
    return `<div class="view">${title('About')}<div class="about">
      ${s.matched < s.films ? `<p>Details found for ${num(s.matched)} of ${plural(s.films, 'film')}. The rest count towards totals only.</p>` : ''}
      <p>Film data and portraits come from Wikidata and Wikimedia Commons. ${state.source === 'tmdb' ? 'Posters come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.' : 'Posters come from Wikipedia and belong to their owners. Critics’ averages come from Wikidata and are mostly from Rotten Tomatoes.'}</p>
      <p>Gender and birth years are as recorded on Wikidata, and may be missing or wrong. Prize totals are the winners it lists, so some older ones are missing.</p>
      <p>letterboxfree isn’t affiliated with Letterboxd. ${state.key ? 'Your history is saved online for your private link, and new public diary entries are added to it.' : 'Your history stays in this browser.'}</p>
      <p>${CREDIT}. <a href="/privacy.html">Privacy</a></p>
      ${state.lib.source === 'feed' && !state.key ? '' : `<p><button class="link" data-act="forget">${state.key ? 'Delete my data' : 'Remove my data from this browser'}</button></p>`}</div></div>`;
  } },
};

// The blurred picture behind the overview and genres; the other sections stay black.
function backdrop(f) {
  const back = app.querySelector('.back');
  if (!f?.poster) { back.innerHTML = ''; return; }
  if (back.lastElementChild?.getAttribute('src') === f.poster) return;
  back.insertAdjacentHTML('beforeend', poster(f).match(/<img[^>]*>/)?.[0] ?? '');
  while (back.children.length > 2) back.firstChild.remove();
}

// Every name and number that counts films opens the full list of them, over the section it came from.
function listOf(field, name) {
  const { s } = state;
  if (field === 'awards') return [PRIZES.find(([id]) => id === name)[1], s.awards[name] ?? []];
  if (field !== 'map') return [name, s[field].most.find((g) => g.name === name)?.all ?? []];
  // One place on the map can stand for several names on record, so drop repeats.
  const found = new Map(s.countries.most.filter((g) => (MAP_NAMES[g.name] ?? g.name) === name).flatMap((g) => g.all).map((f) => [`${f.title}|${f.year}`, f]));
  return [name, [...found.values()].sort((a, b) => b.rating - a.rating)];
}
let opener = null;
function openList(field, name) {
  const [label, list] = listOf(field, name);
  if (!list.length) return;
  closeList();
  state.open = [field, name];
  const { scope } = state;
  app.querySelector('.stage').inert = true;
  app.querySelector('.stage').insertAdjacentHTML('afterend', `<section class="sheet" aria-label="${esc(label)}"><div class="view">
    ${title(esc(label), list.length, '<button class="btn" data-act="close">Back</button>')}
    <div class="box"><h3>${plural(list.length, 'film')}${scope ? ` in ${scope}` : ''}, highest rated first</h3><ul class="all">${list.map((f) => `<li>${film(f, [f.year, stars(f.rating), f.plays > 1 && `×${f.plays}`].filter(Boolean).join(' · '))}</li>`).join('')}</ul></div></div></section>`);
  app.querySelector('.sheet .btn').focus({ focusVisible: false });
}
function closeList() {
  state.open = null;
  app.querySelector('.sheet')?.remove();
  const stage = app.querySelector('.stage');
  if (stage) stage.inert = false;
}

function show(view) {
  closeList();
  state.view = view;
  const { s } = state, v = VIEWS[view];
  app.querySelectorAll('.rail button').forEach((b) => { const on = b.dataset.view === view; b.classList.toggle('on', on); if (on) { b.setAttribute('aria-current', 'page'); b.scrollIntoView({ block: 'nearest', inline: 'center' }); } else b.removeAttribute('aria-current'); });
  const stage = app.querySelector('.stage');
  stage.innerHTML = v.needs(s) ? v.draw(s) : `<div class="view">${title(v.label)}<p class="empty">Nothing on record for these films.</p></div>`;
  stage.scrollTop = 0;
  backdrop(view === 'overview' ? s.top.find((f) => f.poster) : view === 'genres' ? s.genres[state.by][0]?.shots[0] : null);
}

function render() {
  const { lib, scope, details } = state;
  const s = state.s = computeStats(lib, details, scope, state.people);
  const feed = lib.source === 'feed';
  const years = yearsIn(lib);
  const logged = (y) => lib.entries.filter((e) => e.date?.startsWith(String(y))).length;
  const wrappedYear = scope ?? years.find((y) => logged(y) >= WRAPPED_MIN);
  const canWrap = wrappedYear && logged(wrappedYear) >= WRAPPED_MIN;
  const used = new Set();
  const picture = (v) => {
    if (v.face) { const g = s[v.face].most.find((x) => state.people[x.name]?.photo && !used.has(x.name)); if (g) { used.add(g.name); return portrait(g.name, state.people[g.name]); } }
    const list = (v.tile?.(s) ?? s.top).filter((f) => f?.poster);
    const f = list.find((x) => !used.has(x.title)) ?? list[0];
    if (f) used.add(f.title);
    return poster(f ?? { title: '' });
  };
  app.innerHTML = `<div class="shell">
    <header class="top"><button class="brand" data-view="overview">letterboxfree</button>
      ${feed ? '' : `<nav class="tabs" aria-label="Period">${[null, ...years].map((y) => tab('scope', y ?? '', y === scope, y ?? 'All time')).join('')}</nav>`}
      <div class="end"><button data-view="about">About</button><button data-act="home">Change</button>${PHONE ? '' : '<button data-act="phone">Use on my phone</button>'}${canWrap ? `<button class="btn" data-act="wrapped" data-year="${wrappedYear}"><span class="yr">${feed ? 'Your' : wrappedYear} </span>Wrapped</button>` : ''}</div></header>
    <nav class="rail" aria-label="Sections">${Object.entries(VIEWS).filter(([, v]) => !v.hidden && v.needs(s)).map(([k, v]) => `<button data-view="${k}">${picture(v)}<b>${v.label}</b></button>`).join('')}</nav>
    <div class="stage"></div><div class="back" aria-hidden="true"></div></div>`;
  show(state.view);
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('button, [data-open]');
  if (!b || !state.lib) return;
  hideTip();
  const d = b.dataset;
  if (d.scope !== undefined) {
    state.scope = d.scope ? Number(d.scope) : null;
    const left = app.querySelector('.top .tabs').scrollLeft;
    const open = state.open;
    render();
    if (open) openList(...open);
    app.querySelector('.top .tabs').scrollLeft = left;
    app.querySelector(`[data-scope="${d.scope}"]`).focus({ focusVisible: false });
  } else if (d.view) show(d.view);
  else if (d.by) { state.by = d.by; show(state.view); app.querySelector(`[data-by=${d.by}]`)?.focus({ focusVisible: false }); }
  else if (d.open) { opener = b; openList(d.open, d.name); }
  else if (d.genre) { preview(b); opener = b; openList('genres', state.s.genres[state.by][d.genre].name); }
  else if (d.person) preview(b);
  else if (d.act === 'close') { closeList(); opener?.focus({ focusVisible: false }); }
  else if (d.act === 'home') { history.replaceState(null, '', location.pathname); landing(); }
  else if (d.act === 'retry') lookup(++run);
  else if (d.act === 'forget') forgetMe();
  else if (d.act === 'phone') openPhone();
  else if (d.act === 'wrapped') {
    const year = Number(d.year);
    openWrapped({ name: state.lib.name, year, partial: state.lib.source === 'feed', people: state.people, map, stats: computeStats(state.lib, state.details, year, state.people) });
  }
});

// Pointing at a genre, or clicking a face, swaps what's beside it.
function preview(b) {
  const { person: p, genre, field } = b.dataset;
  if (genre) {
    if (b.getAttribute('aria-pressed') === 'true') return;
    app.querySelectorAll('[data-genre]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    const g = state.s.genres[state.by][genre];
    app.querySelector('.swap').innerHTML = shotRow('genres', g);
    backdrop(g.shots[0]);
  } else {
    app.querySelectorAll('[data-person]').forEach((x) => x.classList.toggle('on', x === b));
    app.querySelector('.swap').innerHTML = person(field, state.s[field][state.by][p]);
  }
}
app.addEventListener('pointerover', (e) => { const b = e.target.closest('[data-genre]'); if (b && e.pointerType === 'mouse') preview(b); });

// Up and down arrows move through the sections.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.open) { closeList(); opener?.focus(); }
  if (state.open || !['ArrowUp', 'ArrowDown'].includes(e.key) || e.target.matches('input') || document.querySelector('dialog[open]')) return;
  const keys = [...app.querySelectorAll('.rail [data-view]')].map((b) => b.dataset.view);
  const next = keys[keys.indexOf(state.view) + (e.key === 'ArrowDown' ? 1 : -1)];
  if (next) { e.preventDefault(); show(next); }
});

/* ---------- on the phone ---------- */
const phone = document.querySelector('#phone');
let installPrompt = null, updated = null, checkedAt = 0;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (phone.open) openPhone(); // swap the written steps for the button
});
addEventListener('appinstalled', () => { localStorage.setItem(ASKED, '1'); if (phone.open) phone.close(); });

// Browsers won't let a page install itself, so once per phone, ask as soon as the stats are up.
const ASKED = 'letterboxfree.asked';
async function offerInstall() {
  if (!PHONE || INSTALLED || localStorage.getItem(ASKED)) return;
  for (let i = 0; i < 10 && !installPrompt; i++) await new Promise((r) => setTimeout(r, 200)); // the browser's offer comes a moment after loading
  if (!state.key || document.querySelector('dialog[open]') || !app.querySelector('.stats')) return;
  localStorage.setItem(ASKED, '1');
  openPhone();
}

async function keepOnline(raw, key) {
  const saved = await cloud.push(raw, key);
  cloud.remember(saved.key, (raw.user ?? '').toLowerCase());
  updated = saved.updated;
  checkedAt = Date.now();
  return saved.key;
}

function openPhone(error = '') {
  const { key } = state;
  const x = '<button class="x" data-do="close" aria-label="Close">Close</button>';
  const add = installPrompt ? '<button class="btn" data-do="install">Install</button>'
    : `<ol class="how">${IOS ? '<li>In Safari, tap <b>Share</b></li><li>Tap <b>Add to Home Screen</b></li>' : '<li>Open your browser’s menu</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b></li>'}</ol>`;
  phone.innerHTML = `${x}${!key ? `<h2>${PHONE ? 'Keep it here' : 'Take it with you'}</h2>
      <p>This saves your film history online, so your phone can open it even when your computer is off. New films from your public Letterboxd diary are added by themselves.</p>
      <p class="soft">Only people with your private link can see it. Delete it any time from About.</p>
      ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
      <button class="btn" data-do="save">${PHONE ? 'Save' : 'Save and show the code'}</button>`
    : PHONE ? `<img class="appicon" src="/icon-192.png" alt=""><h2>Install the app</h2><p>Opens full screen from your home screen, with your new films already added.</p>${add}<button class="btn quiet" data-do="close">Not now</button>`
    : `<h2>Scan with your phone</h2>${qrSvg(cloud.linkFor(key))}
      <p>Your stats open there. Then add them to your home screen; the page shows you how.</p>
      <p class="soft">Anyone with this code can see and delete your saved stats, so keep it to yourself. <button class="link" data-do="copy">Copy the link instead</button></p>`}`;
  if (!phone.open) phone.showModal();
}
phone.onclick = async (e) => {
  if (e.target === phone) return phone.close();
  const button = e.target.closest('[data-do]'), what = button?.dataset.do;
  if (what === 'close') phone.close();
  else if (what === 'copy') { try { await navigator.clipboard.writeText(cloud.linkFor(state.key)); button.textContent = 'Copied'; } catch { button.textContent = 'Couldn’t copy'; } }
  else if (what === 'install') { const prompt = installPrompt; installPrompt = null; phone.close(); prompt?.prompt(); }
  else if (what === 'save') {
    button.disabled = true;
    button.textContent = 'Saving…';
    const { raw } = state, saved = cloud.mine();
    try {
      const key = await keepOnline(raw, saved?.user === (raw.user ?? '').toLowerCase() ? saved.key : null);
      if (state.raw !== raw) return;
      state.key = key;
      try { localStorage.setItem('letterboxfree.library', JSON.stringify(raw)); } catch { /* too big to keep a copy here */ }
      holdLink(key);
      render();
      if (phone.open) openPhone();
    } catch (err) { if (phone.open) openPhone(err.message); }
  }
};

// An iPhone home screen icon opens the exact address it was made from and shares nothing with Safari, so the key stays in it.
// Everywhere else the browser remembers the key and the address stays clean.
function holdLink(key) {
  history.replaceState(null, '', IOS ? `/#my=${key}` : '/');
  if (IOS) document.querySelector('link[rel=canonical]')?.remove();
}
if (!IOS) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: '/manifest.json' }));

async function fromCloud(key, local) {
  const mine = ++run;
  loading('Your films', 'Checking Letterboxd for new ones.');
  try {
    const saved = await cloud.pull(key);
    if (mine !== run) return;
    // A link opened on a phone becomes that phone's own. It never replaces one that's already there.
    if (PHONE && !cloud.mine()) cloud.remember(key, saved.library.user);
    const own = cloud.mine()?.key === key;
    if (own) holdLink(key);
    updated = saved.updated;
    checkedAt = Date.now();
    start(saved.library, key, own);
  } catch (e) {
    if (mine !== run) return;
    if (e.status === 404) { // deleted, perhaps from another device: drop this device's copy too
      if (cloud.mine()?.key === key) { cloud.forget(); localStorage.removeItem('letterboxfree.library'); }
      history.replaceState(null, '', '/');
      return landing(e.message);
    }
    if (local) start(local, key); else landing(e.message);
  }
}

// Coming back to an app left open: look for new films, quietly.
document.addEventListener('visibilitychange', async () => {
  const { key, raw } = state;
  if (document.visibilityState !== 'visible' || !key || !app.querySelector('.stats') || Date.now() - checkedAt < 300000) return;
  checkedAt = Date.now();
  try {
    const saved = await cloud.pull(key);
    if (saved.updated === updated || state.raw !== raw || document.querySelector('dialog[open]')) return;
    updated = saved.updated;
    start(saved.library, key, cloud.mine()?.key === key);
  } catch { /* offline: what's on screen still stands */ }
});

async function forgetMe() {
  const { key } = state;
  if (key) {
    if (!confirm('Delete your saved film history? It goes from your phone and computer. Your Letterboxd account isn’t touched.')) return;
    try { await cloud.erase(key); } catch (e) { return alert(e.message); }
    if (cloud.mine()?.key === key) cloud.forget();
  }
  localStorage.removeItem('letterboxfree.library');
  history.replaceState(null, '', '/');
  forgetDetails();
  landing();
}

/* ---------- tooltips ---------- */
const tip = document.querySelector('#tip');
const showTip = (el, x, y) => {
  tip.textContent = el.dataset.tip;
  if (!tip.matches(':popover-open')) tip.showPopover(); // a popover, so it also shows above the Wrapped dialog
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(x - width / 2, innerWidth - width - 8))}px`;
  tip.style.top = `${y - height - 14 < 8 ? y + 18 : y - height - 14}px`;
};
function hideTip() { if (tip.matches(':popover-open')) tip.hidePopover(); }
for (const type of ['pointermove', 'pointerdown']) document.addEventListener(type, (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el, e.clientX, e.clientY); else hideTip(); });
document.addEventListener('focusin', (e) => {
  if (!e.target.matches('[data-tip]')) return hideTip();
  const r = e.target.getBoundingClientRect(); showTip(e.target, r.left + r.width / 2, r.top + 10);
});

/* ---------- boot ---------- */
const user = new URLSearchParams(location.search).get('user');
let saved = null;
try { saved = JSON.parse(localStorage.getItem('letterboxfree.library')); } catch { /* ignore a corrupt save */ }
const link = cloud.keyInLink(), own = cloud.mine();
if (hasExtension() && sessionStorage.getItem(WANTED)) fromExtension();
else if (link) fromCloud(link, own?.key === link ? saved : null);
else if (user) fromUser(user);
else if (own) fromCloud(own.key, saved);
else if (saved) start(saved);
else landing();
