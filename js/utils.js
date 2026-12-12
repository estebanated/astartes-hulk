'use strict';
/* ==========================================================================
   utils.js — math, deterministic RNG, canvas texture baking and small pools.
   No dependencies. Everything here is pure so the rest of the game can lean
   on it without worrying about load order.
   ========================================================================== */

const TILE = 32;             // pixels per map cell
const TAU  = Math.PI * 2;

const U = {

  /* ------------------------------------------------------------- scalars */
  clamp(v, a, b) { return v < a ? a : (v > b ? b : v); },
  clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); },
  lerp(a, b, t) { return a + (b - a) * t; },
  /** frame-rate independent lerp */
  damp(a, b, lambda, dt) { return a + (b - a) * (1 - Math.exp(-lambda * dt)); },
  smoothstep(t) { return t * t * (3 - 2 * t); },
  sign(v) { return v < 0 ? -1 : 1; },

  /* --------------------------------------------------------------- random */
  /** rand() -> [0,1) · rand(n) -> [0,n) · rand(a,b) -> [b,a) */
  rand(a, b) { return (b === undefined ? 0 : b) + Math.random() * ((a === undefined ? 1 : a) - (b === undefined ? 0 : b)); },
  randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); },
  chance(p) { return Math.random() < p; },
  pick(arr) { return arr[(Math.random() * arr.length) | 0]; },
  /** randInt with a bias toward the low end */
  randSkew(min, max) { return min + Math.floor(Math.pow(Math.random(), 2) * (max - min + 1)); },

  /** mulberry32 — small, fast, deterministic */
  rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  /* ------------------------------------------------------------ geometry */
  dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); },
  dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; },
  /** shortest signed angle from b to a, in (-PI, PI] */
  angDiff(a, b) {
    let d = (a - b) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  },
  /** rotate a toward b by at most `step` radians */
  angApproach(a, b, step) {
    const d = U.angDiff(b, a);
    if (Math.abs(d) <= step) return b;
    return a + U.sign(d) * step;
  },
  /** step `cur` toward `target` by at most `delta` */
  approach(cur, target, delta) {
    if (cur < target) return Math.min(cur + delta, target);
    return Math.max(cur - delta, target);
  },

  /* -------------------------------------------------------------- canvas */
  makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  },

  /** deterministic speckle pass — the backbone of every procedural surface */
  speckle(ctx, w, h, count, colors, minR, maxR, rnd) {
    for (let i = 0; i < count; i++) {
      const x = rnd() * w, y = rnd() * h;
      const r = minR + rnd() * (maxR - minR);
      ctx.fillStyle = colors[(rnd() * colors.length) | 0];
      ctx.globalAlpha = 0.15 + rnd() * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  },

  /** horizontal metal brushing */
  brush(ctx, w, h, rnd, alpha) {
    ctx.globalAlpha = alpha;
    for (let y = 0; y < h; y++) {
      const v = (rnd() * 26) | 0;
      ctx.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${v / 200})`;
      ctx.fillRect(0, y, w, 1);
    }
    ctx.globalAlpha = 1;
  },

  hexToRgba(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  },

  /* --------------------------------------------------------------- format */
  formatTime(sec) {
    if (!isFinite(sec)) return '--:--';
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  },
  formatClock(sec) {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60), c = Math.floor((sec * 100) % 100);
    return `${m}:${s < 10 ? '0' : ''}${s}.${c < 10 ? '0' : ''}${c}`;
  },
  pad(n, len) { return String(n).padStart(len, '0'); },
  commas(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); },

  /* ---------------------------------------------------------------- misc */
  /** does the rect (x,y,w,h) overlap the circle (cx,cy,r)? */
  circleRect(cx, cy, r, x, y, w, h) {
    const nx = U.clamp(cx, x, x + w);
    const ny = U.clamp(cy, y, y + h);
    return U.dist2(cx, cy, nx, ny) < r * r;
  },

  /** POOL — fixed-size ring of reusable objects, avoids GC churn on gore */
  pool(factory, size) {
    const items = new Array(size);
    for (let i = 0; i < size; i++) items[i] = factory();
    let cursor = 0;
    return {
      items,
      /** returns the next slot (always succeeds: oldest is recycled) */
      next() {
        const it = items[cursor];
        cursor = (cursor + 1) % size;
        return it;
      },
      forEach(fn) { for (let i = 0; i < size; i++) fn(items[i], i); },
    };
  },
};

/* ==========================================================================
   Baked surface textures. Each returns a canvas used as a repeating pattern.
   ========================================================================== */

U.tex = {};

/** Deck plating — cold blue-grey with treads, grime and faint hazard marks. */
U.tex.deck = function () {
  const S = 64, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(1337);

  x.fillStyle = '#171c24';
  x.fillRect(0, 0, S, S);

  U.brush(x, S, S, rnd, 0.5);
  U.speckle(x, S, S, 90, ['#0d1117', '#232b36', '#12161d'], 0.5, 2.2, rnd);

  // plate seams
  x.strokeStyle = 'rgba(0,0,0,0.75)';
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(0, 0.5); x.lineTo(S, 0.5);
  x.moveTo(0.5, 0); x.lineTo(0.5, S);
  x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.045)';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(0, 2.5); x.lineTo(S, 2.5);
  x.moveTo(2.5, 0); x.lineTo(2.5, S);
  x.stroke();

  // rivets
  for (let i = 0; i < 8; i++) {
    const rx = 4 + (i % 4) * 18, ry = 4 + ((i / 4) | 0) * 34;
    x.fillStyle = '#2c3542'; x.beginPath(); x.arc(rx, ry, 1.9, 0, TAU); x.fill();
    x.fillStyle = 'rgba(0,0,0,0.6)'; x.beginPath(); x.arc(rx + 0.6, ry + 0.8, 1.2, 0, TAU); x.fill();
  }

  // grime wash
  const g = x.createRadialGradient(20, 44, 2, 20, 44, 30);
  g.addColorStop(0, 'rgba(30,18,14,0.4)');
  g.addColorStop(1, 'rgba(30,18,14,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);

  return c;
};

/** Ribbed vent grating — slightly lighter, walkable. */
U.tex.grate = function () {
  const S = 64, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(99);
  x.fillStyle = '#101419'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < S; i += 6) {
    x.fillStyle = i % 12 === 0 ? '#1e2731' : '#161d25';
    x.fillRect(0, i, S, 4);
    x.fillStyle = 'rgba(0,0,0,0.55)';
    x.fillRect(0, i + 4, S, 2);
  }
  U.speckle(x, S, S, 60, ['#0a0d11', '#2a3542'], 0.5, 1.4, rnd);
  return c;
};

/** Hull wall — heavy armour plating, hazard chevrons on the lower lip. */
U.tex.wall = function () {
  const S = 64, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(4242);

  x.fillStyle = '#232a34';
  x.fillRect(0, 0, S, S);
  U.brush(x, S, S, rnd, 0.35);
  U.speckle(x, S, S, 120, ['#161c24', '#333d4b', '#1b212a'], 0.6, 2.4, rnd);

  // recessed panel
  x.fillStyle = '#1b212a';
  x.fillRect(5, 5, S - 10, S - 10);
  x.strokeStyle = 'rgba(0,0,0,0.8)';
  x.lineWidth = 2;
  x.strokeRect(5, 5, S - 10, S - 10);
  x.strokeStyle = 'rgba(255,255,255,0.06)';
  x.lineWidth = 1;
  x.strokeRect(7, 7, S - 14, S - 14);

  // central boss
  x.fillStyle = '#2b3441';
  x.beginPath(); x.arc(S / 2, S / 2, 11, 0, TAU); x.fill();
  x.fillStyle = '#38424f';
  x.beginPath(); x.arc(S / 2 - 1.5, S / 2 - 2, 8.5, 0, TAU); x.fill();
  x.fillStyle = '#141a21';
  x.beginPath(); x.arc(S / 2, S / 2, 3, 0, TAU); x.fill();

  // hazard chevrons along the bottom lip
  x.save();
  x.beginPath(); x.rect(0, S - 9, S, 9); x.clip();
  x.fillStyle = '#2a2208'; x.fillRect(0, S - 9, S, 9);
  x.fillStyle = 'rgba(196,150,26,0.55)';
  for (let i = -S; i < S * 2; i += 12) {
    x.beginPath();
    x.moveTo(i, S); x.lineTo(i + 7, S - 9); x.lineTo(i + 13, S - 9); x.lineTo(i + 6, S);
    x.closePath(); x.fill();
  }
  x.restore();

  return c;
};

/** Vertical side face of an outer hull wall (drawn as a lip for depth). */
U.tex.wallSide = function () {
  const S = 64, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(7777);
  const g = x.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#0b0e13');
  g.addColorStop(0.45, '#161b23');
  g.addColorStop(1, '#080a0e');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  U.brush(x, S, S, rnd, 0.4);
  U.speckle(x, S, S, 40, ['#000', '#242c36'], 0.5, 1.6, rnd);
  x.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 4; i < S; i += 16) x.fillRect(i, 0, 1, S);
  return c;
};

/** Damage overlay stamped over the normal wall plate: scorching, chipped
    holes, branching cracks and a couple of bent rebar ends. Authored at tile
    size (32px) so one stamp is exactly one bulkhead block. */
U.tex.wallCrack = function (seed) {
  const S = 32, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(seed);

  // the plate has been cooked back to bare metal
  x.fillStyle = 'rgba(5,7,11,0.48)';
  x.fillRect(0, 0, S, S);

  // punched-out holes, each with a lit lip so the break reads as depth
  const holes = 2 + ((rnd() * 2) | 0);
  for (let i = 0; i < holes; i++) {
    const hx = 7 + rnd() * (S - 14), hy = 7 + rnd() * (S - 14);
    const rr = 2 + rnd() * 3.5;
    const n = 6 + ((rnd() * 4) | 0);
    x.beginPath();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU;
      const rad = rr * (0.6 + rnd() * 0.7);
      const px = hx + Math.cos(a) * rad, py = hy + Math.sin(a) * rad;
      if (k === 0) x.moveTo(px, py); else x.lineTo(px, py);
    }
    x.closePath();
    x.fillStyle = '#04060a';
    x.fill();
    x.strokeStyle = 'rgba(158,170,188,0.45)';
    x.lineWidth = 1;
    x.stroke();
  }

  // branching cracks, with a bright edge on one side
  x.strokeStyle = 'rgba(3,4,7,0.92)';
  x.lineCap = 'round';
  const cracks = 3 + ((rnd() * 3) | 0);
  for (let i = 0; i < cracks; i++) {
    let px = rnd() * S, py = rnd() * S, a = rnd() * TAU;
    x.lineWidth = 0.7 + rnd() * 1.1;
    x.beginPath();
    x.moveTo(px, py);
    const segs = 2 + ((rnd() * 3) | 0);
    for (let k = 0; k < segs; k++) {
      a += (rnd() - 0.5) * 1.2;
      px += Math.cos(a) * (3 + rnd() * 4.5);
      py += Math.sin(a) * (3 + rnd() * 4.5);
      x.lineTo(px, py);
    }
    x.stroke();
  }

  // bent rebar
  x.strokeStyle = 'rgba(150,108,54,0.7)';
  x.lineWidth = 1.1;
  for (let i = 0; i < 2; i++) {
    const rx = 5 + rnd() * (S - 10), ry = 5 + rnd() * (S - 10);
    x.beginPath();
    x.moveTo(rx, ry);
    x.lineTo(rx + (rnd() - 0.5) * 12, ry + (rnd() - 0.5) * 12);
    x.stroke();
  }

  return c;
};

/** Loose debris where a wall used to be. Transparent, drawn on the deck. */
U.tex.rubble = function (seed) {
  const S = 32, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(seed);

  // scorched deck under the pile, darker at the rim so the hole reads
  const g = x.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S * 0.62);
  g.addColorStop(0, 'rgba(10,12,16,0.28)');
  g.addColorStop(0.7, 'rgba(8,10,14,0.55)');
  g.addColorStop(1, 'rgba(8,10,14,0.75)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);

  // broken plate chunks
  const cols = ['#4a5058', '#5a5f66', '#2f343b', '#6a6a68', '#3c4148'];
  const n = 12 + ((rnd() * 8) | 0);
  for (let i = 0; i < n; i++) {
    const px = 3 + rnd() * (S - 6), py = 3 + rnd() * (S - 6);
    const w = 2 + rnd() * 7, h = 2 + rnd() * 5;
    x.save();
    x.translate(px, py);
    x.rotate(rnd() * TAU);
    x.fillStyle = cols[(rnd() * cols.length) | 0];
    x.fillRect(-w / 2, -h / 2, w, h);
    x.fillStyle = 'rgba(255,244,226,0.12)';
    x.fillRect(-w / 2, -h / 2, w, 1);
    x.restore();
  }

  // bright grit catching the deck lights
  U.speckle(x, S, S, 30, ['#7c8188', '#5d646c', '#242a32'], 0.8, 1, rnd);
  return c;
};

/** Winged-skull crest, authored once in a 160x44 box and reused by the DOM
    menu chrome (SVG) and the in-game HUD frame (Path2D). */
U.crest = {
  w: 160, h: 44,
  wings: [
    'M71 16 L34 17 L13 22 L30 24 L21 28 L38 29 L29 33 L48 33 L42 37 L66 35 L71 31 Z',
    'M89 16 L126 17 L147 22 L130 24 L139 28 L122 29 L131 33 L112 33 L118 37 L94 35 L89 31 Z',
  ],
  skull: 'M80 3 C71.5 3 66.5 8 66.5 14.5 C66.5 18.5 68.5 21.5 71.5 22.8 ' +
         'L71.5 29 L88.5 29 L88.5 22.8 C91.5 21.5 93.5 18.5 93.5 14.5 ' +
         'C93.5 8 88.5 3 80 3 Z',
  sockets: [[74.6, 14.6, 3.5, 4.1], [85.4, 14.6, 3.5, 4.1]],
  nose: 'M80 19 L77.7 23.4 L82.3 23.4 Z',
  teeth: [[75.1, 25.6], [78.7, 25.6], [82.3, 25.6]],
  toothW: 1.3, toothH: 3.4,
};

/** A single blood / ichor spatter stamp, pre-rendered in a few shapes.
    `tint` is the [r, g, b] of the fluid; it defaults to Astartes red. */
U.tex.splat = function (seed, tint) {
  const S = 64, c = U.makeCanvas(S, S), x = c.getContext('2d');
  const rnd = U.rng(seed);
  const cx = S / 2, cy = S / 2;

  const t = tint || [150, 10, 18];
  const r0 = t[0], g0 = t[1], b0 = t[2];
  const r1 = (r0 * 0.7) | 0, g1 = (g0 * 0.6) | 0, b1 = (b0 * 0.7) | 0;   // dried core
  const r2 = (r1 * 0.5) | 0, g2 = (g1 * 0.4) | 0, b2 = (b1 * 0.5) | 0;   // fade-out rim
  const rf = (r0 * 0.8) | 0, gf = (g0 * 0.6) | 0, bf = (b0 * 0.8) | 0;   // arterial flick

  const blob = (px, py, r, a) => {
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(${r0},${g0},${b0},${a})`);
    g.addColorStop(0.55, `rgba(${r1},${g1},${b1},${a * 0.9})`);
    g.addColorStop(1, `rgba(${r2},${g2},${b2},0)`);
    x.fillStyle = g;
    x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
  };

  blob(cx, cy, S * 0.34, 0.95);

  const n = 5 + ((rnd() * 7) | 0);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU, d = S * (0.1 + rnd() * 0.32);
    blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * (0.04 + rnd() * 0.11), 0.55 + rnd() * 0.4);
  }
  // arterial flick
  for (let i = 0; i < 3; i++) {
    const a = rnd() * TAU, len = S * (0.25 + rnd() * 0.3);
    x.strokeStyle = `rgba(${rf},${gf},${bf},${0.5 + rnd() * 0.4})`;
    x.lineWidth = 1 + rnd() * 2.4;
    x.lineCap = 'round';
    x.beginPath();
    x.moveTo(cx, cy);
    let px = cx, py = cy, pa = a;
    for (let s = 0; s < 4; s++) {
      pa += (rnd() - 0.5) * 0.7;
      px += Math.cos(pa) * (len / 4); py += Math.sin(pa) * (len / 4);
      x.lineTo(px, py);
    }
    x.stroke();
    blob(px, py, 2 + rnd() * 3, 0.7);
  }

  return c;
};

/** Soft radial falloff used for every dynamic light. */
U.tex.glow = function (size, inner, outer) {
  const c = U.makeCanvas(size, size), x = c.getContext('2d');
  const r = size / 2;
  const g = x.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, inner);
  g.addColorStop(0.42, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
};
