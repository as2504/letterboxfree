import { columns, DAYS, esc, loadImage, MONTHS, niceDate, num, plural, portrait, poster, stars } from './ui.js';

export const WRAPPED_MIN = 5;
const dialog = document.querySelector('#wrapped');
const peak = (xs) => xs.indexOf(Math.max(...xs));
const list = (rows) => `<ol>${rows.map(([a, b]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`).join('')}</ol>`;
const count = (group, n = 4) => list(group.most.slice(0, n).map((g) => [g.name, g.count]));

// Each slide is a picture and some words. Pictures always relate to the words beside them.
function slides({ name, year, partial, people, map, stats: s }) {
  const when = partial ? 'lately' : `in ${year}`;
  const out = [];
  const add = (art, words) => out.push([art, words]);
  const shots = s.top.filter((f) => f.poster);
  const few = (list) => { const has = list.filter((f) => f?.poster).slice(0, 3); return has.length ? `<div class="art few">${has.map(poster).join('')}</div>` : ''; };
  const face = (g) => (people[g.name]?.photo ? `<div class="art one">${portrait(g.name, people[g.name], 960)}</div>` : few(g.shots));
  const [c, r] = shots.length >= 12 ? [4, 3] : shots.length >= 6 ? [3, 2] : [0, 0];
  add(c ? `<div class="art grid" style="--c:${c};--r:${r}">${shots.slice(0, c * r).map(poster).join('')}</div>` : few(shots),
    `<h2>${partial ? `${esc(name)}, <em>lately</em>` : `${esc(name)}’s <em>${year}</em>`}</h2><div class="figure">${num(s.watches)}</div><p>${s.watches === 1 ? 'watch' : 'watches'} logged${s.rewatches ? `, ${num(s.rewatches)} of them rewatches` : ''}.</p>`);
  if (s.minutes) add(few([s.longest]), `<h2>That’s this <em>many hours</em></h2><div class="figure">${num(s.minutes / 60)}</div><p>${s.minutes >= 2880 ? `Or ${(s.minutes / 1440).toFixed(1)} days without leaving your seat.` : 'Not counting the trailers.'}${s.longest ? ` The longest sit was ${esc(s.longest.title)}.` : ''}</p>`);
  if (!partial) {
    const m = peak(s.months);
    add(few(s.monthFilms), `<h2><em>${MONTHS[m]}</em> was your busiest month</h2><p>${plural(s.months[m], 'watch', 'watches')} in one month.</p>${columns(s.months.map((v, i) => [MONTHS[i], v, MONTHS[i][0]]), 'watch', true)}`);
  }
  const d = peak(s.weekdays);
  add(few(s.busiestDay?.films ?? []), `<h2><em>${DAYS[d]}</em> is film night</h2><p>${plural(s.weekdays[d], 'watch', 'watches')} on ${DAYS[d]}s${s.busiestDay ? `. Your biggest day was ${niceDate(s.busiestDay.date)}, with ${num(s.busiestDay.titles.length)}` : ''}.</p>${columns(s.weekdays.map((v, i) => [DAYS[i], v, DAYS[i].slice(0, 3)]), 'watch', true)}`);
  const [genre, dir, star] = [s.genres.most[0], s.directors.most[0], s.cast.most[0]];
  if (genre) add(few(genre.shots), `<h2><em>${esc(genre.name)}</em> came first</h2><p>Your genres ${when}, by films.</p>${count(s.genres, 5)}`);
  if (dir?.count > 1) add(face(dir), `<h2>${dir.count > 2 ? `You kept going back to <em>${esc(dir.name)}</em>` : `<em>${esc(dir.name)}</em> led your directors`}</h2>${count(s.directors, 3)}`);
  if (star?.count > 1) add(face(star), `<h2><em>${esc(star.name)}</em> ${star.count > 2 ? 'was everywhere' : 'led your cast'}</h2>${count(s.cast, 3)}`);
  if (s.countries.total > 1) add(`<div class="art world">${map(s.countries)}</div>`, `<h2>Your films came from <em>${num(s.countries.total)} countries</em></h2>${count(s.countries, 4)}`);
  if (s.top.length) add(few(shots), `<h2>The ones <em>you loved</em></h2>${list(s.top.slice(0, 3).map((f) => [f.title, stars(f.rating)]))}`);
  if (!partial && s.streak.weeks > 2) add('', `<h2>You didn’t miss <em>a week for</em></h2><div class="figure">${num(s.streak.weeks)}</div><p>weeks in a row.</p>`);
  return out.map(([art, words]) => `<div class="slide ${art ? '' : 'plain'}" aria-live="polite">${art}<div class="words">${words}</div></div>`);
}

async function drawCard({ name, year, partial, stats: s }) {
  const picks = s.top.slice(0, s.top.length >= 8 ? 8 : s.top.length >= 4 ? 4 : 0);
  const [, ...posters] = await Promise.all([
    Promise.all(['800 80px "Libre Franklin"', '600 40px "Libre Franklin"'].map((f) => document.fonts.load(f))).catch(() => {}),
    ...picks.map((f) => loadImage(f.art)), // Letterboxd's images can't be drawn to a canvas; these can
  ]);
  const c = Object.assign(document.createElement('canvas'), { width: 1080, height: 1920 });
  c.setAttribute('role', 'img');
  c.setAttribute('aria-label', `Summary card: ${s.watches} watches, ${Math.round(s.minutes / 60)} hours`);
  const g = c.getContext('2d');
  const display = (px) => `800 ${px}px "Libre Franklin", Arial, sans-serif`;
  const small = '600 30px "Libre Franklin", Arial, sans-serif';
  const tight = (px) => { g.letterSpacing = `${-px * 0.045}px`; };
  const text = (t, x, y, font, width = 936, align = 'left') => {
    g.font = font; g.textAlign = align; g.letterSpacing = font === small ? '0px' : '-2px';
    let str = String(t);
    if (g.measureText(str).width > width) { while (str && g.measureText(`${str}…`).width > width) str = str.slice(0, -1); str = `${str.trimEnd()}…`; }
    g.fillText(str, x, y);
  };
  // Numbers and names shrink to fit; a truncated number would be wrong.
  const fit = (t, x, y, px, width) => {
    for (g.font = display(px), tight(px); g.measureText(t).width > width && px > 40; g.font = display(px), tight(px)) px -= 4;
    g.textAlign = 'left'; g.fillText(t, x, y);
  };
  g.fillStyle = '#000'; g.fillRect(0, 0, 1080, 1920);
  // The highest-rated films, best first, each with its rating. One without a usable poster gets its title instead.
  const edge = 40, gap = 10, cell = (1080 - edge * 2 - gap * 3) / 4, tall = cell * 1.5, step = tall + 58;
  g.fillStyle = '#fff';
  if (picks.length) text('HIGHEST RATED', edge, edge + 26, small);
  picks.forEach((film, i) => {
    const img = posters[i], x = edge + (i % 4) * (cell + gap), y = edge + 50 + Math.floor(i / 4) * step;
    if (img) {
      const scale = Math.max(cell / img.width, tall / img.height), w = cell / scale, hh = tall / scale;
      g.drawImage(img, (img.width - w) / 2, (img.height - hh) / 2, w, hh, x, y, cell, tall);
    } else {
      g.fillStyle = '#222'; g.fillRect(x, y, cell, tall); g.fillStyle = '#fff';
      const lines = [''];
      for (const word of film.title.toUpperCase().split(' ')) { g.font = small; if (lines.at(-1) && g.measureText(`${lines.at(-1)} ${word}`).width > cell - 32) lines.push(''); lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim(); }
      lines.slice(0, 8).forEach((line, n) => text(line, x + 16, y + 46 + n * 36, small, cell - 32));
    }
    text(stars(film.rating), x, y + tall + 36, small, cell);
  });
  const wide = 1080 - edge * 2;
  const big = s.watches > 999 || s.minutes >= 59970 ? 168 : 220;
  let y = edge + 50 + Math.ceil(picks.length / 4) * step + 104;
  fit((partial ? `${name}, lately` : `${name}’s ${year}`).toUpperCase(), edge - 4, y, 112, wide);
  y += 230;
  fit(num(s.watches), edge - 8, y, big, 470); text('WATCHES', edge, y + 54, small);
  if (s.minutes) { fit(num(s.minutes / 60), 545, y, big, 470); text('HOURS', 553, y + 54, small); }
  y += 160;
  const facts = [['Genre', s.genres.most[0]?.name], ['Director', s.directors.most[0]?.count > 1 && s.directors.most[0].name], ['Star', s.cast.most[0]?.count > 1 && s.cast.most[0].name], ['Favourite', s.top[0]?.title]].filter((f) => f[1]);
  for (const [label, value] of facts) {
    g.fillStyle = '#333'; g.fillRect(edge, y - 56, wide, 2); g.fillStyle = '#fff';
    text(label.toUpperCase(), edge, y + 6, small); text(value.toUpperCase(), 1080 - edge, y + 12, display(46), 760, 'right'); y += 96;
  }
  text('LETTERBOXFREE.SUMITSK.IN', edge, 1872, display(38));
  return c;
}

export async function openWrapped(data) {
  const pages = slides(data);
  const card = await drawCard(data);
  const total = pages.length + 1;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at = 0, paused = calm;

  const go = (n) => { if (n >= 0 && n < total) { at = n; draw(); } };
  const save = () => card.toBlob((blob) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `letterboxfree-${data.partial ? 'latest' : data.year}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  function draw() {
    document.querySelector('#tip').hidePopover();
    const last = at === total - 1;
    const focused = document.activeElement?.dataset?.go;
    dialog.innerHTML = `<div class="story ${paused || last ? '' : 'auto'} ">
      <div class="segs" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i class="${i < at ? 'done' : i === at ? 'now' : ''}"></i>`).join('')}</div>
      <div class="controls"><button data-go="pause">${last ? '' : paused ? 'Play' : 'Pause'}</button><button data-go="close">Close</button></div>
      ${last ? '<div class="slide"></div>' : pages[at]}
      <div class="nav"><button class="btn quiet" data-go="${at ? 'back' : 'close'}">${at ? 'Back' : 'Not now'}</button><button class="btn" data-go="${last ? 'save' : 'next'}">${last ? 'Save image' : 'Next'}</button></div>
    </div>`;
    if (last) dialog.querySelector('.slide').append(card);
    dialog.querySelector('.now').addEventListener('animationend', () => go(at + 1));
    (dialog.querySelector(`[data-go="${focused}"]`) ?? dialog.querySelector('.nav .btn:last-child')).focus({ focusVisible: false });
  }

  dialog.onclick = (e) => {
    const act = e.target.closest('[data-go]')?.dataset.go;
    if (act === 'next') go(at + 1);
    else if (act === 'back') go(at - 1);
    else if (act === 'close') dialog.close();
    else if (act === 'save') save();
    else if (act === 'pause') { paused = !paused; draw(); }
  };
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowRight') go(at + 1);
    else if (e.key === 'ArrowLeft') go(at - 1);
  };
  dialog.onclose = () => { dialog.innerHTML = ''; };
  dialog.showModal();
  draw();
}
