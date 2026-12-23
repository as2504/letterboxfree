// A small QR encoder: bytes, error correction L, versions 1 to 5 (up to 106 characters).
const DATA = [19, 34, 55, 80, 108], EC = [7, 10, 15, 20, 26];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x * 2 ^ (x > 127 ? 0x11d : 0); }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) gen = [...gen, 0].map((c, j) => c ^ (j ? times(gen[j - 1], EXP[i]) : 0));
  const rest = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; gen.forEach((g, j) => { rest[i + j] ^= times(g, f); }); }
  return rest.slice(data.length);
}

const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2];

function penalty(m) {
  const n = m.length, lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))].map((l) => l.join(''));
  let score = 0;
  for (const l of lines) {
    for (const [run] of l.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
    score += 40 * [...l.matchAll(/(?=00001011101|10111010000)/g)].length;
  }
  for (let r = 1; r < n; r++) for (let c = 1; c < n; c++) if (m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
  return score + 10 * Math.floor(Math.abs(m.flat().reduce((a, b) => a + b) * 20 / (n * n) - 10));
}

export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = DATA.findIndex((d) => bytes.length <= d - 2);
  if (v < 0) throw new RangeError('Too long for this QR code');
  const bits = [4, 4, bytes.length, 8, ...bytes.flatMap((b) => [b, 8])];
  let stream = '';
  for (let i = 0; i < bits.length; i += 2) stream += bits[i].toString(2).padStart(bits[i + 1], '0');
  stream += '0000'; // ends the text, and lands on a whole byte
  const data = stream.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < DATA[v]; i++) data.push(i % 2 ? 17 : 236);
  const code = [...data, ...correction(data, EC[v])].map((b) => b.toString(2).padStart(8, '0')).join('');

  const n = 21 + v * 4, grid = Array.from({ length: n }, () => Array(n).fill(null));
  const square = (r0, c0, size, on) => { for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (grid[r0 + r]?.[c0 + c] !== undefined) grid[r0 + r][c0 + c] = on(r, c) ? 1 : 0; };
  const finder = (r, c) => { const d = Math.max(Math.abs(r - 4), Math.abs(c - 4)); return d === 3 || d < 2; };
  for (const [r, c] of [[-1, -1], [-1, n - 8], [n - 8, -1]]) square(r, c, 9, finder);
  if (v) square(n - 9, n - 9, 5, (r, c) => Math.max(Math.abs(r - 2), Math.abs(c - 2)) !== 1);
  for (let i = 8; i < n - 8; i++) grid[6][i] = grid[i][6] = (i + 1) % 2;
  const format = (m, bitsOf) => {
    const at = (i) => (bitsOf >> i) & 1;
    for (let i = 0; i < 15; i++) {
      m[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = at(i);
      m[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = at(i);
    }
    m[n - 8][8] = 1;
  };
  format(grid, 0);
  const free = grid.map((row) => row.map((x) => x === null));
  let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) { const r = up ? n - 1 - i : i; if (free[r][c]) grid[r][c] = Number(code[k++] ?? 0); }
  }
  return MASKS.map((mask, id) => {
    const m = grid.map((row, r) => row.map((x, c) => (free[r][c] && !mask(r, c) ? x ^ 1 : x)));
    let rest = (8 | id) << 10; // level L is 01
    for (let i = 14; i >= 10; i--) if (rest >> i & 1) rest ^= 0x537 << (i - 10);
    format(m, ((8 | id) << 10 | rest) ^ 0x5412);
    return m;
  }).reduce((a, b) => (penalty(b) < penalty(a) ? b : a));
}

export function qrSvg(text) {
  const m = qrMatrix(text), n = m.length + 8;
  const path = m.flatMap((row, r) => row.map((x, c) => (x ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code that opens your stats" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${path}"/></svg>`;
}
