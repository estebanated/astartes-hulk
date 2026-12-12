// One-shot deck generator: emits uniform ASCII floor plans for levels.js
const L = [];

function mk(w, h, ch = '.') {
  const g = [];
  for (let y = 0; y < h; y++) g.push(new Array(w).fill('#'));
  return { g, w, h };
}
function rect(m, x, y, w, h, ch = '.') {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) m.g[j][i] = ch;
}
const hline = (m, y, x0, x1, ch = '.') => rect(m, x0, y, x1 - x0 + 1, 1, ch);
const vline = (m, x, y0, y1, ch = '.') => rect(m, x, y0, 1, y1 - y0 + 1, ch);
const put = (m, x, y, ch) => {
  if (m.g[y][x] === '#') throw new Error(`entity '${ch}' placed in wall at ${x},${y}`);
  m.g[y][x] = ch;
};
const emit = (m) => m.g.map((r) => "      '" + r.join('') + "',").join('\n');

/* ------------------------------------------------------- 1 DOCKING SPINE */
{
  const m = mk(40, 21);
  rect(m, 1, 1, 11, 6); rect(m, 15, 1, 9, 6); rect(m, 27, 1, 12, 6);
  rect(m, 1, 9, 38, 2);
  rect(m, 3, 13, 14, 7); rect(m, 21, 13, 16, 7);
  vline(m, 6, 7, 8); vline(m, 19, 7, 8); vline(m, 32, 7, 8);
  vline(m, 8, 11, 12); vline(m, 28, 11, 12);
  hline(m, 15, 17, 20);
  put(m, 6, 8, '+'); put(m, 19, 8, '+'); put(m, 32, 8, '+');
  put(m, 8, 11, '+'); put(m, 28, 11, '+');
  put(m, 3, 3, 'P'); put(m, 9, 16, 'S'); put(m, 33, 16, 'F');
  [[20,2],[22,5],[30,2],[36,5],[11,9],[3,10],[15,17],[5,18],[9,14],[27,17],[34,17],[24,14],[6,3],[18,10]]
    .forEach(([x, y]) => put(m, x, y, 'g'));
  L.push(emit(m));
}

/* -------------------------------------------------------- 2 GUNNERY DECK */
{
  const m = mk(44, 28);
  rect(m, 1, 1, 12, 7); rect(m, 17, 1, 10, 7); rect(m, 30, 1, 13, 7);
  rect(m, 1, 10, 42, 1);
  rect(m, 2, 12, 20, 7); rect(m, 24, 12, 19, 7);
  rect(m, 1, 20, 42, 1);
  rect(m, 4, 22, 16, 5); rect(m, 24, 22, 17, 5);
  vline(m, 6, 8, 9); vline(m, 22, 8, 9); vline(m, 36, 8, 9);
  vline(m, 10, 11, 11); vline(m, 33, 11, 11);
  vline(m, 6, 19, 19); vline(m, 37, 19, 19);
  vline(m, 6, 21, 21); vline(m, 37, 21, 21);
  put(m, 6, 9, '+'); put(m, 22, 9, '+'); put(m, 36, 9, '+');
  put(m, 10, 11, '+'); put(m, 33, 11, '+');
  put(m, 6, 19, '+'); put(m, 37, 19, '+');
  put(m, 3, 3, 'P');
  put(m, 21, 4, 'N'); put(m, 38, 15, 'N');
  put(m, 18, 17, 'A'); put(m, 30, 17, 'B'); put(m, 8, 25, 'F');
  put(m, 11, 5, 'g'); put(m, 25, 2, 'g'); put(m, 33, 5, 'g');
  put(m, 5, 14, 'g'); put(m, 15, 16, 'g'); put(m, 12, 10, 'g'); put(m, 20, 10, 'g');
  put(m, 6, 24, 'g'); put(m, 16, 24, 'g');
  put(m, 30, 14, 'g'); put(m, 34, 16, 'g');
  put(m, 26, 24, 'G'); put(m, 34, 23, 'G');
  L.push(emit(m));
}

/* --------------------------------------------------- 3 REACTOR CATACOMBS */
{
  const m = mk(48, 29, '~');
  rect(m, 2, 2, 14, 8, '~'); rect(m, 32, 2, 14, 8, '~');
  rect(m, 2, 20, 14, 8, '~'); rect(m, 32, 20, 14, 8, '~');
  rect(m, 17, 11, 14, 10, '~');
  hline(m, 5, 16, 31, '~');
  hline(m, 24, 16, 31, '~');
  vline(m, 8, 10, 19, '~');
  vline(m, 39, 10, 19, '~');
  vline(m, 23, 6, 10, '~');
  vline(m, 23, 21, 23, '~');
  put(m, 23, 5, '+'); put(m, 23, 24, '+');
  put(m, 8, 14, '+'); put(m, 39, 14, '+');
  put(m, 3, 3, 'P');
  put(m, 6, 5, 'N'); put(m, 42, 25, 'N'); put(m, 24, 15, 'N');
  put(m, 8, 25, 'A'); put(m, 12, 22, 'B'); put(m, 35, 5, 'F');
  put(m, 13, 4, 'g'); put(m, 35, 4, 'g'); put(m, 42, 7, 'g');
  put(m, 13, 26, 'g'); put(m, 5, 25, 'g'); put(m, 44, 26, 'g');
  put(m, 20, 13, 'g'); put(m, 28, 18, 'g'); put(m, 24, 12, 'g'); put(m, 24, 19, 'g');
  put(m, 8, 17, 'g'); put(m, 39, 17, 'g');
  put(m, 20, 5, 'G'); put(m, 28, 5, 'G'); put(m, 20, 24, 'G'); put(m, 28, 24, 'G');
  put(m, 4, 8, 'w'); put(m, 43, 22, 'w');
  L.push(emit(m));
}

/* ---------------------------------------------------- 4 SPECIMEN VAULT */
{
  const m = mk(54, 29);
  rect(m, 1, 1, 52, 8);
  rect(m, 2, 11, 15, 7); rect(m, 19, 11, 16, 7); rect(m, 37, 11, 15, 7);
  rect(m, 2, 21, 15, 7); rect(m, 19, 21, 16, 7); rect(m, 37, 21, 15, 7);
  hline(m, 10, 1, 52); hline(m, 19, 1, 52);
  vline(m, 8, 9, 9); vline(m, 26, 9, 9); vline(m, 44, 9, 9);
  vline(m, 8, 18, 18); vline(m, 26, 18, 18); vline(m, 44, 18, 18);
  vline(m, 8, 20, 20); vline(m, 26, 20, 20); vline(m, 44, 20, 20);
  put(m, 8, 9, '+'); put(m, 26, 9, '+'); put(m, 44, 9, '+');
  put(m, 8, 20, '+'); put(m, 26, 20, '+'); put(m, 44, 20, '+');
  put(m, 3, 3, 'P');
  put(m, 9, 14, 'N'); put(m, 27, 14, 'N'); put(m, 44, 14, 'N'); put(m, 27, 24, 'N');
  put(m, 5, 24, 'A'); put(m, 44, 24, 'F'); put(m, 30, 5, 'B');
  put(m, 12, 12, 'r'); put(m, 14, 16, 'r'); put(m, 22, 12, 'r'); put(m, 32, 16, 'r');
  put(m, 40, 12, 'r'); put(m, 48, 16, 'r'); put(m, 5, 23, 'r'); put(m, 33, 24, 'r');
  put(m, 20, 24, 'G'); put(m, 46, 3, 'G'); put(m, 12, 3, 'G'); put(m, 40, 24, 'G');
  put(m, 20, 14, 'w'); put(m, 32, 24, 'w');
  put(m, 24, 5, 'g'); put(m, 48, 6, 'g'); put(m, 6, 6, 'g');
  L.push(emit(m));
}

/* ----------------------------------------------------- 5 SPORE CHIMNEY */
{
  const m = mk(62, 32);
  rect(m, 1, 1, 60, 6);
  rect(m, 1, 8, 60, 7);
  rect(m, 1, 16, 60, 7);
  rect(m, 1, 24, 60, 7);
  [10, 30, 50].forEach((x) => {
    vline(m, x, 7, 7); vline(m, x, 15, 15); vline(m, x, 23, 23);
  });
  [10, 30, 50].forEach((x) => {
    put(m, x, 7, '+'); put(m, x, 15, '+'); put(m, x, 23, '+');
  });
  put(m, 3, 3, 'P');
  put(m, 8, 11, 'N'); put(m, 52, 11, 'N'); put(m, 8, 20, 'N');
  put(m, 52, 20, 'N'); put(m, 30, 27, 'N');
  put(m, 20, 5, 'A'); put(m, 42, 5, 'F'); put(m, 30, 12, 'B');
  put(m, 30, 19, 'c');
  put(m, 12, 12, 'w'); put(m, 48, 12, 'w'); put(m, 12, 21, 'w'); put(m, 48, 21, 'w');
  put(m, 22, 10, 'g'); put(m, 40, 13, 'g'); put(m, 6, 13, 'g'); put(m, 54, 10, 'g');
  put(m, 18, 26, 'g'); put(m, 36, 26, 'g'); put(m, 26, 28, 'g'); put(m, 44, 28, 'g');
  put(m, 6, 5, 'g'); put(m, 54, 5, 'g'); put(m, 24, 3, 'g'); put(m, 38, 3, 'g');
  put(m, 20, 18, 'G'); put(m, 42, 21, 'G'); put(m, 8, 27, 'G'); put(m, 52, 28, 'G');
  L.push(emit(m));
}

// ------------------------------------------------------------------ output
const fs = require('fs');
let out = '';
const names = ['L1', 'L2', 'L3', 'L4', 'L5'];
L.forEach((txt, i) => {
  const rows = txt.split('\n').map((s) => s.trim().slice(1, -2));
  const w = rows[0].length;
  const bad = rows.filter((r) => r.length !== w).length;
  console.error(`${names[i]}: ${rows.length} rows x ${w} cols, ragged=${bad}`);
  out += `/* ${names[i]} */\n${txt}\n\n`;
});
fs.writeFileSync('_maps.txt', out);
console.error('wrote _maps.txt');
