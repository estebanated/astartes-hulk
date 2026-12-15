'use strict';
/* ==========================================================================
   render.js — everything you see.

     FX        particles, blood decals, transients lights, screen shake,
               slow-motion, floating score numbers and dash after-images.
     Renderer  draws the deck, the brood, the marine, then multiplies a
               hand-built light map over the lot before slapping the HUD on
               top. No sprites, no images — every surface is baked from noise
               at load time.
   ========================================================================== */

/** Classify a decal colour as Astartes blood, Tyranid ichor, or neither.
    Tyranid "blood" is ichor and canonically violet, not red, so it gets its own
    spatter set — the deck then reads red for the marine, purple for the xenos. */
function fluidKind(color) {
  if (color.charAt(0) !== '#' || color.length !== 7) return null;
  const n = parseInt(color.slice(1), 16);
  const rr = (n >> 16) & 255, gg = (n >> 8) & 255, bb = n & 255;
  if (rr > gg * 1.6 && rr > bb * 1.6) return 'blood';
  if (bb > rr && bb > gg * 1.6 && rr > gg * 1.1) return 'ichor';
  return null;
}

/* ==========================================================================
   FX
   ========================================================================== */

class FX {
  constructor() {
    this.parts = [];
    for (let i = 0; i < 2200; i++) {
      this.parts.push({
        x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 0,
        r: 1, rot: 0, spin: 0, kind: 0, color: '#000', drag: 6, land: 0, w: 1, h: 1,
      });
    }
    this.pi = 0;

    this.lights = [];
    for (let i = 0; i < 64; i++) this.lights.push({ x: 0, y: 0, r: 0, t: 0, dur: 1, a: 0, tex: 'white' });

    this.rings = [];
    for (let i = 0; i < 40; i++) this.rings.push({ x: 0, y: 0, t: 0, dur: 1, r: 0, color: '#fff', w: 2 });

    this.floaters = [];
    for (let i = 0; i < 30; i++) this.floaters.push({ x: 0, y: 0, t: 0, dur: 1, text: '', color: '#fff', size: 14 });

    this.trails = [];
    this.beams = [];
    for (let i = 0; i < 12; i++) this.beams.push({ x: 0, y: 0, angle: 0, len: 0, t: 0, dur: 1, color: '#fff', w: 6 });
    this.bi = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.flashColor = '#fff';
    this.flash = 0;
    this.timeScale = 1;
    this.targetTimeScale = 1;
    this.hitStop = 0;

    this.decals = null;
    this.dctx = null;
    this.wallDecals = null;   // splats pressed flat against bulkhead faces
    this.wdctx = null;
    this.splats = [];       // Astartes blood stamps
    this.ichors = [];       // xenos ichor stamps (violet, not red — see render notes)
  }

  /* ------------------------------------------------------------ lifecycle */

  setLevel(g) {
    this.decals = U.makeCanvas(g.w * TILE, g.h * TILE);
    this.dctx = this.decals.getContext('2d');
    this.wallDecals = U.makeCanvas(g.w * TILE, g.h * TILE);
    this.wdctx = this.wallDecals.getContext('2d');
    if (!this.splats.length) {
      for (let i = 0; i < 5; i++) this.splats.push(U.tex.splat(1000 + i * 77));
    }
    if (!this.ichors.length) {
      // Tyranid "blood" is ichor, and canonically violet rather than red
      // ("...stained arterial purple with Tyranid ichor", Codex: Tyranids 4e).
      for (let i = 0; i < 5; i++) this.ichors.push(U.tex.splat(2000 + i * 91, [125, 74, 192]));
    }
    this.ri = 0; this.li = 0; this.fi = 0;
    for (let i = 0; i < this.parts.length; i++) this.parts[i].life = 0;
    for (let i = 0; i < this.rings.length; i++) this.rings[i].dur = 0;
    for (let i = 0; i < this.floaters.length; i++) this.floaters[i].dur = 0;
    for (let i = 0; i < this.lights.length; i++) this.lights[i].dur = 0;
    this.trails.length = 0;
    for (let i = 0; i < this.beams.length; i++) this.beams[i].dur = 0;
    this.shake = 0; this.flash = 0; this.timeScale = 1; this.targetTimeScale = 1; this.hitStop = 0;
  }

  alloc() {
    const p = this.parts[this.pi];
    this.pi = (this.pi + 1) % this.parts.length;
    return p;
  }

  /* -------------------------------------------------------------- emitters */

  gore(x, y, dx, dy, amount, color) {
    const base = Math.atan2(dy, dx) || 0;
    for (let i = 0; i < amount; i++) {
      const p = this.alloc();
      const a = base + U.rand(-1.6, 1.6);
      const sp = U.rand(30, 520) * (i % 7 === 0 ? 1.6 : 1);
      p.x = x + U.rand(-4, 4); p.y = y + U.rand(-4, 4);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = p.life = U.rand(0.18, 0.62);
      p.r = U.rand(1.2, 3.8);
      p.kind = (i % 6 === 0) ? 1 : 0;              // 0 droplet, 1 chunk
      p.color = color;
      p.drag = 7;
      p.rot = U.rand(0, TAU);
      p.spin = U.rand(-14, 14);
      p.land = U.chance(0.55) ? 1 : 0;             // stamp a stain on landing
      p.w = U.rand(3, 7); p.h = U.rand(2, 4);
    }
  }

  spark(x, y, amount, color) {
    for (let i = 0; i < amount; i++) {
      const p = this.alloc();
      const a = U.rand(0, TAU), sp = U.rand(60, 420);
      p.x = x; p.y = y;
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = p.life = U.rand(0.08, 0.3);
      p.r = U.rand(0.8, 1.8);
      p.kind = 2;
      p.color = color;
      p.drag = 5;
      p.land = 0; p.rot = 0; p.spin = 0;
    }
  }

  debris(x, y, amount) {
    for (let i = 0; i < amount; i++) {
      const p = this.alloc();
      const a = U.rand(0, TAU), sp = U.rand(50, 340);
      p.x = x; p.y = y;
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = p.life = U.rand(0.3, 0.9);
      p.r = U.rand(1.6, 3.4);
      p.kind = 3;
      p.color = U.pick(['#4a5464', '#26303c', '#6a778a', '#8a6a3a']);
      p.drag = 6;
      p.rot = U.rand(0, TAU);
      p.spin = U.rand(-16, 16);
      p.land = 0;
    }
  }

  /**
   * Severed limbs and chunks of plate — the difference between a corpse and
   * something that came apart. `color` may be a single colour or a palette.
   */
  bodyParts(x, y, color, amount, spread) {
    const pool = Array.isArray(color) ? color : [color];
    for (let i = 0; i < amount; i++) {
      const p = this.alloc();
      const a = U.rand(0, TAU), sp = U.rand(80, 430) * (spread || 1);
      p.x = x + U.rand(-5, 5); p.y = y + U.rand(-5, 5);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = p.life = U.rand(0.7, 1.7);
      p.r = U.rand(3, 6);
      p.kind = 6;
      p.color = pool[(Math.random() * pool.length) | 0];
      p.drag = 3.2;
      p.rot = U.rand(0, TAU);
      p.spin = U.rand(-9, 9);
      p.land = 1;              // heavy parts leave a stain where they land
      p.w = U.rand(9, 22);
      p.h = U.rand(3.5, 7.5);
    }
  }

  /** A helmet spinning off a gibbed marine — the unmistakable piece. */
  helmet(x, y, color) {
    for (let i = 0; i < 2; i++) {
      const p = this.alloc();
      const a = U.rand(0, TAU), sp = U.rand(120, 300);
      p.x = x + U.rand(-4, 4); p.y = y + U.rand(-4, 4);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.max = p.life = U.rand(1.0, 1.9);
      p.r = 7;
      p.kind = 7;
      p.color = color || '#22303f';
      p.drag = 3.4;
      p.rot = U.rand(0, TAU);
      p.spin = U.rand(-12, 12);
      p.land = 0;
    }
  }

  shell(x, y, angle) {
    const p = this.alloc();
    const a = angle + Math.PI / 2 + U.rand(-0.4, 0.4);
    p.x = x; p.y = y;
    p.vx = Math.cos(a) * U.rand(80, 160); p.vy = Math.sin(a) * U.rand(80, 160);
    p.max = p.life = U.rand(0.5, 0.9);
    p.r = U.rand(1.4, 2.2);
    p.kind = 4;
    p.color = '#c9a04a';
    p.drag = 5;
    p.rot = U.rand(0, TAU);
    p.spin = U.rand(-22, 22);
    p.land = 0;
  }

  ring(x, y, color, r, dur, w) {
    const k = this.rings[this.ri];
    this.ri = (this.ri + 1) % this.rings.length;
    k.x = x; k.y = y; k.color = color; k.r = r || 30;
    k.dur = dur || 0.28; k.t = 0; k.w = w || 2.5;
  }

  explosion(x, y, r, dur) {
    this.light(x, y, r * 4.5, 'rgba(255,190,110,0.95)', dur || 0.12);
    this.ring(x, y, '#ffd9a0', r * 1.4, 0.22, 3);
    this.spark(x, y, 8, '#ffe0a8');
    const s = this.alloc();
    s.x = x; s.y = y; s.vx = 0; s.vy = 0;
    s.max = s.life = 0.32; s.r = r * 0.55;
    s.kind = 5; s.color = 'rgba(255,180,110,0.5)'; s.drag = 0; s.land = 0;
  }

  light(x, y, r, color, dur, tex) {
    const l = this.lights[this.li];
    this.li = (this.li + 1) % this.lights.length;
    l.x = x; l.y = y; l.r = r; l.color = color;
    l.dur = dur || 0.12; l.t = 0;
    l.tex = tex || 'white';
  }

  floater(x, y, text, color, size) {
    const f = this.floaters[this.fi];
    this.fi = (this.fi + 1) % this.floaters.length;
    f.x = x; f.y = y; f.text = text; f.color = color || '#fff';
    f.size = size || 14; f.dur = 0.9; f.t = 0;
  }

  pushTrail(x, y, angle, weapon, spin) {
    this.trails.push({ x, y, angle, weapon, spin: !!spin, t: 0 });
    if (this.trails.length > 26) this.trails.shift();
  }

  /** A straight lance of light — the meltagun's discharge. */
  beam(x, y, angle, len, color, dur, w) {
    const b = this.beams[this.bi];
    this.bi = (this.bi + 1) % this.beams.length;
    b.x = x; b.y = y; b.angle = angle; b.len = len;
    b.color = color || '#fff'; b.dur = dur || 0.14; b.t = 0; b.w = w || 6;
  }

  addShake(v) { this.shake = Math.min(30, this.shake + v); }

  addFlash(color, dur) {
    this.flashColor = color;
    this.flash = Math.max(this.flash, dur || 0.25);
  }

  /** Freeze-frame on a kill; the loop eases timeScale back to 1. */
  hitStopNow(v) { this.hitStop = Math.max(this.hitStop, v); }

  /* --------------------------------------------------------------- update */

  update(dt, g, realDt) {
    const rdt = realDt === undefined ? dt : realDt;
    const parts = this.parts;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      const damp = Math.exp(-p.drag * dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= damp; p.vy *= damp;
      p.rot += p.spin * dt;
      if (p.life <= 0) {
        if ((p.kind === 0 || p.kind === 6) && p.land && this.dctx && !Physics.solidAt(g, p.x, p.y)) {
          this.dctx.globalAlpha = U.rand(0.15, 0.5);
          this.dctx.fillStyle = p.color;
          this.dctx.beginPath();
          this.dctx.arc(p.x, p.y, p.r * U.rand(1.4, 3.2), 0, TAU);
          this.dctx.fill();
          this.dctx.globalAlpha = 1;
        }
      }
    }

    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      if (l.dur <= 0) continue;
      l.t += dt;
      if (l.t >= l.dur) l.dur = 0;
    }

    for (let i = 0; i < this.rings.length; i++) {
      const k = this.rings[i];
      if (k.dur <= 0) continue;
      k.t += dt;
      if (k.t >= k.dur) k.dur = 0;
    }

    for (let i = 0; i < this.floaters.length; i++) {
      const f = this.floaters[i];
      if (f.dur <= 0) continue;
      f.t += dt;
      f.y -= dt * 26;
      if (f.t >= f.dur) f.dur = 0;
    }

    for (let i = this.trails.length - 1; i >= 0; i--) {
      this.trails[i].t += dt;
      if (this.trails[i].t > 0.28) this.trails.splice(i, 1);
    }

    for (let i = 0; i < this.beams.length; i++) {
      const b = this.beams[i];
      if (b.dur <= 0) continue;
      b.t += dt;
      if (b.t >= b.dur) b.dur = 0;
    }

    this.shake = U.damp(this.shake, 0, 9, dt);
    this.flash = Math.max(0, this.flash - dt * 3.4);
    if (this.hitStop > 0) {
      this.hitStop -= rdt;
      this.timeScale = 0.12;
    } else {
      this.timeScale = U.damp(this.timeScale, this.targetTimeScale, 8, rdt);
    }
  }

  /** Stamp a permanent mark on the deck. */
  decal(x, y, scale, color) {
    if (!this.dctx) return;
    const c = this.dctx;
    const kind = fluidKind(color);
    const set = kind === 'blood' ? this.splats : (kind === 'ichor' ? this.ichors : null);
    c.save();
    c.translate(x, y);
    c.rotate(U.rand(0, TAU));
    if (set && set.length) {
      const s = U.pick(set);
      c.globalAlpha = U.rand(0.6, 0.95);
      c.drawImage(s, -32 * scale, -32 * scale, 64 * scale, 64 * scale);
    } else {
      const r = 26 * scale;
      const grd = c.createRadialGradient(0, 0, 0, 0, 0, r);
      grd.addColorStop(0, U.hexToRgba(color, 0.7));
      grd.addColorStop(1, U.hexToRgba(color, 0));
      c.fillStyle = grd;
      c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
    }
    c.restore();
    c.globalAlpha = 1;
  }

  /**
   * A splat flat against a bulkhead face. Unlike the round pools on the deck,
   * this is squashed into the plate and sprayed along it, with droplets
   * flicked back into the room.
   */
  wallSplat(x, y, angle, color) {
    if (!this.wdctx) return;
    const c = this.wdctx;
    c.save();
    c.translate(x, y);
    c.rotate(angle);                 // local +x runs into the wall, +y along it
    // The body's own stain, squashed flat into the plate.
    c.fillStyle = color;
    c.globalAlpha = 0.85;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.ellipse(U.rand(-4, 5), U.rand(-32, 32), U.rand(3, 7), U.rand(7, 16),
                U.rand(-0.3, 0.3), 0, TAU);
      c.fill();
    }
    // Long streaks dragged along the face.
    for (let i = 0; i < 7; i++) {
      const oy = U.rand(-50, 50);
      const len = U.rand(10, 30) * (1 - Math.abs(oy) / 110);
      c.globalAlpha = U.rand(0.25, 0.6);
      c.beginPath();
      c.ellipse(U.rand(-3, 9), oy, U.rand(1.2, 2.8), Math.max(2, len),
                U.rand(-0.2, 0.2), 0, TAU);
      c.fill();
    }
    // Fine spatter along the bulkhead.
    for (let i = 0; i < 13; i++) {
      c.globalAlpha = U.rand(0.3, 0.8);
      c.beginPath();
      c.ellipse(U.rand(-4, 12), U.rand(-56, 56), U.rand(0.7, 2.1), U.rand(0.9, 3.2), 0, 0, TAU);
      c.fill();
    }
    // Droplets flicked back into the room.
    for (let i = 0; i < 4; i++) {
      c.globalAlpha = U.rand(0.2, 0.5);
      c.beginPath();
      c.ellipse(U.rand(-22, -6), U.rand(-34, 34), U.rand(1, 3.4), U.rand(0.7, 1.8), 0, 0, TAU);
      c.fill();
    }
    c.restore();
    c.globalAlpha = 1;
  }

  drawParticles(ctx) {
    const parts = this.parts;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.life <= 0) continue;
      const t = p.life / p.max;
      switch (p.kind) {
        case 0: {   // blood droplet, drawn as a streak
          ctx.globalAlpha = U.clamp01(t * 1.4);
          ctx.fillStyle = p.color;
          const len = Math.min(9, Math.hypot(p.vx, p.vy) * 0.02);
          const a = Math.atan2(p.vy, p.vx);
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.r + len, p.r * 0.8, a, 0, TAU);
          ctx.fill();
          break;
        }
        case 1:     // chunk of meat
          ctx.globalAlpha = U.clamp01(t * 1.3);
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
          break;
        case 2:     // spark
          ctx.globalAlpha = U.clamp01(t * 1.6);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.r;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
          ctx.stroke();
          break;
        case 3:     // shard of ceramite / chitin
          ctx.globalAlpha = U.clamp01(t * 1.2);
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillRect(-p.r, -p.r * 0.45, p.r * 2, p.r * 0.9);
          ctx.restore();
          break;
        case 4:     // brass
          ctx.globalAlpha = U.clamp01(t * 1.4);
          ctx.fillStyle = p.color;
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillRect(-p.r, -p.r * 0.4, p.r * 2.2, p.r * 0.8);
          ctx.restore();
          break;
        case 5: {   // soft smoke / muzzle puff
          ctx.globalAlpha = U.clamp01(t * 0.7);
          const r = p.r * (1.5 - t * 0.5);
          const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          grd.addColorStop(0, p.color);
          grd.addColorStop(1, 'rgba(255,180,110,0)');
          ctx.fillStyle = grd;
          ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
          break;
        }
        case 7: {   // helmet
          ctx.globalAlpha = U.clamp01(t * 1.4);
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.ellipse(0, 0, 7.5, 6, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = '#7dff8a';
          ctx.fillRect(1.5, -2, 4.2, 1.8);
          ctx.fillRect(1.5, 0.6, 4.2, 1.8);
          ctx.restore();
          break;
        }
        case 6: {   // severed limb / torn plate
          ctx.globalAlpha = U.clamp01(t * 1.3);
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(-p.w * 0.5, -p.h * 0.5);
          ctx.lineTo(p.w * 0.5, -p.h * 0.28);
          ctx.lineTo(p.w * 0.5, p.h * 0.28);
          ctx.lineTo(-p.w * 0.5, p.h * 0.5);
          ctx.closePath();
          ctx.fill();
          // pale bone / claw at the severed end
          ctx.fillStyle = 'rgba(235,225,205,0.85)';
          ctx.fillRect(p.w * 0.5 - 2.4, -p.h * 0.22, 2.4, p.h * 0.44);
          ctx.restore();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}

/* ==========================================================================
   Renderer
   ========================================================================== */

/* Ichor stains in the marine's local frame (+x forward). The first six are
   stage 1, the next eight join at stage 2, and the rest at stage 3. Kept in
   drawing order so the armour darkens progressively rather than reshuffling. */
const BLOOD_STAINS = [
  { x: 5.4, y: -1.4, rx: 2.6, ry: 1.5, rot: 0.45, a: 0.95 },
  { x: 1.2, y: 4.6, rx: 2.9, ry: 1.7, rot: -0.35, a: 0.90 },
  { x: 6.2, y: 3.8, rx: 1.5, ry: 1.1, rot: 0.80, a: 0.85 },
  { x: -0.8, y: -11.2, rx: 2.3, ry: 1.7, rot: 0.20, a: 0.90 },
  { x: -4.8, y: -1.8, rx: 2.2, ry: 1.4, rot: -0.50, a: 0.85 },
  { x: 2.4, y: -5.2, rx: 1.9, ry: 1.3, rot: 0.60, a: 0.85 },
  { x: -1.8, y: 11.4, rx: 2.7, ry: 1.9, rot: -0.20, a: 0.92 },
  { x: 8.2, y: -3.4, rx: 1.7, ry: 1.1, rot: 0.30, a: 0.90 },
  { x: -2.8, y: 6.2, rx: 2.3, ry: 1.6, rot: 0.50, a: 0.88 },
  { x: 4.2, y: 6.4, rx: 2.1, ry: 1.4, rot: -0.60, a: 0.88 },
  { x: -4.2, y: -8.4, rx: 1.7, ry: 1.2, rot: 0.15, a: 0.85 },
  { x: -4.0, y: 8.6, rx: 1.8, ry: 1.3, rot: -0.25, a: 0.85 },
  { x: -10.2, y: 0.4, rx: 1.9, ry: 2.1, rot: 0.10, a: 0.80 },
  { x: 0.2, y: -7.6, rx: 1.5, ry: 1.0, rot: 0.70, a: 0.85 },
  { x: 5.2, y: 1.4, rx: 2.2, ry: 1.6, rot: -0.20, a: 0.95 },
  { x: -7.0, y: 4.6, rx: 2.5, ry: 1.9, rot: 0.60, a: 0.90 },
  { x: 6.4, y: 0.2, rx: 2.9, ry: 2.1, rot: 0.15, a: 0.95 },
  { x: 0.8, y: -13.0, rx: 2.3, ry: 1.5, rot: -0.40, a: 0.90 },
  { x: 0.2, y: 13.0, rx: 2.4, ry: 1.6, rot: 0.35, a: 0.90 },
  { x: -3.2, y: -6.8, rx: 1.9, ry: 1.4, rot: 0.20, a: 0.90 },
  { x: -3.0, y: 7.0, rx: 1.9, ry: 1.4, rot: -0.30, a: 0.90 },
  { x: -1.8, y: 0.2, rx: 3.2, ry: 2.3, rot: 0.10, a: 0.95 },
  { x: 7.4, y: 2.2, rx: 1.7, ry: 1.3, rot: 0.50, a: 0.90 },
  { x: 3.2, y: -3.4, rx: 2.1, ry: 1.5, rot: -0.45, a: 0.92 },
];

class Renderer {

  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.w = canvas.width;
    this.h = canvas.height;

    this.lightCanvas = U.makeCanvas(this.w, this.h);
    this.lctx = this.lightCanvas.getContext('2d');

    this.camX = 0; this.camY = 0;
    this.shakeX = 0; this.shakeY = 0;

    this.texDeck = U.tex.deck();
    this.texWall = U.tex.wall();
    this.texSide = U.tex.wallSide();
    this.texGrate = U.tex.grate();

    // structural damage: a handful of pre-baked crack and rubble stamps
    // picked per tile so a broken wall never looks tiled.
    this.cracks = [];
    this.rubble = [];
    for (let i = 0; i < 4; i++) {
      this.cracks.push(U.tex.wallCrack(11 + i * 17));
      this.rubble.push(U.tex.rubble(7 + i * 13));
    }

    this.patDeck = this.ctx.createPattern(this.texDeck, 'repeat');
    this.patWall = this.ctx.createPattern(this.texWall, 'repeat');
    this.patGrate = this.ctx.createPattern(this.texGrate, 'repeat');

    this.glows = {
      white: U.tex.glow(256, 'rgba(255,252,240,1)', 'rgba(220,230,255,0.30)'),
      amber: U.tex.glow(256, 'rgba(255,196,110,1)', 'rgba(255,140,40,0.28)'),
      xeno:  U.tex.glow(256, 'rgba(196,140,255,1)', 'rgba(120,60,220,0.26)'),
      green: U.tex.glow(256, 'rgba(150,255,200,1)', 'rgba(40,200,140,0.24)'),
      red:   U.tex.glow(256, 'rgba(255,90,70,1)', 'rgba(190,20,20,0.30)'),
    };

    this.ambient = 'rgb(64,70,88)';
    this.flicker = 0;
    this.hudPulse = 0;
    this.mouse = { x: this.w / 2, y: this.h / 2 };

    this.sprites = {};
    if (typeof window !== 'undefined' && typeof Image !== 'undefined' && window.SPRITE_ASSETS) {
      const keys = Object.keys(window.SPRITE_ASSETS);
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const src = window.SPRITE_ASSETS[key];
        if (!src) continue;
        const img = new Image();
        const meta = (window.SPRITE_META && window.SPRITE_META[key]) ||
          { cellW: 72, cellH: 72, cols: 6, rows: 8, drawSize: 72 };
        const entry = { img, ready: false, flash: null, meta };
        img.onload = () => {
          entry.ready = true;
          const fc = U.makeCanvas(img.naturalWidth || (meta.cellW * meta.cols),
            img.naturalHeight || (meta.cellH * meta.rows));
          const fx = fc.getContext('2d');
          fx.drawImage(img, 0, 0);
          fx.globalCompositeOperation = 'source-in';
          fx.fillStyle = '#ffffff';
          fx.fillRect(0, 0, fc.width, fc.height);
          entry.flash = fc;
        };
        img.src = src;
        this.sprites[key] = entry;
      }
    }

    this.uiAssets = {};
    if (typeof window !== 'undefined' && typeof Image !== 'undefined' && window.UI_ASSETS) {
      const uiKeys = Object.keys(window.UI_ASSETS);
      for (let i = 0; i < uiKeys.length; i++) {
        const key = uiKeys[i];
        const src = window.UI_ASSETS[key];
        if (!src) continue;
        const img = new Image();
        const meta = (window.UI_META && window.UI_META[key]) || null;
        const entry = { img, ready: false, meta };
        img.onload = () => { entry.ready = true; };
        img.src = src;
        this.uiAssets[key] = entry;
      }
    }
  }

  /** Bake per-level state (decal layer, ceiling lamps, ambient tint). */
  setLevel(g) {
    this.camX = this.camY = 0;
    this.ambient = ['rgb(72,78,96)', 'rgb(64,70,88)', 'rgb(52,60,74)', 'rgb(48,54,70)', 'rgb(44,48,64)'][U.clamp(g.level.index, 0, 4)];

    // ceiling lamps at every third open tile, jittered — reads as ship lighting
    this.lamps = [];
    for (let ty = 1; ty < g.h - 1; ty += 4) {
      for (let tx = 1; tx < g.w - 1; tx += 5) {
        const jt = tx + ((ty * 7) % 3);
        const jy = ty + ((tx * 5) % 2);
        if (jt >= g.w || jy >= g.h) continue;
        const t = g.tiles[jy * g.w + jt];
        if (t !== T_FLOOR && t !== T_GRATE) continue;
        this.lamps.push({ x: jt * TILE + 16, y: jy * TILE + 16, phase: Math.random() * 10, r: 150 + Math.random() * 60 });
      }
    }
  }

  /* ======================================================================
     Camera
     ====================================================================== */

  updateCamera(g, dt, snap) {
    const p = g.player;
    const lead = 0.16;
    let tx = p.x + (g.mouseWorld.x - p.x) * lead;
    let ty = p.y + (g.mouseWorld.y - p.y) * lead;

    if (g.level.w * TILE > this.w) tx = U.clamp(tx, this.w / 2, g.level.w * TILE - this.w / 2);
    else tx = g.level.w * TILE / 2;
    if (g.level.h * TILE > this.h) ty = U.clamp(ty, this.h / 2, g.level.h * TILE - this.h / 2);
    else ty = g.level.h * TILE / 2;

    if (snap) { this.camX = tx; this.camY = ty; }
    else {
      this.camX = U.damp(this.camX, tx, 9, dt);
      this.camY = U.damp(this.camY, ty, 9, dt);
    }

    const s = g.fx.shake;
    this.shakeX = U.rand(-s, s);
    this.shakeY = U.rand(-s, s);

    if (typeof PAD !== 'undefined' && PAD.mode === 'pad' && g.player) {
      const a = g.padAim == null ? p.aim : g.padAim;
      g.mouseWorld.x = p.x + Math.cos(a) * 480;
      g.mouseWorld.y = p.y + Math.sin(a) * 480;
    } else {
      g.mouseWorld.x = this.camX + (this.mouse.x - this.w / 2);
      g.mouseWorld.y = this.camY + (this.mouse.y - this.h / 2);
    }
  }

  get ox() { return -this.camX + this.w / 2 + this.shakeX; }
  get oy() { return -this.camY + this.h / 2 + this.shakeY; }

  /* ======================================================================
     Frame
     ====================================================================== */

  frame(g, dt) {
    const ctx = this.ctx;
    this.g = g;

    this.updateCamera(g, dt, false);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.w, this.h);

    ctx.save();
    ctx.translate(this.ox | 0, this.oy | 0);

    this.drawDeck(g);
    if (g.fx.decals) ctx.drawImage(g.fx.decals, 0, 0);
    this.drawRubble(g);
    this.drawCorpses(g);
    this.drawRemains(g);
    this.drawVisionCones(g);
    this.drawWalls(g);
    if (g.fx.wallDecals) ctx.drawImage(g.fx.wallDecals, 0, 0);
    this.drawVents(g);
    this.drawVentCovers(g);
    this.drawObjects(g, dt);
    g.fx.drawParticles(ctx);
    this.drawRings(g);
    this.drawProjectiles(g);
    this.drawXenos(g);
    this.drawNests(g);
    this.drawBossHealth(g);
    this.drawPlayer(g);
    this.drawFloaters(g);

    ctx.restore();

    this.drawLighting(g, dt);
    this.drawPost(g);
    this.drawSlowmoReady(g);
    this.drawHUD(g);
  }

  /* ------------------------------------------------------------------ deck */

  drawDeck(g) {
    const ctx = this.ctx;
    const x0 = Math.max(0, ((this.camX - this.w / 2) / TILE | 0) - 1);
    const x1 = Math.min(g.w - 1, ((this.camX + this.w / 2) / TILE | 0) + 1);
    const y0 = Math.max(0, ((this.camY - this.h / 2) / TILE | 0) - 1);
    const y1 = Math.min(g.h - 1, ((this.camY + this.h / 2) / TILE | 0) + 1);

    const pat = this.patDeck;
    const patG = this.patGrate;

    // base plating across the whole visible span
    ctx.fillStyle = pat;
    ctx.fillRect(x0 * TILE, y0 * TILE, (x1 - x0 + 1) * TILE, (y1 - y0 + 1) * TILE);

    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = g.tiles[ty * g.w + tx];
        const px = tx * TILE, py = ty * TILE;
        if (t === T_GRATE) {
          ctx.fillStyle = patG;
          ctx.fillRect(px, py, TILE, TILE);
        } else if (t === T_RUBBLE) {
          ctx.drawImage(this.rubble[(tx * 7 + ty * 13) & 3], px, py, TILE, TILE);
        } else if (t === T_VOID) {
          ctx.fillStyle = '#04060a';
          ctx.fillRect(px, py, TILE, TILE);
        }
      }
    }
  }

  /** Loose bulkhead chunks that have fallen onto adjacent floor tiles. */
  drawRubble(g) {
    const bits = g.rubble;
    if (!bits || !bits.length) return;
    const ctx = this.ctx;
    for (let i = 0; i < bits.length; i++) {
      const r = bits[i];
      const k = U.clamp01((g.time - r.born) / r.settle);
      const drop = 1 - (1 - k) * (1 - k);
      const x = r.sx + (r.x - r.sx) * drop;
      const y = r.sy + (r.y - r.sy) * drop;
      const scale = 0.55 + 0.45 * drop;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(r.rot);
      ctx.scale(scale, scale);
      ctx.globalAlpha = 0.3 + 0.7 * drop;
      // dust shadow
      ctx.fillStyle = 'rgba(5,7,10,0.38)';
      ctx.beginPath();
      ctx.ellipse(0, r.h * 0.55, r.w * 0.72, r.h * 0.62, 0, 0, TAU);
      ctx.fill();
      // broken plate
      ctx.fillStyle = r.color;
      ctx.fillRect(-r.w / 2, -r.h / 2, r.w, r.h);
      ctx.fillStyle = 'rgba(255,244,226,0.14)';
      ctx.fillRect(-r.w / 2, -r.h / 2, r.w, Math.max(0.5, r.h * 0.22));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** Faded chainsword corpses; a whole body, no split animation. */
  drawCorpses(g) {
    const bits = g.corpses;
    if (!bits || !bits.length) return;
    const ctx = this.ctx;
    for (let i = 0; i < bits.length; i++) {
      const c = bits[i];
      const d = c.def, r = c.r;
      ctx.save();
      ctx.translate(c.x, c.y);

      // contact shadow and a dark pool under the body
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.45, r * 1.35, r * 0.78, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(52,22,72,0.14)';
      ctx.beginPath();
      ctx.ellipse(0, r * 0.2, r * 1.8, r * 1.08, 0, 0, TAU);
      ctx.fill();

      const deadKey = c.type ? ('xeno_dead_' + c.type) : null;
      const spr = deadKey && this.sprites && this.sprites[deadKey] && this.sprites[deadKey].ready
        ? this.sprites[deadKey] : null;
      ctx.globalAlpha = c.alpha;
      if (spr) {
        const m = spr.meta;
        const ds = m.drawSize || m.cellW;
        const row = ((Math.round(c.facing / (Math.PI / 4)) % 8) + 8) % 8;
        const prevSmooth = ctx.imageSmoothingEnabled;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(spr.img, 0, row * m.cellH, m.cellW, m.cellH,
          Math.round(-ds / 2), Math.round(-ds / 2), ds, ds);
        ctx.imageSmoothingEnabled = prevSmooth;
      } else {
        ctx.rotate(c.facing);
        this.drawDeadXenoBody(ctx, d, r);
      }

      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /** The simplified dead silhouette left on the deck, eyes dark. */
  drawDeadXenoBody(ctx, d, r) {
    ctx.lineCap = 'round';

    // Six limbs, splayed and still.
    ctx.strokeStyle = d.carapace;
    ctx.lineWidth = Math.max(1.4, r * 0.15);
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < 3; k++) {
        const base = (k - 1) * r * 0.55;
        ctx.beginPath();
        ctx.moveTo(base, s * r * 0.35);
        ctx.lineTo(base + (k - 1) * r * 0.28, s * r * 1.35);
        ctx.lineTo(base + (k - 1) * r * 0.42 - 2, s * r * 2.0);
        ctx.stroke();
      }
    }

    // abdomen / tail
    ctx.fillStyle = d.carapace;
    ctx.beginPath();
    ctx.ellipse(-r * 0.95, 0, r * 0.85, r * 0.62, 0, 0, TAU);
    ctx.fill();

    // thorax
    ctx.fillStyle = d.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.2, r * 0.78, 0, 0, TAU);
    ctx.fill();

    // carapace and a dull highlight
    ctx.fillStyle = d.carapace;
    ctx.beginPath();
    ctx.ellipse(-r * 0.15, 0, r * 0.85, r * 0.66, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.15, -r * 0.25, r * 0.7, r * 0.16, 0, 0, TAU);
    ctx.fill();

    // limp talons
    ctx.strokeStyle = d.claw;
    ctx.lineWidth = Math.max(1.3, r * 0.13);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(r * 0.5, s * r * 0.55);
      ctx.quadraticCurveTo(r * 1.5, s * r * 0.72, r * 1.8, s * r * 0.3);
      ctx.stroke();
    }

    // head and slack mandibles
    ctx.fillStyle = d.carapace;
    ctx.beginPath();
    ctx.ellipse(r * 1.25, 0, r * 0.55, r * 0.44, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = d.claw;
    ctx.lineWidth = Math.max(1, r * 0.1);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(r * 1.6, s * r * 0.25);
      ctx.lineTo(r * 1.94, s * r * 0.5);
      ctx.stroke();
    }

    // empty sockets — no red eye glow on a corpse
    ctx.fillStyle = 'rgba(8,4,12,0.75)';
    ctx.beginPath(); ctx.arc(r * 1.45, -r * 0.22, Math.max(1.2, r * 0.13), 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 1.45, r * 0.22, Math.max(1.2, r * 0.13), 0, TAU); ctx.fill();

    // the tyrant's crown, still attached to the head
    if (d.boss) {
      ctx.strokeStyle = d.claw;
      ctx.lineWidth = Math.max(2, r * 0.12);
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.moveTo(r * 1.0, s * r * 0.4);
        ctx.quadraticCurveTo(r * 1.25, s * r * 1.4, r * 0.3, s * r * 1.7);
        ctx.stroke();
      }
    }
  }

  /** Bolter-blown chunks, faded so a long firefight does not bury the deck. */
  drawRemains(g) {
    const bits = g.remains;
    if (!bits || !bits.length) return;
    const ctx = this.ctx;
    for (let i = 0; i < bits.length; i++) {
      const p = bits[i];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;

      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.beginPath();
      ctx.ellipse(1, p.h * 0.65, p.w * 0.5, p.h * 0.44, 0, 0, TAU);
      ctx.fill();

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(-p.w * 0.5, -p.h * 0.38);
      ctx.lineTo(-p.w * 0.15, -p.h * 0.55);
      ctx.lineTo(p.w * 0.5, -p.h * 0.2);
      ctx.lineTo(p.w * 0.42, p.h * 0.35);
      ctx.lineTo(-p.w * 0.1, p.h * 0.55);
      ctx.lineTo(-p.w * 0.55, p.h * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,5,14,0.35)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.fillStyle = 'rgba(238,228,210,0.22)';
      ctx.fillRect(-p.w * 0.32, -p.h * 0.5, p.w * 0.64, Math.max(0.6, p.h * 0.18));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawWalls(g) {
    const ctx = this.ctx;
    const x0 = Math.max(0, ((this.camX - this.w / 2) / TILE | 0) - 1);
    const x1 = Math.min(g.w - 1, ((this.camX + this.w / 2) / TILE | 0) + 1);
    const y0 = Math.max(0, ((this.camY - this.h / 2) / TILE | 0) - 1);
    const y1 = Math.min(g.h - 1, ((this.camY + this.h / 2) / TILE | 0) + 1);

    const pat = this.patWall;

    ctx.fillStyle = pat;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = g.tiles[ty * g.w + tx];
        if (t !== T_WALL && t !== T_WALL_D) continue;
        const px = tx * TILE, py = ty * TILE;
        ctx.fillRect(px, py, TILE, TILE);
        if (t === T_WALL_D) ctx.drawImage(this.cracks[(tx * 5 + ty * 11) & 3], px, py, TILE, TILE);
      }
    }

    // Give the walls a fake top edge: dark lip on faces that meet open deck.
    ctx.lineWidth = 3;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const wt = g.tiles[ty * g.w + tx];
        if (wt !== T_WALL && wt !== T_WALL_D) continue;
        const px = tx * TILE, py = ty * TILE;
        const south = !this.isWall(g, tx, ty + 1);
        const east = !this.isWall(g, tx + 1, ty);
        if (south) {
          ctx.fillStyle = 'rgba(0,0,0,0.85)';
          ctx.fillRect(px, py + TILE - 5, TILE, 5);
          ctx.fillStyle = 'rgba(255,255,255,0.07)';
          ctx.fillRect(px, py + TILE - 6, TILE, 1);
        }
        if (east) {
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(px + TILE - 4, py, 4, TILE);
        }
      }
    }
  }

  drawVentCovers(g) {
    if (!g.vents) return;
    const ctx = this.ctx;
    for (let i = 0; i < g.vents.length; i++) {
      const c = g.vents[i].cover;
      if (!c) continue;
      const lift = c.lift || 0;
      const scale = 1 + lift * 0.24;

      // Shadow drops away from the plate while it is still in the air.
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.44)';
      ctx.beginPath();
      ctx.ellipse(c.x + 3 + lift * 7, c.y + 4 + lift * 7,
        12 * scale, 8 * scale, c.rot, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.scale(scale, scale);
      this.drawVentGrate(ctx);
      ctx.restore();
    }
  }

  drawVentGrate(ctx) {
    // The loose cover and the closed wall grille share one grey-bar asset.
    ctx.fillStyle = '#141a21';
    ctx.fillRect(-4, -13, 8, 26);
    ctx.strokeStyle = '#5b6674';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(-3.5, -12.5, 7, 25);

    for (let k = 0; k < 7; k++) {
      const y = -10.2 + k * 3.4;
      ctx.fillStyle = '#707b89';
      ctx.fillRect(-3.2, y, 6.4, 1.35);
      ctx.fillStyle = '#b4bdc9';
      ctx.fillRect(-3.2, y, 6.4, 0.45);
    }

    ctx.fillStyle = '#3d4753';
    ctx.fillRect(-3.6, -1.2, 7.2, 2.4);
    ctx.fillStyle = '#8b96a4';
    ctx.fillRect(-3.2, -0.9, 6.4, 0.55);

    ctx.fillStyle = '#b7c0ca';
    ctx.beginPath(); ctx.arc(0, -11.1, 0.9, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 11.1, 0.9, 0, TAU); ctx.fill();

    ctx.fillStyle = '#2c343f';
    ctx.fillRect(-2.5, -14.2, 5, 1.8);
    ctx.fillRect(-2.5, 12.4, 5, 1.8);
  }

  drawVentHole(ctx, v, pulse) {
    const hole = () => {
      ctx.beginPath();
      ctx.moveTo(11.5, -13.5);
      ctx.lineTo(14.5, -12.2);
      ctx.lineTo(17.8, -13.4);
      ctx.lineTo(20.2, -11.3);
      ctx.lineTo(19.1, -8.2);
      ctx.lineTo(21.0, -5.4);
      ctx.lineTo(19.8, -2.3);
      ctx.lineTo(21.8, 0.7);
      ctx.lineTo(19.8, 3.7);
      ctx.lineTo(21.1, 6.6);
      ctx.lineTo(19.7, 9.6);
      ctx.lineTo(20.5, 13.1);
      ctx.lineTo(17.0, 12.3);
      ctx.lineTo(14.2, 13.5);
      ctx.lineTo(11.5, 13.5);
      ctx.closePath();
    };

    hole();
    ctx.fillStyle = '#020305';
    ctx.fill();

    ctx.save();
    hole();
    ctx.clip();
    const glow = ctx.createRadialGradient(16, 0, 1, 16, 0, 15);
    const hot = 0.18 + v.open * 0.30 + pulse * 0.05;
    glow.addColorStop(0, `rgba(255,116,64,${hot})`);
    glow.addColorStop(0.55, `rgba(162,52,130,${0.12 + v.open * 0.18})`);
    glow.addColorStop(1, 'rgba(48,8,36,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(9, -16, 15, 32);

    // Keep the centre genuinely black: the throat is a hole, not a lamp.
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.beginPath();
    ctx.ellipse(17.2, 0, 3.1, 8.8, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Ichor and torn metal around the lip.
    hole();
    ctx.strokeStyle = '#7a8593';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(154,105,54,0.38)';
    ctx.lineWidth = 2.1;
    ctx.stroke();

    ctx.fillStyle = '#46515f';
    ctx.beginPath(); ctx.moveTo(18.4, -10.2); ctx.lineTo(20.8, -8.6); ctx.lineTo(19.1, -6.8); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(19.1, 8.1); ctx.lineTo(21.2, 9.5); ctx.lineTo(19.5, 11.4); ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#3d4754';
    ctx.fillRect(19.4, -15, 3.4, 2.4);
    ctx.fillRect(19.4, 12.6, 3.4, 2.4);

    ctx.strokeStyle = 'rgba(138,73,186,0.58)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(13.4, 10.5);
    ctx.quadraticCurveTo(12.8, 14, 13.6, 16);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(17.4, 12.2);
    ctx.quadraticCurveTo(17.8, 15, 17.2, 16.8);
    ctx.stroke();
  }

  drawVents(g) {
    if (!g.vents) return;
    const ctx = this.ctx;
    for (let i = 0; i < g.vents.length; i++) {
      const v = g.vents[i];
      const t = g.tiles[v.ty * g.w + v.tx];
      if (t !== T_WALL && t !== T_WALL_D) continue;

      const pulse = 0.5 + 0.5 * Math.sin(g.time * 3.6 + v.seed);
      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.rotate(Math.atan2(v.dy, v.dx));

      // Recessed frame, bolted into the wall plate. Local +x faces the room.
      ctx.fillStyle = '#070a0e';
      ctx.fillRect(10, -14, 10, 28);
      ctx.strokeStyle = '#4e5967';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(10.5, -13.5, 9, 27);
      ctx.strokeStyle = '#8c6d3a';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(10.5, -13); ctx.lineTo(10.5, 13);
      ctx.stroke();

      if (v.triggered) {
        this.drawVentHole(ctx, v, pulse);
      } else {
        ctx.save();
        ctx.translate(16, 0);
        this.drawVentGrate(ctx);
        ctx.restore();
      }

      // Bolts on the wall-side flange.
      ctx.fillStyle = '#6f7a88';
      ctx.beginPath(); ctx.arc(11.4, -11.5, 1.25, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(11.4, 11.5, 1.25, 0, TAU); ctx.fill();

      // A single red service lamp gives the ambush away a heartbeat early.
      if (!v.triggered) {
        ctx.fillStyle = `rgba(255,${64 + pulse * 54 | 0},42,${0.45 + pulse * 0.5})`;
        ctx.beginPath();
        ctx.arc(18.2, 0, 1.5 + pulse * 0.7, 0, TAU);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  isWall(g, tx, ty) {
    if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) return true;
    const t = g.tiles[ty * g.w + tx];
    return t === T_WALL || t === T_WALL_D || t === T_VOID;
  }

  /* -------------------------------------------------------- vision cones */

  drawVisionCones(g) {
    // Drawn late and additively elsewhere; here we only reserve the shapes
    // for the post-light pass.
  }

  /** Called after the light multiply so cones read clearly on dark deck. */
  drawConesPost(g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(this.ox | 0, this.oy | 0);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || x.birth > 0) continue;
      const r = x.def.sight * 0.55;
      const hunt = x.state === 'hunt';
      const col = hunt ? 'rgba(255,60,60,' : (x.state === 'investigate' ? 'rgba(255,170,60,' : 'rgba(130,80,255,');
      const alpha = hunt ? 0.13 : 0.075;
      const grd = ctx.createRadialGradient(x.x, x.y, 4, x.x, x.y, r);
      grd.addColorStop(0, col + alpha + ')');
      grd.addColorStop(0.7, col + (alpha * 0.45) + ')');
      grd.addColorStop(1, col + '0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.moveTo(x.x, x.y);
      ctx.arc(x.x, x.y, r, x.facing - x.def.fov / 2, x.facing + x.def.fov / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  /** Called after the light multiply so the melta lance burns over the dark. */
  drawBeams(g) {
    const ctx = this.ctx;
    const beams = g.fx.beams;
    if (!beams) return;
    ctx.save();
    ctx.translate(this.ox | 0, this.oy | 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < beams.length; i++) {
      const b = beams[i];
      if (b.dur <= 0) continue;
      const k = 1 - b.t / b.dur;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);

      // outer heat halo
      ctx.globalAlpha = k * 0.5;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.w * 2.4 * (0.5 + k * 0.5);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(b.len, 0); ctx.stroke();

      // white-hot core
      ctx.globalAlpha = k;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = b.w * (0.4 + k * 0.6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(b.len, 0); ctx.stroke();

      // bloom where it lands
      const r = b.w * 4 * k + 6;
      const grd = ctx.createRadialGradient(b.len, 0, 0, b.len, 0, r);
      grd.addColorStop(0, 'rgba(255,255,255,' + (0.9 * k).toFixed(3) + ')');
      grd.addColorStop(0.4, U.hexToRgba(b.color, 0.5 * k));
      grd.addColorStop(1, U.hexToRgba(b.color, 0));
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(b.len, 0, r, 0, TAU); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }

  /* ------------------------------------------------------------- objects */

  drawObjects(g, dt) {
    const ctx = this.ctx;

    for (let i = 0; i < g.doors.length; i++) this.drawDoor(ctx, g.doors[i]);
    for (let i = 0; i < g.pickups.length; i++) {
      const p = g.pickups[i];
      if (!p.taken) this.drawPickup(ctx, g, p);
    }
  }

  drawDoor(ctx, d) {
    const open = d.slide;
    const w = 6, half = TILE / 2;
    const jx = d.jolt ? U.rand(-1, 1) * d.jolt * 2 : 0;
    ctx.save();
    ctx.translate(d.x + jx, d.y);

    // frame
    ctx.fillStyle = '#0e131a';
    if (d.axis === 'h') ctx.fillRect(-half, -half, TILE, TILE);
    else ctx.fillRect(-half, -half, TILE, TILE);

    ctx.fillStyle = d.broken ? '#1a2029' : '#2c3644';
    if (d.axis === 'h') {
      // Both leaves retract outwards into the jambs; at slide=1 they vanish.
      const off = open * half;
      ctx.fillRect(-half, -half + 3, half - off, TILE - 6);
      ctx.fillRect(off, -half + 3, half - off, TILE - 6);
    } else {
      const off = open * half;
      ctx.fillRect(-half + 3, -half, TILE - 6, half - off);
      ctx.fillRect(-half + 3, off, TILE - 6, half - off);
    }

    if (!d.broken) {
      // hazard chevrons fade with the leaves so an open door reads as clear
      ctx.globalAlpha = 0.5 * (1 - open);
      ctx.fillStyle = '#f0a020';
      if (d.axis === 'h') {
        for (let i = -half; i < half; i += 8) ctx.fillRect(i, -2, 4, 4);
      } else {
        for (let i = -half; i < half; i += 8) ctx.fillRect(-2, i, 4, 4);
      }
      ctx.globalAlpha = 1;
      // status light
      const col = d.open ? '#6dff9e' : '#ff4d4d';
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.85 + Math.sin(performance.now() / 300) * 0.15;
      ctx.beginPath();
      ctx.arc(d.axis === 'h' ? -half + 6 : 0, d.axis === 'h' ? 0 : -half + 6, 2.2, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  drawPickup(ctx, g, p) {
    const info = PICKUP_INFO[p.kind];
    const bob = Math.sin(p.bob) * 2.5;
    ctx.save();
    ctx.translate(p.x, p.y + bob);

    ctx.globalAlpha = 0.35 + Math.sin(p.bob * 1.4) * 0.12;
    const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, 22);
    grd.addColorStop(0, U.hexToRgba(info.color, 0.55));
    grd.addColorStop(1, U.hexToRgba(info.color, 0));
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = info.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, TAU); ctx.stroke();

    ctx.translate(0, -bob * 0.4);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = info.color;
    ctx.strokeStyle = '#0a0d12';
    ctx.lineWidth = 1.2;
    switch (p.kind) {
      case 'sword':
        ctx.fillRect(-8, -2.4, 16, 4.8);
        ctx.fillStyle = '#0a0d12';
        for (let i = -7; i < 8; i += 3) ctx.fillRect(i, -3.4, 1.4, 6.8);
        break;
      case 'bolter':
        ctx.fillRect(-7, -3, 14, 6);
        ctx.fillRect(-2, 2, 4, 5);
        ctx.fillStyle = '#0a0d12';
        ctx.fillRect(4, -1.5, 5, 3);
        break;
      case 'melta':
        ctx.fillRect(-8, -3.4, 16, 6.8);
        ctx.fillStyle = '#0a0d12';
        ctx.fillRect(3, -4.6, 5, 3);
        ctx.fillRect(-5, 1, 8, 2);
        break;
      case 'meltaAmmo':
        ctx.fillRect(-4.5, -7, 9, 14);
        ctx.fillStyle = '#0a0d12';
        ctx.fillRect(-4.5, -2, 9, 2.5);
        ctx.fillRect(-1.5, -9, 3, 2);
        break;
      case 'ammo':
        ctx.fillRect(-5, -7, 10, 14);
        ctx.fillStyle = '#2a2010';
        ctx.fillRect(-5, -1, 10, 2);
        break;
      case 'flak':
        ctx.fillRect(-6, -8, 12, 16);
        ctx.fillStyle = '#0a0d12';
        ctx.fillRect(-6, -3, 12, 2);
        ctx.fillRect(-6, 3, 12, 2);
        break;
    }
    ctx.restore();
  }

  /* ------------------------------------------------------------- xenos */

  drawXenos(g) {
    const ctx = this.ctx;
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead) continue;

      // leap telegraph: a growing warning ring and a dashed line to the marine
      if (x.pounceWind > 0) {
        const wind = x.def.pounce ? x.def.pounce.wind : 0.55;
        const k = 1 - U.clamp01(x.pounceWind / wind);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28 + k * 0.5;
        ctx.strokeStyle = '#ff2d55';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(x.x, x.y, x.r + 10 + k * 30, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 0.12 + k * 0.3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(x.x, x.y); ctx.lineTo(g.player.x, g.player.y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      this.drawXeno(ctx, g, x);
    }
  }

  drawXeno(ctx, g, x) {
    const key = 'xeno_' + x.type;
    const spr = this.sprites && this.sprites[key] && this.sprites[key].ready ? this.sprites[key] : null;
    if (spr) return this.drawXenoSprite(ctx, g, x, spr);
    switch (x.type) {
      case 'gaunt':      return this.drawGaunt(ctx, g, x);
      case 'hormagaunt': return this.drawHormagaunt(ctx, g, x);
      case 'ripper':     return this.drawRipperSwarm(ctx, g, x);
      // Warriors, carnifexes and the hive tyrant use the original silhouette.
      case 'warrior':    return this.drawXenoOriginal(ctx, g, x);
      default:           return this.drawXenoOriginal(ctx, g, x);
    }
  }

  drawXenoSprite(ctx, g, x, spr) {
    const scale = this.xenoScale(x);
    ctx.save();
    ctx.translate(x.x, x.y);
    if (x.type === 'ripper') this.drawXenoShadow(ctx, x, 1.9, 0.98);
    else if (x.type === 'hormagaunt') this.drawXenoShadow(ctx, x, 1.1, 0.56);
    else this.drawXenoShadow(ctx, x);

    if (x.def.boss) {
      ctx.save();
      ctx.rotate(x.facing);
      ctx.globalAlpha = (x.lockedOn ? 0.7 : 0.45) + Math.sin(g.time * 4 + x.stepPhase) * 0.25;
      ctx.strokeStyle = '#c98cff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, x.r * 1.5, x.r * 1.15, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    const row = ((Math.round(x.facing / (Math.PI / 4)) % 8) + 8) % 8;
    let col = 0;
    if (x.pounceWind > 0) col = 3;
    else if (x.pounceAir > 0) col = 4;
    else if (x.attackAnim > 0) {
      const dur = x.attackDur || 0.285;
      const t = 1 - x.attackAnim / dur;
      if (t < 0.055 / 0.285) col = 3;
      else if (t < 0.155 / 0.285) col = 4;
      else col = 5;
    } else if (x.def.ranged && x.state === 'hunt' && x.fireCd > 0 && x.fireCd < 0.08) {
      col = 3;
    } else if (Math.hypot(x.vx, x.vy) > 10) {
      const walkSeq = [1, 0, 2, 0];
      col = walkSeq[Math.floor((x.walkPhase || 0) * 4) & 3];
    }

    if (scale !== 1) ctx.scale(scale, scale);
    const m = spr.meta;
    const ds = m.drawSize || m.cellW;
    const srcImg = (x.hurtFlash > 0.4 && spr.flash) ? spr.flash : spr.img;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcImg, col * m.cellW, row * m.cellH, m.cellW, m.cellH,
      Math.round(-ds / 2), Math.round(-ds / 2), ds, ds);
    ctx.imageSmoothingEnabled = prevSmooth;
    ctx.restore();
    this.drawXenoOverlays(ctx, g, x);
  }

  xenoScale(x) {
    return x.birth > 0 ? U.clamp01(1 - x.birth / 0.34) : 1;
  }

  xenoPalette(x) {
    const flash = x.hurtFlash;
    return {
      body: flash > 0.4 ? '#ffffff' : x.def.body,
      cara: flash > 0.4 ? '#ffd0d0' : x.def.carapace,
      claw: flash > 0.4 ? '#ffffff' : x.def.claw,
    };
  }

  drawXenoShadow(ctx, x, sx, sy) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, x.r * 0.45, x.r * (sx || 1.05), x.r * (sy || 0.6), 0, 0, TAU);
    ctx.fill();
  }

  drawInsectLegs(ctx, r, color, legSwing, width, reach, bend) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < 3; k++) {
        const base = (k - 1) * r * 0.55;
        const swing = legSwing * (k === 1 ? -1 : 1) * (s > 0 ? 1 : -1) * 0.9;
        ctx.beginPath();
        ctx.moveTo(base, s * r * 0.35);
        ctx.lineTo(base + swing * r * 0.7, s * r * 1.25);
        ctx.lineTo(base + swing * r * 1.1 - (bend == null ? 3 : bend), s * r * (reach || 1.9));
        ctx.stroke();
      }
    }
  }

  drawXenoOverlays(ctx, g, x) {
    if (x.maxHp > 1 && x.hp < x.maxHp && !x.def.boss) {
      const w = x.r * 2, hp = x.hp / x.maxHp;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(x.x - w / 2, x.y - x.r - 9, w, 3);
      ctx.fillStyle = '#ff5a4d';
      ctx.fillRect(x.x - w / 2, x.y - x.r - 9, w * hp, 3);
    }
    if (x.state === 'hunt' && x.mood > 0.6) {
      ctx.fillStyle = '#ff3b30';
      ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', x.x, x.y - x.r - 12);
      ctx.textAlign = 'left';
    }
  }

  /** Termagant: the original insectile body, but with short, stubby talons. */
  drawGaunt(ctx, g, x) {
    const d = x.def, r = x.r;
    const pal = this.xenoPalette(x);
    const scale = this.xenoScale(x);
    const gait = Math.sin(x.stepPhase) * (0.35 + x.mood * 0.6);
    const moveAmt = U.clamp01(Math.hypot(x.vx, x.vy) / 120);
    const legSwing = gait * moveAmt;

    ctx.save();
    ctx.translate(x.x, x.y);
    this.drawXenoShadow(ctx, x);
    ctx.rotate(x.facing);
    ctx.scale(scale, scale);

    this.drawInsectLegs(ctx, r, pal.cara, legSwing, Math.max(1.4, r * 0.16), 1.85, 3);

    // abdomen and low thorax
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(-r * 0.95, 0, r * 0.82, r * 0.55, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = pal.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.12, r * 0.7, 0, 0, TAU);
    ctx.fill();

    // carapace and highlight
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(-r * 0.12, 0, r * 0.8, r * 0.56, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.12, -r * 0.22, r * 0.64, r * 0.14, 0, 0, TAU);
    ctx.fill();

    // short scything talons
    ctx.strokeStyle = pal.claw;
    ctx.lineWidth = Math.max(1.4, r * 0.14);
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(r * 0.45, s * r * 0.5);
      ctx.quadraticCurveTo(r * 0.82, s * r * 0.66, r * 1.1 + legSwing * 1.4, s * r * 0.24);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r * 0.55, s * r * 0.58);
      ctx.lineTo(r * 0.86, s * r * 0.48);
      ctx.stroke();
    }

    // small head and short mandibles
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(r * 1.08, 0, r * 0.48, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = pal.claw;
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(r * 1.35, s * r * 0.2);
      ctx.lineTo(r * 1.55, s * r * 0.34 + Math.sin(g.time * 9 + x.stepPhase) * 1.2);
      ctx.stroke();
    }

    const eyeGlow = x.state === 'hunt' ? 1 : 0.55;
    ctx.fillStyle = d.eye;
    ctx.globalAlpha = eyeGlow;
    ctx.beginPath(); ctx.arc(r * 1.34, -r * 0.18, Math.max(1.2, r * 0.12), 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 1.34, r * 0.18, Math.max(1.2, r * 0.12), 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore();
    this.drawXenoOverlays(ctx, g, x);
  }

  /** Hormagaunt: a narrow, whip-thin body under oversized scything talons. */
  drawHormagaunt(ctx, g, x) {
    const d = x.def, r = x.r;
    const pal = this.xenoPalette(x);
    const scale = this.xenoScale(x);
    const gait = Math.sin(x.stepPhase) * (0.35 + x.mood * 0.6);
    const moveAmt = U.clamp01(Math.hypot(x.vx, x.vy) / 120);
    const legSwing = gait * moveAmt;

    ctx.save();
    ctx.translate(x.x, x.y);
    this.drawXenoShadow(ctx, x, 1.1, 0.56);
    ctx.rotate(x.facing);
    ctx.scale(scale, scale);

    this.drawInsectLegs(ctx, r, pal.cara, legSwing, Math.max(1.2, r * 0.13), 2.05, 3);

    // long, slim abdomen and thorax
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(-r * 1.05, 0, r * 0.95, r * 0.4, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = pal.body;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.25, r * 0.5, 0, 0, TAU);
    ctx.fill();

    // narrow carapace and dorsal ridge
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(-r * 0.15, 0, r * 0.9, r * 0.36, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(0.8, r * 0.055);
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, 0);
    ctx.lineTo(r * 0.55, 0);
    ctx.stroke();

    // oversized scything talons: a long upper blade and a hooked lower one
    ctx.strokeStyle = pal.claw;
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      ctx.lineWidth = Math.max(2, r * 0.23);
      ctx.beginPath();
      ctx.moveTo(r * 0.42, s * r * 0.32);
      ctx.quadraticCurveTo(r * 1.6, s * r * 0.75,
        r * 2.42 + legSwing * 2.4, s * r * 0.02);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.4, r * 0.15);
      ctx.beginPath();
      ctx.moveTo(r * 0.5, s * r * 0.48);
      ctx.quadraticCurveTo(r * 1.3, s * r * 1.05, r * 1.84, s * r * 0.9);
      ctx.stroke();
    }

    // narrow, forward-thrust head
    ctx.fillStyle = pal.cara;
    ctx.beginPath();
    ctx.ellipse(r * 1.18, 0, r * 0.52, r * 0.32, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = pal.claw;
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(r * 1.5, s * r * 0.16);
      ctx.quadraticCurveTo(r * 1.82, s * r * 0.34, r * 1.98, s * r * 0.5);
      ctx.stroke();
    }

    const eyeGlow = x.state === 'hunt' ? 1 : 0.6;
    ctx.fillStyle = d.eye;
    ctx.globalAlpha = eyeGlow;
    ctx.beginPath(); ctx.arc(r * 1.4, -r * 0.16, Math.max(1.2, r * 0.13), 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 1.4, r * 0.16, Math.max(1.2, r * 0.13), 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore();
    this.drawXenoOverlays(ctx, g, x);
  }

  /**
   * Ripper: the single body is replaced by five little rippers that orbit,
   * jostle and scurry as one moving cluster. The collision body is unchanged.
   */
  drawRipperSwarm(ctx, g, x) {
    const d = x.def, r = x.r;
    const pal = this.xenoPalette(x);
    const scale = this.xenoScale(x);
    const moveAmt = U.clamp01(Math.hypot(x.vx, x.vy) / 90);
    const cf = Math.cos(x.facing), sf = Math.sin(x.facing);

    ctx.save();
    ctx.translate(x.x, x.y);
    this.drawXenoShadow(ctx, x, 1.9, 0.98);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';

    // The pack is loose, not a rigid ring: each ripper sits on its own lane,
    // drifts against its neighbours and changes gait at its own rhythm.
    const miniR = r * 0.54;
    const pack = [
      { f: 1.25, s: -0.62 },
      { f: 0.78, s: 0.82 },
      { f: -0.10, s: -1.02 },
      { f: -0.62, s: 0.76 },
      { f: -1.28, s: -0.18 },
    ];
    const bits = [];
    for (let i = 0; i < 5; i++) {
      const wobA = g.time * (4.1 + i * 0.43) + x.stepPhase * (1.0 + i * 0.11) + i * 2.3;
      const wobB = g.time * (5.7 + i * 0.37) + x.stepPhase * 0.8 + i * 1.7;
      const scurry = 0.14 + moveAmt * 0.30;
      const f = pack[i].f + Math.sin(wobA) * scurry + Math.sin(wobB * 1.7) * 0.05;
      const s = pack[i].s + Math.cos(wobB) * scurry * 1.2;
      const ox = (cf * f - sf * s) * r;
      const oy = (sf * f + cf * s) * r;
      const mr = miniR * (0.9 + 0.1 * Math.sin(i * 1.7 + x.stepPhase));
      bits.push({
        ox, oy, mr, i,
        face: x.facing + Math.sin(wobA * 1.3 + i * 1.2) * 0.72 + (i - 2) * 0.08,
        legPhase: g.time * (8.4 + i * 0.62) + x.stepPhase * (1.15 + i * 0.07) + i * 2.2,
        bob: Math.sin(wobA * 2.1 + i) * mr * (0.08 + moveAmt * 0.14),
      });
    }
    bits.sort((a, b) => a.oy - b.oy);

    for (let b = 0; b < bits.length; b++) {
      const bit = bits[b], mr = bit.mr, i = bit.i;
      ctx.save();
      ctx.translate(bit.ox, bit.oy);
      ctx.rotate(bit.face);
      ctx.translate(0, bit.bob);

      // a little contact shadow of its own keeps the five silhouettes apart
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.beginPath();
      ctx.ellipse(-mr * 0.05, mr * 0.3, mr * 1.15, mr * 0.62, 0, 0, TAU);
      ctx.fill();

      // four scurrying legs, each mini-ripper on a different beat
      ctx.strokeStyle = pal.cara;
      ctx.lineWidth = Math.max(0.85, mr * 0.34);
      for (let s = -1; s <= 1; s += 2) {
        for (let k = 0; k < 2; k++) {
          const base = (k - 0.5) * mr * 0.62;
          const swing = Math.sin(bit.legPhase + k * 1.7 + (s > 0 ? Math.PI : 0)) *
            mr * (0.35 + moveAmt * 0.5);
          ctx.beginPath();
          ctx.moveTo(base, s * mr * 0.3);
          ctx.lineTo(base + swing, s * mr * 1.04);
          ctx.lineTo(base + swing * 1.45 - mr * 0.3, s * mr * 1.66);
          ctx.stroke();
        }
      }

      // abdomen, thorax and narrow carapace
      ctx.fillStyle = pal.cara;
      ctx.beginPath();
      ctx.ellipse(-mr * 0.65, 0, mr * 0.7, mr * 0.46, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pal.body;
      ctx.beginPath();
      ctx.ellipse(0, 0, mr * 1.0, mr * 0.55, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = pal.cara;
      ctx.beginPath();
      ctx.ellipse(-mr * 0.08, 0, mr * 0.66, mr * 0.38, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.ellipse(-mr * 0.06, -mr * 0.15, mr * 0.5, mr * 0.09, 0, 0, TAU);
      ctx.fill();

      // tiny head and claws
      ctx.fillStyle = pal.cara;
      ctx.beginPath();
      ctx.ellipse(mr * 0.95, 0, mr * 0.37, mr * 0.3, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = pal.claw;
      ctx.lineWidth = Math.max(0.7, mr * 0.16);
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.moveTo(mr * 0.55, s * mr * 0.28);
        ctx.lineTo(mr * 1.15, s * mr * 0.44);
        ctx.stroke();
      }

      ctx.fillStyle = d.eye;
      ctx.globalAlpha = x.state === 'hunt' ? 1 : 0.7;
      ctx.beginPath();
      ctx.arc(mr * 1.12, 0, Math.max(0.55, mr * 0.14), 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.restore();
    }

    ctx.restore();
    this.drawXenoOverlays(ctx, g, x);
  }

  /* ORIGINAL SHARED XENO RENDERER — preserved verbatim for easy revert.
     Warrior, carnifex and hive tyrant use this silhouette. */
  drawXenoOriginal(ctx, g, x) {
    const d = x.def;
    const scale = x.birth > 0 ? U.clamp01(1 - x.birth / 0.34) : 1;
    const flash = x.hurtFlash;
    const body = flash > 0.4 ? '#ffffff' : d.body;
    const cara = flash > 0.4 ? '#ffd0d0' : d.carapace;

    ctx.save();
    ctx.translate(x.x, x.y);

    // contact shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, x.r * 0.45, x.r * 1.05, x.r * 0.6, 0, 0, TAU);
    ctx.fill();

    ctx.rotate(x.facing);
    ctx.scale(scale, scale);

    const gait = Math.sin(x.stepPhase) * (0.35 + x.mood * 0.6);
    const moveAmt = U.clamp01(Math.hypot(x.vx, x.vy) / 120);
    const legSwing = gait * moveAmt;

    // legs — six insectile limbs
    ctx.strokeStyle = cara;
    ctx.lineWidth = Math.max(1.6, x.r * 0.16);
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < 3; k++) {
        const base = (k - 1) * x.r * 0.55;
        const swing = legSwing * (k === 1 ? -1 : 1) * (s > 0 ? 1 : -1) * 0.9;
        ctx.beginPath();
        ctx.moveTo(base, s * x.r * 0.35);
        ctx.lineTo(base + swing * x.r * 0.7, s * x.r * 1.25);
        ctx.lineTo(base + swing * x.r * 1.1 - 3, s * x.r * 1.9);
        ctx.stroke();
      }
    }

    // abdomen / tail
    ctx.fillStyle = cara;
    ctx.beginPath();
    ctx.ellipse(-x.r * 0.95, 0, x.r * 0.85, x.r * 0.62, 0, 0, TAU);
    ctx.fill();

    // thorax
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, 0, x.r * 1.2, x.r * 0.78, 0, 0, TAU);
    ctx.fill();

    // carapace ridges
    ctx.fillStyle = cara;
    ctx.beginPath();
    ctx.ellipse(-x.r * 0.15, 0, x.r * 0.85, x.r * 0.66, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.beginPath();
    ctx.ellipse(-x.r * 0.15, -x.r * 0.25, x.r * 0.7, x.r * 0.16, 0, 0, TAU);
    ctx.fill();

    // scything talons
    ctx.strokeStyle = d.claw;
    ctx.lineWidth = Math.max(1.4, x.r * 0.14);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(x.r * 0.5, s * x.r * 0.55);
      ctx.quadraticCurveTo(x.r * 1.5, s * x.r * 0.7, x.r * 1.85 + legSwing * 2, s * x.r * 0.15);
      ctx.stroke();
    }

    // head
    ctx.fillStyle = cara;
    ctx.beginPath();
    ctx.ellipse(x.r * 1.25, 0, x.r * 0.55, x.r * 0.44, 0, 0, TAU);
    ctx.fill();

    // mandibles
    ctx.strokeStyle = d.claw;
    ctx.lineWidth = Math.max(1, x.r * 0.1);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(x.r * 1.6, s * x.r * 0.25);
      ctx.lineTo(x.r * 1.95, s * x.r * 0.5 + Math.sin(g.time * 9 + x.stepPhase) * 1.5);
      ctx.stroke();
    }

    // eyes
    const eyeGlow = x.state === 'hunt' ? 1 : 0.55;
    ctx.fillStyle = d.eye;
    ctx.globalAlpha = eyeGlow;
    ctx.beginPath(); ctx.arc(x.r * 1.45, -x.r * 0.22, Math.max(1.2, x.r * 0.13), 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(x.r * 1.45, x.r * 0.22, Math.max(1.2, x.r * 0.13), 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    // warrior spine-firing arm
    if (x.def.ranged) {
      ctx.fillStyle = cara;
      ctx.save();
      ctx.rotate(-0.5);
      ctx.fillRect(x.r * 0.6, -x.r * 0.75, x.r * 1.2, x.r * 0.42);
      ctx.restore();
    }

    // boss regalia — a scything crown and a warp-lit aura
    if (x.def.boss) {
      ctx.strokeStyle = d.claw;
      ctx.lineWidth = Math.max(2, x.r * 0.12);
      ctx.lineCap = 'round';
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.moveTo(x.r * 1.0, s * x.r * 0.4);
        ctx.quadraticCurveTo(x.r * 1.25, s * x.r * 1.4, x.r * 0.3, s * x.r * 1.7);
        ctx.stroke();
      }
      ctx.globalAlpha = (x.lockedOn ? 0.7 : 0.45) + Math.sin(g.time * 4 + x.stepPhase) * 0.25;
      ctx.strokeStyle = '#c98cff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, x.r * 1.5, x.r * 1.15, 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // health pips for the armoured ones
    if (x.maxHp > 1 && x.hp < x.maxHp && !x.def.boss) {
      const w = x.r * 2, hp = x.hp / x.maxHp;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(x.x - w / 2, x.y - x.r - 9, w, 3);
      ctx.fillStyle = '#ff5a4d';
      ctx.fillRect(x.x - w / 2, x.y - x.r - 9, w * hp, 3);
    }

    // awareness pip
    if (x.state === 'hunt' && x.mood > 0.6) {
      ctx.fillStyle = '#ff3b30';
      ctx.font = 'bold 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', x.x, x.y - x.r - 12);
      ctx.textAlign = 'left';
    }
  }

  drawNests(g) {
    const ctx = this.ctx;
    for (let i = 0; i < g.nests.length; i++) {
      const n = g.nests[i];
      if (n.dead) continue;
      ctx.save();
      ctx.translate(n.x, n.y);

      const pulse = 1 + Math.sin(n.pulse) * 0.06;
      const charge = n.charge;

      // organic mass
      ctx.fillStyle = n.hurtFlash > 0.4 ? '#e8c6ff' : '#3d2263';
      ctx.beginPath();
      for (let a = 0; a < TAU; a += 0.35) {
        const rr = n.r * (0.82 + Math.sin(a * 3 + n.pulse * 0.7) * 0.13) * pulse;
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
        if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      // veins
      ctx.strokeStyle = 'rgba(190,120,255,0.55)';
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + n.pulse * 0.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(Math.cos(a) * n.r * 0.5, Math.sin(a) * n.r * 0.5,
          Math.cos(a + 0.4) * n.r * 0.95, Math.sin(a + 0.4) * n.r * 0.95);
        ctx.stroke();
      }

      // glowing core, brighter as it swells
      const core = ctx.createRadialGradient(0, 0, 1, 0, 0, n.r * (1 + charge * 0.5));
      core.addColorStop(0, `rgba(220,150,255,${0.5 + charge * 0.45})`);
      core.addColorStop(0.5, `rgba(140,70,220,${0.28 + charge * 0.3})`);
      core.addColorStop(1, 'rgba(80,30,140,0)');
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(0, 0, n.r * 1.9, 0, TAU); ctx.fill();

      // vents
      ctx.fillStyle = '#150b25';
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + 0.6;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * n.r * 0.55, Math.sin(a) * n.r * 0.55, n.r * 0.17, 0, TAU);
        ctx.fill();
      }

      ctx.restore();

      if (n.hp < n.maxHp) {
        const w = n.r * 2.2;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(n.x - w / 2, n.y - n.r - 13, w, 4);
        ctx.fillStyle = '#c98cff';
        ctx.fillRect(n.x - w / 2, n.y - n.r - 13, w * (n.hp / n.maxHp), 4);
      }
    }
  }

  /* ---------------------------------------------------------------- boss */

  /** A name plate and health bar floating over the hive tyrant. */
  drawBossHealth(g) {
    const ctx = this.ctx;
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || !x.def.boss) continue;
      const w = 90, h = 6;
      const y = x.y - x.r - 20;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(x.x - w / 2, y, w, h);
      const frac = U.clamp01(x.hp / x.maxHp);
      ctx.fillStyle = '#ff2b3c';
      ctx.fillRect(x.x - w / 2 + 1, y + 1, (w - 2) * frac, h - 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x.x - w / 2 + 0.5, y + 0.5, w - 1, h - 1);
      ctx.restore();
    }
  }

  /* ------------------------------------------------------------ player */

  drawPlayer(g) {
    const ctx = this.ctx;
    const fx = g.fx;
    // A gibbed marine leaves nothing behind but the mess.
    const p = g.player;
    if (p.gibbed) return;

    // dash after-images + spinning charge AOE ripple wakes
    for (let i = 0; i < fx.trails.length; i++) {
      const t = fx.trails[i];
      const k = 1 - t.t / 0.28;
      if (t.spin) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = k * 0.28;
        ctx.strokeStyle = '#ffe6b0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(t.x, t.y, PLAYER.dashSpinRange * (0.55 + (1 - k) * 0.45), 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = k * 0.20;
        ctx.strokeStyle = '#8fe6ff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(t.x, t.y, PLAYER.dashSpinRange * (0.35 + (1 - k) * 0.35), 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = k * 0.35;
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.angle);
      ctx.fillStyle = '#8fb6ff';
      ctx.fillRect(-8, -9, 16, 18);
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    const sprKey = p.dead ? 'marineDead'
      : p.weapon === 'sword' ? 'marineChainsword'
      : p.weapon === 'bolter' ? 'marineBolter'
      : p.weapon === 'melta' ? 'marineMelta' : null;
    const spr = sprKey && this.sprites && this.sprites[sprKey] && this.sprites[sprKey].ready
      ? this.sprites[sprKey] : null;
    const inv = p.invuln > 0 && Math.floor(p.invuln * 20) % 2 === 0;

    ctx.save();
    ctx.translate(p.x, p.y);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 6, p.dead ? 17 : 13, p.dead ? 11 : 9, 0, 0, TAU); ctx.fill();

    // shoulder lamps pooling forward (always smooth along aim)
    if (!p.dead) {
      ctx.save();
      ctx.rotate(p.aim);
      ctx.globalCompositeOperation = 'lighter';
      const cone = ctx.createLinearGradient(0, 0, 120, 0);
      cone.addColorStop(0, 'rgba(160,200,255,0.13)');
      cone.addColorStop(1, 'rgba(160,200,255,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(6, -6); ctx.lineTo(120, -46); ctx.lineTo(120, 46); ctx.lineTo(6, 6);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    if (spr) {
      let aimAng = p.aim;
      if (!p.dead && p.weapon === 'sword' && p.dash > 0 && p.dashSpin) {
        const frac = 1 - U.clamp01(p.dash / PLAYER.dashTime);
        aimAng = p.dashDir + frac * TAU;
      }
      const row = ((Math.round(aimAng / (Math.PI / 4)) % 8) + 8) % 8;
      const walkSeq = [1, 2, 1, 0, 3, 4, 3, 0];
      const walkCol = () => walkSeq[Math.floor(p.stepPhase * 8) & 7];

      let col = 0;
      if (p.dead) {
        const dt = p.deadTimer;
        col = dt < 0.07 ? 0 : dt < 0.14 ? 1 : dt < 0.22 ? 2 : dt < 0.30 ? 3 : dt < 0.39 ? 4 : 5;
      } else if (p.weapon === 'sword') {
        if (p.swing > 0) {
          const total = PLAYER.swingWind + PLAYER.swingActive + PLAYER.swingRec;
          const t = 1 - p.swing / total;
          const w0 = PLAYER.swingWind / total;
          const w1 = (PLAYER.swingWind + PLAYER.swingActive) / total;
          if (t < w0 * 0.5) col = 5;
          else if (t < w0) col = 6;
          else if (t < w0 + (w1 - w0) / 3) col = 7;
          else if (t < w0 + (w1 - w0) * (2 / 3)) col = 8;
          else if (t < w1) col = 9;
          else if (t < (w1 + 1) * 0.5) col = 10;
          else col = 11;
        } else if (p.dash > 0 && p.dashSpin) {
          const frac = 1 - U.clamp01(p.dash / PLAYER.dashTime);
          col = 7 + (Math.floor(frac * 6) % 3);
        } else if (p.moving) {
          col = walkCol();
        }
      } else if (p.weapon === 'bolter') {
        if (p.reload > 0 && p.reloadWeapon === 'bolter') {
          const u = 1 - U.clamp01(p.reload / (p.reloadTotal || PLAYER.reloadTime));
          col = u < 0.24 ? 9 : (u < 0.74 ? 10 : 11);
        } else if (p.muzzle > 0.025) col = 5;
        else if (p.muzzle > 0 || p.recoil > 0.65) col = 6;
        else if (p.recoil > 0.35) col = 7;
        else if (p.recoil > 0.14) col = 8;
        else if (p.moving) col = walkCol();
      } else if (p.weapon === 'melta') {
        if (p.reload > 0 && p.reloadWeapon === 'melta') {
          const u = 1 - U.clamp01(p.reload / (p.reloadTotal || PLAYER.meltaReloadTime));
          col = u < 0.24 ? 9 : (u < 0.74 ? 10 : 11);
        } else if (p.muzzle > 0.045) col = 5;
        else if (p.muzzle > 0 || p.meltaFlash > 0.08) col = 6;
        else if (p.meltaFlash > 0 || p.recoil > 0.30) col = 7;
        else if (p.recoil > 0.10) col = 8;
        else if (p.moving) col = walkCol();
      }

      const m = spr.meta;
      const ds = m.drawSize || m.cellW;
      const srcImg = (!p.dead && inv && spr.flash) ? spr.flash : spr.img;
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(srcImg, col * m.cellW, row * m.cellH, m.cellW, m.cellH,
        Math.round(-ds / 2), Math.round(-ds / 2), ds, ds);
      ctx.imageSmoothingEnabled = prevSmooth;

      if (!p.dead && p.bloodStage > 0) {
        ctx.save();
        ctx.rotate(row * (Math.PI / 4));
        this.drawPlayerBlood(ctx, p);
        ctx.restore();
      }

      if (!p.dead && p.weapon === 'bolter' && p.muzzle > 0) {
        const k = p.muzzle / 0.055;
        ctx.save();
        ctx.rotate(p.aim);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#ffdc9a';
        ctx.globalAlpha = k * 0.55;
        ctx.beginPath(); ctx.arc(28, 0, 12 * k, 0, TAU); ctx.fill();
        ctx.restore();
      } else if (!p.dead && p.weapon === 'melta') {
        const k = U.clamp01(Math.max(p.meltaFlash > 0 ? p.meltaFlash / 0.16 : 0, 0.24));
        ctx.save();
        ctx.rotate(p.aim);
        ctx.globalCompositeOperation = 'lighter';
        const grd = ctx.createRadialGradient(34, 0, 0, 34, 0, 28 * k);
        grd.addColorStop(0, 'rgba(220,248,255,0.9)');
        grd.addColorStop(0.5, 'rgba(120,210,255,0.45)');
        grd.addColorStop(1, 'rgba(120,210,255,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(34, 0, 28 * k, 0, TAU); ctx.fill();
        ctx.restore();
      }
    } else {
      ctx.rotate(p.aim);

      const armourCol = inv ? '#ffffff' : '#2f6fb0';
      const trimCol = inv ? '#ffffff' : '#d9a441';

      // backpack
      ctx.fillStyle = '#1b232e';
      ctx.fillRect(-15, -8, 8, 16);
      ctx.fillStyle = '#0e131a';
      ctx.fillRect(-16, -6, 3, 4);
      ctx.fillRect(-16, 2, 3, 4);

      // legs
      ctx.fillStyle = '#1d2734';
      const stride = Math.sin(p.stepPhase * TAU) * (p.moving ? 4 : 0);
      ctx.fillRect(-6, -10 + stride * 0.4, 12, 7);
      ctx.fillRect(-6, 3 - stride * 0.4, 12, 7);

      // torso
      ctx.fillStyle = armourCol;
      ctx.beginPath();
      ctx.ellipse(0, 0, 12, 11, 0, 0, TAU);
      ctx.fill();

      // chest aquila
      ctx.fillStyle = trimCol;
      ctx.beginPath();
      ctx.ellipse(3, 0, 4.5, 5.5, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#12181f';
      ctx.fillRect(2, -5, 1.6, 10);

      // pauldrons
      ctx.fillStyle = armourCol;
      ctx.strokeStyle = trimCol;
      ctx.lineWidth = 1.6;
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.ellipse(-1, s * 12.5, 7.5, 6.5, s * 0.35, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }

      // helmet
      ctx.fillStyle = '#22303f';
      ctx.beginPath();
      ctx.ellipse(4.5, 0, 6.5, 5.6, 0, 0, TAU);
      ctx.fill();
      // visor slit
      ctx.fillStyle = inv ? '#ffffff' : '#7dff8a';
      ctx.fillRect(6.5, -3.2, 3.6, 1.7);
      ctx.fillRect(6.5, 1.5, 3.6, 1.7);
      // grille
      ctx.fillStyle = '#0d1319';
      ctx.fillRect(7, -1, 3, 2);

      // Tyranid ichor baked onto the ceramite. Rotation is inherited from the
      // marine, so the stains stay put on the plates as he turns.
      if (p.bloodStage > 0) this.drawPlayerBlood(ctx, p);

      /* ---------------------------------------------------------- weapons */
      if (p.weapon === 'bolter') {
        const kick = p.recoil * 3;
        ctx.save();
        ctx.translate(-kick, 0);
        ctx.fillStyle = '#2a2f36';
        ctx.fillRect(8, -3.2, 18, 6.4);
        ctx.fillStyle = '#171c22';
        ctx.fillRect(20, -2.2, 8, 4.4);
        ctx.fillStyle = '#4a3a22';
        ctx.fillRect(6, 2, 5, 8);
        // magazine
        ctx.fillStyle = '#3a4149';
        ctx.fillRect(12, 2.5, 6, 6);
        ctx.fillStyle = trimCol;
        ctx.fillRect(24, -1.2, 3, 2.4);
        ctx.restore();

        if (p.muzzle > 0) {
          const m = p.muzzle / 0.055;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = m;
          ctx.fillStyle = '#ffdc9a';
          ctx.beginPath();
          ctx.moveTo(28, 0);
          ctx.lineTo(28 + 26 * m, -10 * m);
          ctx.lineTo(28 + 34 * m, 0);
          ctx.lineTo(28 + 26 * m, 10 * m);
          ctx.closePath();
          ctx.fill();
          ctx.globalAlpha = m * 0.6;
          ctx.beginPath(); ctx.arc(28, 0, 12 * m, 0, TAU); ctx.fill();
          ctx.restore();
        }
      } else if (p.weapon === 'melta') {
        const kick = p.recoil * 4;
        ctx.save();
        ctx.translate(-kick, 0);
        // bulky housing
        ctx.fillStyle = '#2b333c';
        ctx.fillRect(6, -4, 20, 8);
        ctx.fillStyle = '#161c22';
        ctx.fillRect(12, -5.5, 10, 11);
        // heat coils along the barrel
        ctx.fillStyle = p.meltaFlash > 0 ? '#dff4ff' : '#5fd0ff';
        for (let i = 0; i < 3; i++) ctx.fillRect(24 + i * 4, -3, 2, 6);
        // fuel canister
        ctx.fillStyle = '#37424e';
        ctx.fillRect(6, 3, 6, 9);
        ctx.fillStyle = '#7fe6ff';
        ctx.fillRect(7, 4, 4, 3);
        ctx.restore();

        // muzzle always glows hot; blinding for a moment after firing
        const m = U.clamp01(Math.max(p.meltaFlash > 0 ? p.meltaFlash / 0.16 : 0, 0.28));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grd = ctx.createRadialGradient(36, 0, 0, 36, 0, 30 * m);
        grd.addColorStop(0, 'rgba(220,248,255,0.95)');
        grd.addColorStop(0.5, 'rgba(120,210,255,0.5)');
        grd.addColorStop(1, 'rgba(120,210,255,0)');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(36, 0, 30 * m, 0, TAU); ctx.fill();
        ctx.restore();
      } else {
        // chainsword — a vibrating bar of teeth
        const swinging = p.swing > 0;
        const total = PLAYER.swingWind + PLAYER.swingActive + PLAYER.swingRec;
        const t = swinging ? 1 - p.swing / total : 0;
        // Original one-way cut: draw back a little, sweep across the front, then
        // recover to centre. Every swing traces the same arc.
        let swingAng = 0;
        if (swinging) {
          const w0 = PLAYER.swingWind / total, w1 = (PLAYER.swingWind + PLAYER.swingActive) / total;
          if (t < w0) swingAng = -0.85 * (t / w0);
          else if (t < w1) swingAng = -0.85 + 1.85 * ((t - w0) / (w1 - w0));
          else swingAng = 1.0 - 1.0 * ((t - w1) / (1 - w1));
        }

        ctx.save();
        ctx.rotate(swingAng);
        // grip / housing
        ctx.fillStyle = '#2b3038';
        ctx.fillRect(6, 3, 8, 7);
        ctx.fillStyle = '#151a20';
        ctx.fillRect(5, 2, 4, 9);
        // blade — tapered steel body with a saw-toothed cutting edge
        const bladeLen = 30;
        const vib = swinging || p.moving ? U.rand(-0.6, 0.6) : 0;
        ctx.save();
        ctx.translate(12, 0);
        ctx.rotate(vib * 0.02);

        // main blade silhouette, pointed at the tip
        ctx.fillStyle = '#aeb8c4';
        ctx.beginPath();
        ctx.moveTo(0, -3.2);
        ctx.lineTo(bladeLen - 2.2, -3.2);
        ctx.lineTo(bladeLen, -1.1);
        ctx.lineTo(bladeLen, 0.9);
        ctx.lineTo(bladeLen - 2.2, 2.7);
        ctx.lineTo(0, 2.7);
        ctx.closePath();
        ctx.fill();

        // bright upper bevel
        ctx.fillStyle = '#f1f5fa';
        ctx.beginPath();
        ctx.moveTo(0, -3.2);
        ctx.lineTo(bladeLen - 2.2, -3.2);
        ctx.lineTo(bladeLen - 0.4, -1.2);
        ctx.lineTo(0, -1.1);
        ctx.closePath();
        ctx.fill();

        // dark fuller down the middle of the blade
        ctx.fillStyle = '#687482';
        ctx.fillRect(0, 0.2, bladeLen - 2.4, 0.8);

        // serrated chain edge: alternating steel teeth along the lower side
        const toothW = 2.8;
        for (let i = 0; i < bladeLen - 2; i += toothW) {
          const x0 = i;
          const x1 = Math.min(i + toothW * 0.55, bladeLen - 1);
          const x2 = Math.min(i + toothW, bladeLen - 1);
          if (x1 <= x0 || x2 <= x0) continue;
          ctx.fillStyle = (Math.floor(i / toothW) % 2 === 0) ? '#e2e8ef' : '#8c98a6';
          ctx.beginPath();
          ctx.moveTo(x0, 2.5);
          ctx.lineTo(x1, 5.7);
          ctx.lineTo(x2, 2.5);
          ctx.closePath();
          ctx.fill();
          // darker trailing face gives each tooth a hard saw edge
          ctx.fillStyle = 'rgba(35,43,52,0.55)';
          ctx.beginPath();
          ctx.moveTo(x1, 5.7);
          ctx.lineTo(x2, 2.5);
          ctx.lineTo(x1, 2.5);
          ctx.closePath();
          ctx.fill();
        }

        // motor
        ctx.fillStyle = '#3a424c';
        ctx.fillRect(-5, -5, 8, 10);
        ctx.restore();
        ctx.restore();

        // Swipe visual: the pale arc the teeth carve through the air. It appears
        // for the active frames only, so it reads as a cut rather than a ring.
        if (swinging) {
          const w0 = PLAYER.swingWind / total;
          const w1 = (PLAYER.swingWind + PLAYER.swingActive) / total;
          if (t > w0 && t < w1) {
            const k = (t - w0) / (w1 - w0);
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.strokeStyle = `rgba(255,235,180,${0.5 - k * 0.22})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(0, 0, PLAYER.swordRange, -PLAYER.swordArc, PLAYER.swordArc);
            ctx.stroke();
            // A brighter leading edge rides the blade through the arc.
            const lead = -0.85 + 1.85 * k;
            ctx.strokeStyle = 'rgba(255,248,226,0.82)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0, 0, PLAYER.swordRange, lead - 0.18, lead + 0.03);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
    }

    ctx.restore();

    // Reload bar rides just above the marine, where the eye already is.
    if (p.reload > 0 && !p.dead) {
      const rw = 54, rh = 6;
      const rx = p.x - rw / 2, ry = p.y - 38;
      const k = U.clamp01(1 - p.reload / (p.reloadTotal || PLAYER.reloadTime));
      const mono = 'ui-monospace, "SF Mono", Menlo, monospace';
      ctx.fillStyle = 'rgba(4,6,9,0.82)';
      ctx.fillRect(rx - 3, ry - 3, rw + 6, rh + 6);
      ctx.fillStyle = 'rgba(240,160,32,0.22)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = '#f0a020';
      ctx.fillRect(rx, ry, rw * k, rh);
      ctx.strokeStyle = 'rgba(255,206,120,0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(rx - 1.5, ry - 1.5, rw + 3, rh + 3);
      ctx.font = `bold 9px ${mono}`;
      ctx.fillStyle = 'rgba(255,214,150,0.95)';
      ctx.textAlign = 'center';
      ctx.fillText('RELOADING', p.x, ry - 8);
      ctx.textAlign = 'left';
    }

    // shove shockwave
    if (p.shoveCd > PLAYER.shoveCd - 0.16) {
      const k = 1 - (PLAYER.shoveCd - p.shoveCd) / 0.16;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(200,225,255,${0.5 * k})`;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(p.aim) * 26, p.y + Math.sin(p.aim) * 26, 22 + (1 - k) * 40, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Ichor on the armour: stage 1 flecks through stage 3 drenched. */
  drawPlayerBlood(ctx, p) {
    const stage = p.bloodStage | 0;
    if (stage <= 0) return;
    const counts = [0, 6, 14, BLOOD_STAINS.length];
    const n = Math.min(counts[stage] || 0, BLOOD_STAINS.length);
    const alpha = stage === 1 ? 0.52 : (stage === 2 ? 0.70 : 0.88);

    ctx.save();
    for (let i = 0; i < n; i++) {
      const s = BLOOD_STAINS[i];
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);

      // dark clotted base
      ctx.globalAlpha = alpha * s.a;
      ctx.fillStyle = '#3a1d5c';
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, TAU);
      ctx.fill();

      // wet violet body
      ctx.globalAlpha = alpha * s.a * 0.9;
      ctx.fillStyle = '#6d43a8';
      ctx.beginPath();
      ctx.ellipse(s.rx * 0.08, -s.ry * 0.12, s.rx * 0.78, s.ry * 0.74, 0, 0, TAU);
      ctx.fill();

      // small highlight so the ichor reads as wet, not painted on
      ctx.globalAlpha = alpha * s.a * 0.32;
      ctx.fillStyle = '#9a6fd8';
      ctx.beginPath();
      ctx.ellipse(-s.rx * 0.22, -s.ry * 0.28, s.rx * 0.3, s.ry * 0.24, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Drenched: a handful of thick runnels sliding down the plates.
    if (stage >= 3) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#4a2a6e';
      ctx.lineCap = 'round';
      const runs = [1, 6, 9, 12, 15, 21];
      for (let i = 0; i < runs.length; i++) {
        const s = BLOOD_STAINS[runs[i]];
        const len = 4 + (i % 3) * 2;
        ctx.lineWidth = 1.1 + (i % 2) * 0.5;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.quadraticCurveTo(s.x + 1.2, s.y + len * 0.55, s.x - 0.6, s.y + len);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ------------------------------------------------------- projectiles */

  drawProjectiles(g) {
    const ctx = this.ctx;
    for (let i = 0; i < g.projs.length; i++) {
      const b = g.projs[i];
      if (b.dead) continue;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.globalCompositeOperation = 'lighter';

      if (b.kind === 'bolt') {
        const grd = ctx.createLinearGradient(-22, 0, 8, 0);
        grd.addColorStop(0, 'rgba(255,140,40,0)');
        grd.addColorStop(1, 'rgba(255,220,150,0.95)');
        ctx.strokeStyle = grd;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(6, 0); ctx.stroke();
        ctx.fillStyle = '#fff6e0';
        ctx.beginPath(); ctx.ellipse(4, 0, 5, 2.6, 0, 0, TAU); ctx.fill();
      } else {
        const grd = ctx.createLinearGradient(-14, 0, 6, 0);
        grd.addColorStop(0, 'rgba(140,60,220,0)');
        grd.addColorStop(1, 'rgba(220,170,255,0.9)');
        ctx.strokeStyle = grd;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(5, 0); ctx.stroke();
        ctx.fillStyle = '#e0c0ff';
        ctx.beginPath(); ctx.ellipse(3, 0, 3.4, 2, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /* ------------------------------------------------------------- rings */

  drawRings(g) {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < g.fx.rings.length; i++) {
      const k = g.fx.rings[i];
      if (k.dur <= 0) continue;
      const t = k.t / k.dur;
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = k.color;
      ctx.lineWidth = k.w * (1 - t * 0.6);
      ctx.beginPath();
      ctx.arc(k.x, k.y, k.r * (0.3 + t * 1.1), 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  drawFloaters(g) {
    const ctx = this.ctx;
    for (let i = 0; i < g.fx.floaters.length; i++) {
      const f = g.fx.floaters[i];
      if (f.dur <= 0) continue;
      const t = f.t / f.dur;
      ctx.globalAlpha = U.clamp01(1.6 - t * 1.6);
      ctx.font = `bold ${f.size}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000';
      ctx.fillText(f.text, f.x + 1.5, f.y + 1.5);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.textAlign = 'left';
    }
    ctx.globalAlpha = 1;
  }

  /** A blue over-head badge whenever a Celeritas Reflex charge is banked. */
  drawSlowmoReady(g) {
    const p = g.player;
    if (!p || p.dead || g.slowmo > 0) return;
    const charges = g.slowCharges();
    if (charges <= 0) return;

    const ctx = this.ctx;
    const now = performance.now();
    const fresh = g.slowReadyPulse > 0
      ? U.clamp01(g.slowReadyPulse / (g.slowReadyPulseMax || 2.6)) : 0;
    const key = (typeof PAD !== 'undefined' && PAD.mode === 'pad') ? 'Y' : 'E';
    const label = 'CELERITAS REFLEX' + (charges > 1 ? ' ×' + charges : '') + ' · ' + key;

    ctx.save();
    ctx.translate(p.x + this.ox, p.y + this.oy - p.r - 34 + Math.sin(now / 220) * 2);
    ctx.scale(1 + fresh * 0.18, 1 + fresh * 0.18);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 10px ui-monospace, "SF Mono", Menlo, monospace';

    const w = ctx.measureText(label).width + 18;
    ctx.fillStyle = `rgba(3,17,26,${0.78 + fresh * 0.16})`;
    ctx.fillRect(-w / 2, -10, w, 19);
    ctx.strokeStyle = `rgba(143,230,255,${0.65 + fresh * 0.35})`;
    ctx.lineWidth = 1;
    ctx.strokeRect(-w / 2 + 0.5, -9.5, w - 1, 18);

    ctx.shadowColor = 'rgba(143,230,255,0.95)';
    ctx.shadowBlur = 5 + fresh * 13;
    ctx.fillStyle = `rgba(196,244,255,${0.86 + fresh * 0.14})`;
    ctx.fillText(label, 0, 0);

    // A small chevron points down at the marine.
    ctx.shadowBlur = 3;
    ctx.fillStyle = '#8fe6ff';
    ctx.beginPath();
    ctx.moveTo(-5, 11);
    ctx.lineTo(5, 11);
    ctx.lineTo(0, 17);
    ctx.closePath();
    ctx.fill();

    // The threshold hit throws a short-lived ring out from the badge.
    if (fresh > 0) {
      ctx.strokeStyle = '#8fe6ff';
      ctx.globalAlpha = fresh * 0.85;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, w * (0.5 + (1 - fresh) * 0.28), 0, TAU);
      ctx.stroke();
    }

    ctx.restore();
  }

  /* ======================================================================
     Lighting
     ====================================================================== */

  drawLighting(g, dt) {
    const l = this.lctx;
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.fillStyle = this.ambient;
    l.fillRect(0, 0, this.w, this.h);

    l.save();
    l.translate(this.ox | 0, this.oy | 0);
    l.globalCompositeOperation = 'lighter';

    const now = performance.now() / 1000;

    // ceiling lamps with a slow brown-out flicker
    for (let i = 0; i < this.lamps.length; i++) {
      const lp = this.lamps[i];
      const fl = 0.72 + Math.sin(now * 3.1 + lp.phase) * 0.08 + (Math.sin(now * 17 + lp.phase * 3) > 0.94 ? -0.5 : 0);
      if (!this.inView(g, lp.x, lp.y, lp.r)) continue;
      l.globalAlpha = U.clamp01(fl) * 0.85;
      const tex = i % 7 === 3 ? 'red' : 'amber';
      l.drawImage(this.glows[tex], lp.x - lp.r, lp.y - lp.r, lp.r * 2, lp.r * 2);
    }

    // spore chimneys glow
    for (let i = 0; i < g.nests.length; i++) {
      const n = g.nests[i];
      if (n.dead || !this.inView(g, n.x, n.y, 240)) continue;
      const r = 170 + Math.sin(n.pulse * 1.4) * 22 + n.charge * 60;
      l.globalAlpha = 0.55 + n.charge * 0.3;
      l.drawImage(this.glows.xeno, n.x - r, n.y - r, r * 2, r * 2);
    }

    // the marine's own lamp
    const p = g.player;
    if (!p.dead) {
      const r = 300;
      l.globalAlpha = 0.75;
      l.drawImage(this.glows.white, p.x - r, p.y - r, r * 2, r * 2);
      const fw = 250;
      l.globalAlpha = 0.35;
      const fx2 = p.x + Math.cos(p.aim) * fw * 0.4;
      const fy2 = p.y + Math.sin(p.aim) * fw * 0.4;
      l.drawImage(this.glows.white, fx2 - fw, fy2 - fw, fw * 2, fw * 2);
    }

    // transient lights (muzzle flash, bolt detonations, breaches)
    for (let i = 0; i < g.fx.lights.length; i++) {
      const li = g.fx.lights[i];
      if (li.dur <= 0) continue;
      const t = li.t / li.dur;
      if (!this.inView(g, li.x, li.y, li.r)) continue;
      const r = li.r * (1 - t * 0.35);
      l.globalAlpha = (1 - t) * 0.95;
      l.fillStyle = 'rgba(0,0,0,0)';
      l.drawImage(this.glows[li.tex], li.x - r, li.y - r, r * 2, r * 2);
      if (li.color) {
        // tinted extra pass for coloured flashes
        l.globalAlpha = (1 - t) * 0.5;
        l.drawImage(this.glows.white, li.x - r * 0.8, li.y - r * 0.8, r * 1.6, r * 1.6);
      }
    }

    // muzzle / chainsaw sparks from particles
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || x.hurtFlash < 0.5) continue;
      const r = 70;
      l.globalAlpha = x.hurtFlash * 0.4;
      l.drawImage(this.glows.red, x.x - r, x.y - r, r * 2, r * 2);
    }

    l.restore();

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(this.lightCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    // colour pass — a cold wash that lifts the blacks a touch
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(18,26,44,0.30)';
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'source-over';
  }

  inView(g, x, y, r) {
    return x + r > this.camX - this.w / 2 && x - r < this.camX + this.w / 2 &&
           y + r > this.camY - this.h / 2 && y - r < this.camY + this.h / 2;
  }

  /* ------------------------------------------------------------- post FX */

  drawPost(g) {
    const ctx = this.ctx;
    this.drawBeams(g);
    // Enemy vision cones are disabled for now so the deck reads cleanly.
    // this.drawConesPost(g);

    if (g.fx.flash > 0) {
      ctx.save();
      ctx.globalAlpha = U.clamp01(g.fx.flash) * 0.5;
      ctx.fillStyle = g.fx.flashColor;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
    }

    // danger vignette pulsing while the brood is hunting
    if (g.danger > 0.02) {
      const pulse = 0.5 + Math.sin(performance.now() / 220) * 0.5;
      const a = g.danger * (0.22 + pulse * 0.16);
      const grd = ctx.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.28, this.w / 2, this.h / 2, this.h * 0.78);
      grd.addColorStop(0, 'rgba(140,0,10,0)');
      grd.addColorStop(1, `rgba(150,0,12,${a})`);
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // low-armour heartbeat
    if (g.player.armor <= 0 && !g.player.dead) {
      const pulse = 0.5 + Math.sin(performance.now() / 300) * 0.5;
      const grd = ctx.createRadialGradient(this.w / 2, this.h / 2, this.h * 0.30, this.w / 2, this.h / 2, this.h * 0.75);
      grd.addColorStop(0, 'rgba(255,0,0,0)');
      grd.addColorStop(1, `rgba(190,0,0,${0.10 + pulse * 0.10})`);
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    if (g.player.dead) {
      ctx.fillStyle = `rgba(90,0,0,${U.clamp01(g.player.deadTimer * 0.6) * 0.5})`;
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  /* ======================================================================
     HUD
     ====================================================================== */

  /* ---------------------------------------------------------------- HUD */

  /** Chamfered armour plate — top-left and bottom-right corners cut, the
      same silhouette the menu cards use. */
  plate(x, y, w, h, c) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + c);
    ctx.closePath();
  }

  /** The winged skull bezel emblem: Nano Banana image when decoded, else Path2D fallback. */
  drawCrest(cx, y, width) {
    const ctx = this.ctx;
    const asset = this.uiAssets && this.uiAssets.crest;
    if (asset && asset.ready && asset.img && asset.img.naturalWidth > 0) {
      const img = asset.img;
      const h = width * (img.naturalHeight / img.naturalWidth);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.88)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.drawImage(img, cx - width / 2, y, width, h);
      ctx.restore();
      return;
    }
    const C = U.crest;
    const k = width / C.w;
    ctx.save();
    ctx.translate(cx - (C.w / 2) * k, y);
    ctx.scale(k, k);
    ctx.fillStyle = 'rgba(228,190,116,0.94)';
    for (let i = 0; i < C.wings.length; i++) ctx.fill(new Path2D(C.wings[i]));
    ctx.fill(new Path2D(C.skull));
    ctx.fillStyle = 'rgba(9,11,15,0.92)';
    ctx.fill(new Path2D(C.nose));
    for (let i = 0; i < C.sockets.length; i++) {
      const s = C.sockets[i];
      ctx.beginPath();
      ctx.ellipse(s[0], s[1], s[2], s[3], 0, 0, TAU);
      ctx.fill();
    }
    for (let i = 0; i < C.teeth.length; i++) {
      ctx.fillRect(C.teeth[i][0], C.teeth[i][1], C.toothW, C.toothH);
    }
    ctx.restore();
  }

  /** Armoured viewport bezel: gunmetal band, brass rim, brackets and the
      crest mounted at top centre. */
  drawFrame() {
    const ctx = this.ctx;
    const W = this.w, H = this.h, B = 13;

    const band = ctx.createLinearGradient(0, 0, 0, H);
    band.addColorStop(0, '#242935');
    band.addColorStop(0.45, '#11151c');
    band.addColorStop(1, '#1b2029');
    ctx.fillStyle = band;
    ctx.fillRect(0, 0, W, B);
    ctx.fillRect(0, H - B, W, B);
    ctx.fillRect(0, 0, B, H);
    ctx.fillRect(W - B, 0, B, H);

    // rivets
    ctx.fillStyle = 'rgba(176,190,212,0.26)';
    for (let x = 28; x < W - 22; x += 74) {
      ctx.beginPath(); ctx.arc(x, B * 0.5, 1.5, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(x, H - B * 0.5, 1.5, 0, TAU); ctx.fill();
    }
    for (let y = 28; y < H - 22; y += 74) {
      ctx.beginPath(); ctx.arc(B * 0.5, y, 1.5, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(W - B * 0.5, y, 1.5, 0, TAU); ctx.fill();
    }

    // brass inner rim
    const brass = ctx.createLinearGradient(0, 0, W, H);
    brass.addColorStop(0, 'rgba(236,200,124,0.92)');
    brass.addColorStop(0.5, 'rgba(142,104,48,0.78)');
    brass.addColorStop(1, 'rgba(236,200,124,0.92)');
    ctx.fillStyle = brass;
    ctx.fillRect(B, B, W - B * 2, 1.5);
    ctx.fillRect(B, H - B - 1.5, W - B * 2, 1.5);
    ctx.fillRect(B, B, 1.5, H - B * 2);
    ctx.fillRect(W - B - 1.5, B, 1.5, H - B * 2);

    // shadow line just inside the rim
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(B + 2, B + 2, W - (B + 2) * 2, 1);
    ctx.fillRect(B + 2, H - B - 3, W - (B + 2) * 2, 1);
    ctx.fillRect(B + 2, B + 2, 1, H - (B + 2) * 2);
    ctx.fillRect(W - B - 3, B + 2, 1, H - (B + 2) * 2);

    // corner brackets
    const L = 36, o = 3;
    ctx.strokeStyle = 'rgba(238,202,126,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(o, o + L); ctx.lineTo(o, o); ctx.lineTo(o + L, o);
    ctx.moveTo(W - o - L, o); ctx.lineTo(W - o, o); ctx.lineTo(W - o, o + L);
    ctx.moveTo(o, H - o - L); ctx.lineTo(o, H - o); ctx.lineTo(o + L, H - o);
    ctx.moveTo(W - o, H - o - L); ctx.lineTo(W - o, H - o); ctx.lineTo(W - o - L, H - o);
    ctx.stroke();

    // hazard chevrons on the lower band
    ctx.fillStyle = 'rgba(206,164,74,0.26)';
    for (let i = 0; i < 7; i++) {
      const x = 22 + i * 13;
      ctx.beginPath();
      ctx.moveTo(x, H - 3); ctx.lineTo(x + 6, H - B + 3);
      ctx.lineTo(x + 11, H - B + 3); ctx.lineTo(x + 5, H - 3);
      ctx.closePath(); ctx.fill();
      const rx = W - 22 - i * 13;
      ctx.beginPath();
      ctx.moveTo(rx, H - 3); ctx.lineTo(rx - 6, H - B + 3);
      ctx.lineTo(rx - 11, H - B + 3); ctx.lineTo(rx - 5, H - 3);
      ctx.closePath(); ctx.fill();
    }

    this.drawCrest(W / 2, 1, 148);
  }

  drawHUD(g) {
    const ctx = this.ctx;
    const p = g.player;
    const mono = 'ui-monospace, "SF Mono", Menlo, monospace';

    this.drawFrame();

    ctx.save();
    ctx.textBaseline = 'top';

    const pad = 26;                    // content inset, clear of the bezel

    /* ---------------------------------------------------- top-left block */
    ctx.font = `bold 11px ${mono}`;
    ctx.fillStyle = 'rgba(240,168,44,0.9)';
    ctx.fillText(`OP ${U.pad(g.level.index + 1, 2)} — ${g.level.name}`, pad, 22);

    ctx.fillStyle = 'rgba(198,158,92,0.28)';
    ctx.fillRect(pad, 37, 188, 1);

    ctx.font = `11px ${mono}`;
    ctx.fillStyle = 'rgba(166,178,196,0.85)';
    const obj = g.objectiveText();
    ctx.fillText(obj, pad, 43);

    /* --------------------------------------------------------------- armour */
    const ax = pad, ay = 63;
    const critical = p.armor <= 0 && !p.dead;
    const alarm = 0.5 + 0.5 * Math.sin(performance.now() / 135);
    ctx.font = `bold 10px ${mono}`;
    ctx.fillStyle = critical
      ? `rgba(255,${78 + alarm * 70 | 0},${62 + alarm * 48 | 0},${0.7 + alarm * 0.3})`
      : 'rgba(166,178,196,0.8)';
    ctx.fillText('ARMOUR', ax, ay + 1);
    for (let i = 0; i < PLAYER.maxArmor; i++) {
      const bw = 44, bh = 12, bx = ax + 62 + i * 52, by = ay;
      const fill = U.clamp01(p.armor - i);

      this.plate(bx, by, bw, bh, 3);
      ctx.fillStyle = critical
        ? `rgba(255,46,36,${0.10 + alarm * 0.26})`
        : 'rgba(255,255,255,0.055)';
      ctx.fill();

      if (fill > 0) {
        if (p.armor <= 1) {
          const pulse = 0.6 + Math.sin(performance.now() / 240) * 0.4;
          ctx.globalAlpha = 0.6 + pulse * 0.4;
        }
        ctx.save();
        this.plate(bx, by, bw, bh, 3);
        ctx.clip();
        ctx.fillStyle = i === 0 ? '#7fd6ff' : '#3f8fc4';
        ctx.fillRect(bx, by, bw * fill, bh);
        ctx.restore();
        ctx.globalAlpha = 1;
      }

      ctx.save();
      if (critical) {
        ctx.shadowColor = 'rgba(255,54,38,0.95)';
        ctx.shadowBlur = 6 + alarm * 9;
      }
      this.plate(bx, by, bw, bh, 3);
      ctx.strokeStyle = critical
        ? `rgba(255,${64 + alarm * 80 | 0},${50 + alarm * 55 | 0},${0.55 + alarm * 0.45})`
        : (fill > 0 ? 'rgba(168,224,255,0.85)' : 'rgba(158,120,58,0.48)');
      ctx.lineWidth = critical ? 1.8 : 1;
      ctx.stroke();
      ctx.restore();
    }

    /* -------------------------------------------------------------- score */
    ctx.textAlign = 'right';
    ctx.font = `bold 24px ${mono}`;
    ctx.fillStyle = '#f2f5f8';
    ctx.fillText(U.commas(g.score), this.w - pad, 20);
    ctx.font = `10px ${mono}`;
    ctx.fillStyle = 'rgba(166,178,196,0.8)';
    ctx.fillText('PURGE SCORE', this.w - pad, 48);

    ctx.font = `bold 15px ${mono}`;
    ctx.fillStyle = g.time > g.level.par ? '#ff6a5a' : '#c8d2e0';
    ctx.fillText(U.formatClock(g.time), this.w - pad, 66);
    ctx.font = `10px ${mono}`;
    ctx.fillStyle = 'rgba(126,138,156,0.85)';
    ctx.fillText('PAR ' + U.formatTime(g.level.par), this.w - pad, 86);

    /* ------------------------------------------------------------- combo */
    if (g.combo > 1) {
      const k = U.clamp01(g.comboTimer / g.comboWindow);
      ctx.textAlign = 'right';
      ctx.font = `bold 30px ${mono}`;
      const col = g.combo >= 8 ? '#ff3b30' : (g.combo >= 4 ? '#ff9a3c' : '#f0d060');
      ctx.fillStyle = col;
      ctx.fillText('×' + g.combo, this.w - pad, 112);
      // decaying bar
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(this.w - 146, 146, 120, 3);
      ctx.fillStyle = col;
      ctx.fillRect(this.w - 146, 146, 120 * k, 3);
    }

    /* ------------------------------------------------------------ weapons */
    const bx = pad, by = this.h - 68;
    const has = p.owned;
    ctx.textAlign = 'left';

    if (PAD.mode === 'pad') {
      ctx.font = `bold 9px ${mono}`;
      ctx.fillStyle = 'rgba(166,178,196,0.55)';
      ctx.fillText('RT / RB  ATTACK   ·   LT / LB  SHOVE   ·   A  DASH   ·   Y  SLOW-MO   ·   B / D-PAD  SWAP   ·   R3  RELOAD',
        bx + 3, by - 13);
    }

    const slot = (i, label, active, dim, extra) => {
      const sx = bx + i * 132;
      const w = 124, h = 44, c = 9;

      if (active) {
        ctx.save();
        ctx.shadowColor = 'rgba(255,74,44,0.55)';
        ctx.shadowBlur = 16;
        this.plate(sx, by, w, h, c);
        ctx.fillStyle = 'rgba(140,26,20,0.55)';
        ctx.fill();
        ctx.restore();
      } else {
        this.plate(sx, by, w, h, c);
        ctx.fillStyle = dim ? 'rgba(8,10,14,0.40)' : 'rgba(10,13,18,0.62)';
        ctx.fill();
      }

      this.plate(sx, by, w, h, c);
      ctx.strokeStyle = active ? 'rgba(240,204,128,0.95)'
        : (dim ? 'rgba(96,104,120,0.30)' : 'rgba(158,120,58,0.5)');
      ctx.lineWidth = active ? 1.6 : 1;
      ctx.stroke();

      ctx.font = `bold 10px ${mono}`;
      ctx.fillStyle = active ? 'rgba(255,222,150,0.95)' : 'rgba(150,160,178,0.55)';
      ctx.fillText(String(i + 1), sx + 9, by + 7);

      ctx.font = `bold 11px ${mono}`;
      ctx.fillStyle = dim ? 'rgba(132,142,158,0.45)' : (active ? '#fff4e0' : '#b7c2d2');
      ctx.fillText(label, sx + 22, by + 7);

      ctx.font = `bold 13px ${mono}`;
      const hot = !dim && extra && extra.hot;
      if (hot) {
        // The spin cut is live: the slot label breathes cyan so the player can
        // see the rev upgrade firing without looking away from the fight.
        ctx.save();
        ctx.shadowColor = 'rgba(122,222,255,0.95)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = `rgba(196,244,255,${0.7 + 0.3 * Math.sin(performance.now() / 90)})`;
      } else {
        ctx.fillStyle = dim ? 'rgba(132,142,158,0.4)'
          : (extra && extra.warn ? '#ff6a5a' : '#f0b03c');
      }
      ctx.fillText(dim ? '—' : (extra ? extra.text : ''), sx + 22, by + 24);
      if (hot) ctx.restore();
    };

    const spinning = p.weapon === 'sword' && p.dashSpin && p.dash > 0;
    slot(0, 'CHAIN SWORD', p.weapon === 'sword', !has.sword, {
      text: spinning ? 'SPINNING' : (p.dashSpin ? 'SPIN READY' : 'REVVING'),
      hot: spinning,
    });
    slot(1, 'BOLTGUN', p.weapon === 'bolter', !has.bolter,
      { text: (p.mag + ' / ' + p.reserve), warn: p.mag === 0 });
    slot(2, 'MELTAGUN', p.weapon === 'melta', !has.melta,
      { text: (p.meltaMag + ' / ' + p.meltaReserve), warn: p.meltaMag === 0 });

    /* ------------------------------------------------------------ slow-mo */
    const slowLeft = g.slowmo > 0 ? g.slowmo : 0;
    const slowCharges = g.slowCharges();
    const spw = 206, sph = 44;
    const spx = this.w - pad - spw, spy = this.h - 68;
    const padOn = typeof PAD !== 'undefined' && PAD.mode === 'pad';

    this.plate(spx, spy, spw, sph, 9);
    ctx.fillStyle = slowLeft > 0
      ? 'rgba(24,74,92,0.62)'
      : (slowCharges > 0 ? 'rgba(66,50,22,0.55)' : 'rgba(10,13,18,0.62)');
    ctx.fill();

    this.plate(spx, spy, spw, sph, 9);
    ctx.strokeStyle = slowLeft > 0
      ? 'rgba(126,224,255,0.95)'
      : (slowCharges > 0 ? 'rgba(240,204,128,0.8)' : 'rgba(158,120,58,0.4)');
    ctx.lineWidth = slowLeft > 0 ? 1.6 : 1;
    ctx.stroke();

    ctx.font = `bold 9px ${mono}`;
    ctx.fillStyle = slowLeft > 0
      ? 'rgba(180,240,255,0.9)' : 'rgba(166,178,196,0.8)';
    ctx.fillText('CELERITAS REFLEX', spx + 10, spy + 7);

    ctx.font = `bold 12px ${mono}`;
    if (slowLeft > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(performance.now() / 95);
      ctx.fillStyle = `rgba(196,244,255,${pulse})`;
      ctx.fillText(slowLeft.toFixed(1) + 's', spx + 10, spy + 20);
    } else if (slowCharges > 0) {
      ctx.fillStyle = '#ffe6a8';
      ctx.fillText('READY' + (slowCharges > 1 ? ' ×' + slowCharges : '') +
        ' · ' + (padOn ? 'Y' : 'E'), spx + 10, spy + 20);
    } else {
      const into = g.score % g.slowInterval;
      ctx.fillStyle = 'rgba(205,214,228,0.78)';
      ctx.fillText('CHARGE ' + U.commas(into) + ' / ' + U.commas(g.slowInterval),
        spx + 10, spy + 20);
    }

    const barX = spx + 10, barY = spy + 35, barW = spw - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.fillRect(barX, barY, barW, 3);
    if (slowLeft > 0) {
      ctx.fillStyle = '#7fe0ff';
      ctx.fillRect(barX, barY, barW * U.clamp01(slowLeft / g.slowDuration), 3);
    } else if (slowCharges > 0) {
      ctx.fillStyle = '#f0c46c';
      ctx.fillRect(barX, barY, barW, 3);
    } else {
      ctx.fillStyle = 'rgba(240,196,108,0.75)';
      ctx.fillRect(barX, barY,
        barW * U.clamp01((g.score % g.slowInterval) / g.slowInterval), 3);
    }

    /* ------------------------------------------------------- objective pip */
    ctx.textAlign = 'left';

    /* -------------------------------------------------------- crosshair */
    let mx = this.mouse.x, my = this.mouse.y;
    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') {
      // The twin-stick reticle sits a little ahead of the marine along the
      // right-stick vector, and never runs off the glass.
      const a = g.padAim == null ? p.aim : g.padAim;
      mx = U.clamp(this.ox + p.x + Math.cos(a) * 250, 34, this.w - 34);
      my = U.clamp(this.oy + p.y + Math.sin(a) * 250, 34, this.h - 34);
    }
    ctx.strokeStyle = p.weapon === 'bolter' ? 'rgba(255,180,110,0.9)'
      : (p.weapon === 'melta' ? 'rgba(150,225,255,0.95)' : 'rgba(220,235,255,0.85)');
    ctx.lineWidth = 1.5;
    const gap = 4 + (p.weapon === 'bolter' ? p.recoil * 6 : (p.weapon === 'melta' ? p.recoil * 9 : 0));
    ctx.beginPath();
    ctx.moveTo(mx - gap - 8, my); ctx.lineTo(mx - gap, my);
    ctx.moveTo(mx + gap, my); ctx.lineTo(mx + gap + 8, my);
    ctx.moveTo(mx, my - gap - 8); ctx.lineTo(mx, my - gap);
    ctx.moveTo(mx, my + gap); ctx.lineTo(mx, my + gap + 8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillRect(mx - 1, my - 1, 2, 2);

    /* --------------------------------------------- off-screen nest arrows */
    this.drawObjectiveArrows(g);

    /* --------------------------------------------------- extraction timer */
    if (g.purgeTimer > 0) {
      ctx.textAlign = 'center';
      ctx.font = `bold 42px ${mono}`;
      ctx.fillStyle = '#c98cff';
      ctx.globalAlpha = 0.75 + Math.sin(performance.now() / 90) * 0.25;
      ctx.fillText('PURGING', this.w / 2, this.h * 0.30);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left';
    }

    /* ------------------------------------------------------ boss entrance */
    if (g.arenaIntro > 0) {
      const k = U.clamp01(g.arenaIntro / 3);
      ctx.save();
      ctx.textAlign = 'center';
      ctx.globalAlpha = U.clamp01(k * 2.2) * 0.92;
      ctx.font = `bold 54px ${mono}`;
      ctx.fillStyle = '#ff2b3c';
      ctx.fillText('HIVE TYRANT', this.w / 2, this.h * 0.38);
      ctx.font = `bold 16px ${mono}`;
      ctx.fillStyle = 'rgba(230,210,255,0.92)';
      ctx.fillText('THE PIT IS SEALED', this.w / 2, this.h * 0.38 + 60);
      ctx.restore();
    }

    /* --------------------------------------------------------- boss bar */
    const boss = g.liveBoss();
    if (boss && g.bossBarVisible()) {
      const bw = 460, bh = 12;
      const bxx = (this.w - bw) / 2, byy = 58;
      ctx.fillStyle = 'rgba(6,8,12,0.72)';
      ctx.fillRect(bxx - 10, byy - 22, bw + 20, 44);
      ctx.strokeStyle = 'rgba(158,120,58,0.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bxx - 9.5, byy - 21.5, bw + 19, 43);
      ctx.textAlign = 'center';
      ctx.font = `bold 12px ${mono}`;
      ctx.fillStyle = '#ff5a6a';
      ctx.fillText('HIVE TYRANT', this.w / 2, byy - 16);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(bxx, byy, bw, bh);
      ctx.fillStyle = '#ff2b3c';
      ctx.fillRect(bxx, byy, bw * U.clamp01(boss.hp / boss.maxHp), bh);
      ctx.strokeStyle = 'rgba(255,90,106,0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bxx + 0.5, byy + 0.5, bw - 1, bh - 1);
    }

    ctx.restore();
  }

  drawObjectiveArrows(g) {
    const ctx = this.ctx;
    const targets = [];
    if (g.level.objective === 'nests') {
      for (let i = 0; i < g.nests.length; i++) if (!g.nests[i].dead) targets.push(g.nests[i]);
    } else {
      let n = 0;
      for (let i = 0; i < g.xenos.length && n < 1; i++) { if (!g.xenos[i].dead) { targets.push(g.xenos[i]); n++; } }
    }
    if (g.level.objective === 'purge') return;

    for (let i = 0; i < targets.length && i < 6; i++) {
      const t = targets[i];
      const sx = t.x + this.ox, sy = t.y + this.oy;
      const margin = 34;
      if (sx > margin && sx < this.w - margin && sy > margin && sy < this.h - margin) continue;
      const cx = this.w / 2, cy = this.h / 2;
      const a = Math.atan2(sy - cy, sx - cx);
      const R = Math.min(this.w, this.h) / 2 - margin;
      const px = cx + Math.cos(a) * R, py = cy + Math.sin(a) * R;
      const dist = Math.round(U.dist(g.player.x, g.player.y, t.x, t.y) / TILE);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(200,140,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(10, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(200,140,255,0.75)';
      ctx.textAlign = 'center';
      ctx.fillText(dist + 'm', px, py + 16);
      ctx.textAlign = 'left';
    }
  }
}
