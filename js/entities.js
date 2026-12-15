'use strict';
/* ==========================================================================
   entities.js — the marine, the brood, bulkhead doors, spore chimneys,
   pickups and projectiles, plus the tile-collision helper they all use.

   Everything is deliberately one-hit-lethal: a termagant that reaches you
   ends the run, and a chainsword that reaches it turns it into paste. Flak
   plates are the only cushion.
   ========================================================================== */

/* ---------------------------------------------------------------- physics */

const Physics = {

  /** Is this world-space point inside something you cannot walk through? */
  solidAt(g, x, y) {
    const tx = (x / TILE) | 0, ty = (y / TILE) | 0;
    if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) return true;
    const t = g.tiles[ty * g.w + tx];
    return t === T_WALL || t === T_WALL_D || t === T_VOID || t === T_DOOR || t === T_NEST;
  },

  /** Push a circle of radius r out of any tiles it now overlaps. */
  resolve(g, e, r, axis, dir) {
    const minTx = ((e.x - r) / TILE) | 0, maxTx = ((e.x + r) / TILE) | 0;
    const minTy = ((e.y - r) / TILE) | 0, maxTy = ((e.y + r) / TILE) | 0;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) {
          // outside the deck: shove back inside
          if (axis === 'x') e.x = U.clamp(e.x, r, g.w * TILE - r);
          else e.y = U.clamp(e.y, r, g.h * TILE - r);
          continue;
        }
        const t = g.tiles[ty * g.w + tx];
        if (t !== T_WALL && t !== T_WALL_D && t !== T_VOID && t !== T_DOOR && t !== T_NEST) continue;

        const rx = tx * TILE, ry = ty * TILE;
        const nx = U.clamp(e.x, rx, rx + TILE);
        const ny = U.clamp(e.y, ry, ry + TILE);
        const dx = e.x - nx, dy = e.y - ny;
        if (dx * dx + dy * dy >= r * r) continue;

        if (axis === 'x') {
          const d = dir !== 0 ? dir : (dx >= 0 ? 1 : -1);
          if (d > 0) e.x = rx - r;
          else if (d < 0) e.x = rx + TILE + r;
          else e.x = dx >= 0 ? rx - r : rx + TILE + r;
        } else {
          const d = dir !== 0 ? dir : (dy >= 0 ? 1 : -1);
          if (d > 0) e.y = ry - r;
          else if (d < 0) e.y = ry + TILE + r;
          else e.y = dy >= 0 ? ry - r : ry + TILE + r;
        }
      }
    }
  },

  /** Axis-separated circle move with tile collision. */
  move(g, e, dx, dy, r) {
    // A powered shove can cover most of a tile in one low-FPS frame. Split
    // the step so a fast light xeno cannot skip clean through a bulkhead.
    const step = Math.max(2, r * 0.5);
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / step));
    const sx = dx / steps, sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      if (sx !== 0) {
        e.x += sx;
        Physics.resolve(g, e, r, 'x', Math.sign(sx));
      }
      if (sy !== 0) {
        e.y += sy;
        Physics.resolve(g, e, r, 'y', Math.sign(sy));
      }
    }
  },

  /** Bresenham-ish line-of-sight test between two world points. */
  los(g, x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return true;
    const steps = Math.ceil(dist / (TILE * 0.4));
    const sx = dx / steps, sy = dy / steps;
    let x = x0, y = y0;
    for (let i = 0; i < steps; i++) {
      x += sx; y += sy;
      if (Physics.solidAt(g, x, y)) return false;
    }
    return true;
  },
};

/* ==========================================================================
   Bulkhead door
   ========================================================================== */

class Door {
  constructor(tx, ty, axis) {
    this.tx = tx; this.ty = ty;
    this.x = tx * TILE + TILE / 2;
    this.y = ty * TILE + TILE / 2;
    this.axis = axis || 'v';    // 'v' = slides across a vertical corridor
    this.open = false;
    this.broken = false;
    this.locked = false;        // boss arena seal: the marine cannot open it
    this.hp = 3;
    this.slide = 0;             // 0 shut, 1 retracted
    this.jolt = 0;
    this.sparks = 0;
  }

  get solid() { return !this.open && !this.broken; }

  setOpen(g, open, silent) {
    if (this.broken || this.open === open) return false;
    if (open && this.locked) return false;
    this.open = open;
    g.setTile(this.tx, this.ty, open ? (g.baseFloor || T_FLOOR) : T_DOOR);
    if (!silent) SND.door(open);
    return true;
  }

  /** Xenos shoulder-charge doors; enough hits and the door ceases to exist. */
  hit(dmg, g) {
    if (this.broken) return;
    this.hp -= dmg;
    this.jolt = 1;
    g.spark(this.x, this.y, 6, '#ffcf7a');
    if (this.hp <= 0) this.shatter(g);
    else SND.door(this.open);
  }

  shatter(g) {
    this.broken = true;
    this.open = true;
    this.slide = 1;
    g.setTile(this.tx, this.ty, g.baseFloor || T_FLOOR);
    g.debris(this.x, this.y, 14);
    g.decal(this.x, this.y, 0.55, '#1b2028');
    g.shake(9);
    SND.breach();
    g.noise(this.x, this.y, 420);
  }

  update(dt) {
    const target = (this.open || this.broken) ? 1 : 0;
    this.slide = U.damp(this.slide, target, 9, dt);
    // Damp is asymptotic; snap the last sliver so an open door is fully open.
    if (Math.abs(this.slide - target) < 0.001) this.slide = target;
    this.jolt = Math.max(0, this.jolt - dt * 3);
    this.sparks = Math.max(0, this.sparks - dt * 4);
  }
}

/* ==========================================================================
   Wall vent — a service grille in the hull. It watches a straight lane into
   the room. When the marine crosses the lane the grey-barred cover blows off,
   slides across the deck and settles; the torn hole left behind spills a small
   brood that is already locked onto him. The wall stays solid scenery.
   ========================================================================== */

class Vent {
  constructor(tx, ty, dx, dy, run) {
    this.tx = tx; this.ty = ty;
    this.x = tx * TILE + TILE / 2;
    this.y = ty * TILE + TILE / 2;
    this.dx = dx; this.dy = dy;
    this.faceX = this.x + dx * TILE * 0.5;
    this.faceY = this.y + dy * TILE * 0.5;
    this.run = run;
    // The sight lane is ten tiles long; bulkheads and closed doors stop it
    // short. `run` is only the placement-time open length used by Levels.
    this.reach = 10 * TILE;
    this.seed = Math.random() * TAU;
    this.triggered = false;
    this.open = 0;
    this.spawned = false;
    this.spawnTimer = 0;
    this.cover = null;             // the grille once it has been blown off
    this.count = 3 + ((Math.random() * 4) | 0);   // 3..6
  }

  /** The marine is on the vent's sight lane, with a clear run to it. */
  canSee(g) {
    if (this.triggered || g.state !== 'play') return false;
    const p = g.player;
    if (!p || p.dead) return false;
    const rx = p.x - this.faceX, ry = p.y - this.faceY;
    const along = rx * this.dx + ry * this.dy;
    if (along < 0 || along > this.reach) return false;
    const side = Math.abs(rx * this.dy - ry * this.dx);
    if (side > p.r + 8) return false;
    return Physics.los(g, this.faceX, this.faceY, p.x, p.y);
  }

  trigger(g) {
    this.triggered = true;
    this.open = 0;
    this.spawnTimer = 0.22;

    // The grille is a separate loose object now: it kicks out of its frame,
    // spins once or twice, then scrapes across the deck and stops.
    const px = -this.dy, py = this.dx;
    const side = U.rand(-32, 32);
    const speed = U.rand(120, 175);
    this.cover = {
      x: this.faceX + this.dx * 5,
      y: this.faceY + this.dy * 5,
      vx: this.dx * speed + px * side,
      vy: this.dy * speed + py * side,
      rot: Math.atan2(this.dy, this.dx) + U.rand(-0.12, 0.12),
      spin: U.rand(-3.2, 3.2),
      age: 0,
      lift: 1,
      rest: false,
    };

    SND.breach();
    g.shake(7);
    g.ring(this.faceX, this.faceY, '#ff7a4d', 36, 0.32, 2);
    g.spark(this.faceX, this.faceY, 10, '#ffcf7a');
    g.gore(this.faceX, this.faceY, this.dx, this.dy, 5, '#6d43a8');
  }

  /** Let the blown-off grille clatter across the floor and settle. */
  updateCover(dt, g) {
    const c = this.cover;
    if (!c || c.rest) return;

    c.age += dt;
    c.vx *= Math.exp(-3.8 * dt);
    c.vy *= Math.exp(-3.8 * dt);
    c.spin *= Math.exp(-3.4 * dt);
    c.lift = Math.max(0, 1 - c.age / 0.22);

    const nx = c.x + c.vx * dt;
    const ny = c.y + c.vy * dt;
    if (Physics.solidAt(g, nx, ny)) {
      c.vx = c.vy = 0;
      c.spin = 0;
      c.rest = true;
      c.lift = 0;
      return;
    }
    c.x = nx;
    c.y = ny;
    c.rot += c.spin * dt;

    if (c.age > 0.2 && Math.hypot(c.vx, c.vy) < 7 && Math.abs(c.spin) < 0.3) {
      c.vx = c.vy = 0;
      c.spin = 0;
      c.rest = true;
      c.lift = 0;
    }
  }

  /** Empty the vent: small broods only, all born hunting. */
  burst(g) {
    const p = g.player;
    if (!p || p.dead) return;
    const px = -this.dy, py = this.dx;
    for (let i = 0; i < this.count; i++) {
      const lateral = (i - (this.count - 1) * 0.5) * 6 + U.rand(-1.5, 1.5);
      const forward = 13 + (i % 3) * 9 + U.rand(0, 6);
      const kind = U.pick(['gaunt', 'hormagaunt', 'ripper']);
      const x = g.spawnXeno(kind,
        this.faceX + this.dx * forward + px * lateral,
        this.faceY + this.dy * forward + py * lateral, true);
      if (!x) continue;
      x.birth = U.rand(0.18, 0.34);
      x.scanned = true;              // no chorus of arrival screeches
      x.state = 'hunt';
      x.target.x = p.x;
      x.target.y = p.y;
      x.mood = 1;
      x.seenAt = g.time;
      x.facing = Math.atan2(p.y - x.y, p.x - x.x);
    }
    g.shake(5);
    SND.screech(true);
  }

  update(dt, g) {
    this.updateCover(dt, g);
    if (this.triggered) {
      this.open = Math.min(1, this.open + dt * 5.5);
      this.spawnTimer -= dt;
      if (!this.spawned && this.spawnTimer <= 0) {
        this.spawned = true;
        this.burst(g);
      }
      return;
    }
    const t = g.tiles[this.ty * g.w + this.tx];
    if (t !== T_WALL && t !== T_WALL_D) return;
    if (this.canSee(g)) this.trigger(g);
  }
}

/* ==========================================================================
   Spore chimney — the brood's source. Kill it and the flood stops.
   ========================================================================== */

class Nest {
  constructor(x, y, levelIndex) {
    this.x = x; this.y = y;
    this.r = 19;
    this.maxHp = 8 + (levelIndex || 0) * 2;
    this.hp = this.maxHp;
    this.dead = false;
    this.pulse = Math.random() * TAU;
    this.timer = 1.5 + Math.random() * 2;
    this.charge = 0;
    this.stunned = 0;
    this.hurtFlash = 0;
    this.tx = (x / TILE) | 0;
    this.ty = (y / TILE) | 0;
    // A chimney floods the deck, but never without end: it keeps at most this
    // many of its own children alive at once. Kill them and it breeds again.
    this.broodCap = 10;
  }

  update(dt, g) {
    this.pulse += dt * 2.1;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    if (this.dead) return;

    if (this.stunned > 0) { this.stunned -= dt; return; }

    this.timer -= dt;
    // The chimney swells before each birthing, so the player can read it.
    this.charge = U.clamp01(1 - this.timer / 1.2);
    if (this.timer <= 0) {
      this.timer = 3.4 + Math.random() * 2.2;
      this.charge = 0;
      if (this.liveBrood(g) < this.broodCap &&
          g.liveXenos() < g.spawnCap && !g.player.dead) {
        const a = Math.random() * TAU;
        const spawnKind = g.level.index >= 3 && U.chance(0.28) ? 'ripper'
                        : (g.level.index >= 2 && U.chance(0.16) ? 'hormagaunt' : 'gaunt');
        const x = g.spawnXeno(spawnKind, this.x + Math.cos(a) * 26, this.y + Math.sin(a) * 26, true);
        if (x) x.nest = this;          // so the chimney can count its own brood
        g.gore(this.x + Math.cos(a) * 20, this.y + Math.sin(a) * 20, Math.cos(a), Math.sin(a), 5, '#6d43a8');
        SND.screech(true);
        g.shake(2.5);
      }
    }
  }

  /** How many of this chimney's own children are still alive. */
  liveBrood(g) {
    let n = 0;
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (!x.dead && x.nest === this) n++;
    }
    return n;
  }

  hit(dmg, g) {
    if (this.dead) return;
    this.hp -= dmg;
    this.hurtFlash = 1;
    this.stunned = 0.5;
    g.gore(this.x + U.rand(-10, 10), this.y + U.rand(-10, 10), U.rand(-1, 1), U.rand(-1, 1), 6, '#7d4ac0');
    g.ring(this.x, this.y, '#a06cff', 74, 0.32, 2);
    if (this.hp <= 0) { this.destroy(g); return; }
    g.nestScream(this);
    SND.screech(true);
    SND.gore(0.8);
  }

  destroy(g) {
    this.dead = true;
    g.setTile(this.tx, this.ty, g.baseFloor || T_FLOOR);
    g.decal(this.x, this.y, 1.5, '#3a1d5c');
    g.gore(this.x, this.y, 0, 0, 46, '#7d4ac0');
    g.debris(this.x, this.y, 10);
    g.shake(22);
    g.flash('#a06cff', 0.35);
    SND.breach();
    SND.gore(0.55);
    SND.stab(1);
    SND.screech(true);
    // death throes: whatever was incubating comes out early
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + Math.random();
      g.spawnXeno('gaunt', this.x + Math.cos(a) * 34, this.y + Math.sin(a) * 34, false);
    }
    // The death scream reaches every xeno in line of sight, including the
    // brood that just burst out of the collapsing chimney.
    g.nestScream(this);
    g.onNestDestroyed(this);
  }
}

/* ==========================================================================
   Pickups
   ========================================================================== */

const PICKUP_INFO = {
  sword:  { label: 'CHAINSWORD',  color: '#ffd27a' },
  bolter: { label: 'BOLTGUN',      color: '#ff9a5c' },
  melta:  { label: 'MELTAGUN',     color: '#7fe6ff' },
  meltaAmmo: { label: 'MELTA CANISTER', color: '#b6f2ff' },
  ammo:   { label: 'BOLT MAGAZINE',color: '#ffc46b' },
  flak:   { label: 'FLAK PLATE',   color: '#79d8ff' },
};

class Pickup {
  constructor(kind, x, y) {
    this.kind = kind;
    this.x = x; this.y = y;
    this.taken = false;
    this.bob = Math.random() * TAU;
  }
  update(dt) { this.bob += dt * 3; }
}

/* ==========================================================================
   Projectiles — mass-reactive bolts and warp spines
   ========================================================================== */

class Proj {
  constructor(x, y, vx, vy, friendly, kind, owner) {
    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;
    this.friendly = friendly;
    this.kind = kind || (friendly ? 'bolt' : 'spine');
    this.owner = owner || null;      // who spat it, so a kill can be credited
    this.dead = false;
    this.life = 2.4;
    this.r = 3;
    this.trail = [];
    this.angle = Math.atan2(vy, vx);
  }

  update(dt, g) {
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }

    const steps = 3;              // sub-stepping keeps fast rounds from tunnelling
    const sx = (this.vx * dt) / steps, sy = (this.vy * dt) / steps;

    for (let i = 0; i < steps; i++) {
      this.x += sx; this.y += sy;

      if (Physics.solidAt(g, this.x, this.y)) {
        this.impactWall(g);
        return;
      }

      if (this.friendly) {
        for (let k = 0; k < g.xenos.length; k++) {
          const x = g.xenos[k];
          if (x.dead) continue;
          if (U.dist2(this.x, this.y, x.x, x.y) < (x.r + this.r) * (x.r + this.r)) {
            this.impactXeno(g, x);
            return;
          }
        }
        for (let k = 0; k < g.nests.length; k++) {
          const n = g.nests[k];
          if (n.dead) continue;
          if (U.dist2(this.x, this.y, n.x, n.y) < (n.r + this.r) * (n.r + this.r)) {
            this.dead = true;
            this.detonate(g);
            SND.boltImpact();
            n.hit(3, g);
            return;
          }
        }
      } else {
        const p = g.player;
        if (!p.dead && U.dist2(this.x, this.y, p.x, p.y) < (p.r + this.r) * (p.r + this.r)) {
          this.dead = true;
          g.gore(this.x, this.y, this.vx * 0.01, this.vy * 0.01, 5, '#c9a7ff');
          p.hit(g, 0.5, this.owner);   // a spine chips half a plate
          return;
        }
      }
    }

    this.trail.push(this.x, this.y);
    if (this.trail.length > 8) this.trail.splice(0, 2);
  }

  impactWall(g) {
    this.dead = true;
    // A bolt only chips the plate; it takes a melta to open a hole.
    if (this.friendly) g.damageWall(this.x, this.y, 1);
    g.spark(this.x, this.y, 8, '#ffdca0');
    g.decal(this.x, this.y, 0.22, '#05070a');
    if (this.kind === 'bolt') { this.detonate(g); SND.boltImpact(); }
  }

  impactXeno(g, x) {
    this.dead = true;
    this.detonate(g);
    SND.boltImpact();
    x.hit(4, this.vx, this.vy, g, 'bolter');
  }

  /** Bolts are mass-reactive: they go off on contact and shred the swarm. */
  detonate(g) {
    const R = 30;
    g.explosion(this.x, this.y, R);
    for (let k = 0; k < g.xenos.length; k++) {
      const x = g.xenos[k];
      if (x.dead) continue;
      if (U.dist2(this.x, this.y, x.x, x.y) < R * R) {
        x.hit(2, (x.x - this.x) * 6, (x.y - this.y) * 6, g, 'bolter');
      }
    }
    for (let k = 0; k < g.doors.length; k++) {
      const d = g.doors[k];
      if (d.solid && U.dist2(this.x, this.y, d.x, d.y) < R * R * 1.4) d.hit(1, g);
    }
    // blast scabs the bulkheads around the impact but never breaks them
    if (this.friendly) g.damageWallRadius(this.x, this.y, R, 1);
    g.shake(3);
  }
}

/* ==========================================================================
   Tyranid broods
   ========================================================================== */

const XENO_TYPES = {
  gaunt: {
    name: 'TERMAGANT', hp: 1, speed: 122, r: 9, mass: 1,
    sight: 330, fov: 1.75, score: 100,
    body: '#5b2f8f', carapace: '#31194d', claw: '#e8dcff', eye: '#b06cff',
  },
  hormagaunt: {
    name: 'HORMAGAUNT', hp: 1, speed: 140, r: 10, mass: 0.9,
    sight: 400, fov: 1.5, score: 150,
    // The red ones pounce like the tyrant, but telegraph it longer and cross
    // the deck slower. Contact is still one armour plate, never a one-shot.
    pounce: { cd: [4.2, 7.5], wind: 0.72, speed: 520, min: 90, max: 360, shock: 0 },
    body: '#7a2f2f', carapace: '#4a1a1a', claw: '#ffe0d0', eye: '#ff7a4d',
  },
  warrior: {
    name: 'WARRIOR', hp: 4, speed: 94, r: 14, mass: 2.2,
    sight: 450, fov: 1.25, score: 300,
    ranged: { cd: 1.8, speed: 340, range: 430, keep: 230 },
    body: '#2f5f8f', carapace: '#1b3a5c', claw: '#d6f0ff', eye: '#5fd0ff',
  },
  ripper: {
    name: 'RIPPER', hp: 1, speed: 158, r: 7, mass: 0.6,
    sight: 240, fov: 2.8, score: 80,
    body: '#8f5f2f', carapace: '#5c3a1b', claw: '#ffe6c0', eye: '#ffc46b',
  },
  carnifex: {
    name: 'CARNIFEX', hp: 25, speed: 78, r: 24, mass: 6, gib: true,
    sight: 560, fov: 1.45, score: 1500,
    body: '#3f2f5f', carapace: '#241b3a', claw: '#f0e0ff', eye: '#ff4d4d',
  },
  /* The final-room boss: a carnifex grown into a synaptic monster. It soaks
     a meltagun blast and change, spits spines, leaps the chamber to run you
     down, and bellows fresh broods out of its own hide. */
  tyrant: {
    name: 'HIVE TYRANT', hp: 90, speed: 74, r: 30, mass: 9, boss: true, gib: true,
    sight: 640, fov: 1.5, score: 4000,
    ranged: { cd: 1.5, speed: 410, range: 540, keep: 250 },
    pounce: { cd: [4.5, 8], wind: 0.55, speed: 940, min: 170, max: 640, shock: 92 },
    body: '#6a6a86', carapace: '#3a2b52', claw: '#f4e8ff', eye: '#ff2d55',
  },
};

class Xeno {
  constructor(type, x, y) {
    const d = XENO_TYPES[type];
    this.type = type;
    this.def = d;
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.r = d.r;
    this.hp = d.hp;
    this.maxHp = d.hp;
    this.dead = false;

    this.angle = Math.random() * TAU;
    this.facing = this.angle;
    this.state = 'idle';         // idle | investigate | hunt
    this.mood = 0;               // 0..1 aggression, drives animation + audio
    this.target = { x, y };
    this.seenAt = 0;
    this.lostTimer = 0;
    this.stagger = 0;
    this.dashWall = 0;           // seconds left in which a shove can pin it to a wall
    this.wallKilled = false;     // died against a bulkhead: the wall carries the stain
    this.hurtFlash = 0;
    this.fireCd = U.rand(0.6, 2.2);
    this.gunKick = 0;           // warrior bio-rifle recoil / muzzle flash timer
    this.roarCd = U.rand(4, 8);
    this.wanderCd = U.rand(0.5, 2.5);
    this.blocked = 0;
    this.birth = 0.34;
    this.stepPhase = Math.random() * TAU;
    this.walkPhase = Math.random();
    this.attackAnim = 0;
    this.attackDur = 0.285;
    this.attackCd = 0;
    this.spawnFromNest = false;
    this.nest = null;           // the chimney that birthed this one, if any
    this.scanned = false;
    // boss / pouncer arena state
    this.lockedOn = false;      // the arena seal: it never loses the marine
    this.revealed = false;      // boss health bar stays hidden until room entry or sight+roar
    this.pounceCd = d.pounce ? U.rand(d.pounce.cd[0], d.pounce.cd[1]) : U.rand(3, 6);
    this.pounceWind = 0;        // rearing back before the leap
    this.pounceAir = 0;         // ballistic flight
    this.pounces = 0;
    // ripper flanking
    this.flankSide = 0;         // -1 = marine's left, +1 = his right
    this.flankLocked = false;   // committed to a side while the marine stands
    this.flankPhase = 0;        // 0 = swing wide, 1 = close in for the bite
    this.flankClock = 0;        // seconds spent on the current flank
  }

  /* ------------------------------------------------------------- senses */

  canSee(g) {
    const p = g.player;
    if (p.dead) return false;
    const d = U.dist(this.x, this.y, p.x, p.y);
    if (d > this.def.sight) return false;
    const a = Math.atan2(p.y - this.y, p.x - this.x);
    if (Math.abs(U.angDiff(a, this.facing)) > this.def.fov / 2) return false;
    return Physics.los(g, this.x, this.y, p.x, p.y);
  }

  alert(g, x, y, propagate) {
    if (this.dead) return;
    if (this.state !== 'hunt') {
      this.state = 'hunt';
      if (!this.scanned) { this.scanned = true; SND.screech(true); }
    }
    if (x !== undefined) { this.target.x = x; this.target.y = y; this.seenAt = g.time; }
    this.mood = 1;
    if (propagate) g.noise(this.x, this.y, 300, this);
  }

  /**
   * True when another xeno is already pressing the marine from his front.
   * A ripper reads that as a cue to swing wide rather than joining the
   * frontal crush. "Front" is the marine's aim, which is what he is covering.
   */
  frontThreat(g) {
    const p = g.player;
    if (p.dead) return false;
    const fx = Math.cos(p.aim), fy = Math.sin(p.aim);
    for (let i = 0; i < g.xenos.length; i++) {
      const o = g.xenos[i];
      if (o === this || o.dead || o.birth > 0) continue;
      // Another ripper does not count: a pack would spend the fight chasing
      // each other's flanks instead of committing to the marine.
      if (o.type === 'ripper') continue;
      if (o.state !== 'hunt') continue;
      const dx = o.x - p.x, dy = o.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 1 || d > 300) continue;
      if ((dx * fx + dy * fy) / d < 0.5) continue;      // roughly in front
      if (!Physics.los(g, p.x, p.y, o.x, o.y)) continue;
      return true;
    }
    return false;
  }

  /** Which of the marine's flanks is this ripper already nearest to? */
  flankSideFor(g) {
    const p = g.player;
    const rx = -Math.sin(p.aim), ry = Math.cos(p.aim);
    const dot = (this.x - p.x) * rx + (this.y - p.y) * ry;
    let side = Math.abs(dot) > 0.5 ? (dot > 0 ? 1 : -1)
                                   : (Math.sin(this.stepPhase) >= 0 ? 1 : -1);
    // If that side is a bulkhead, try the other flank before committing.
    const reach = p.r + this.r + 44;
    const open = (s) => !Physics.solidAt(g, p.x + rx * s * reach, p.y + ry * s * reach);
    if (!open(side) && open(-side)) side = -side;
    return side;
  }

  /** A point level with the marine's chosen flank at a given radius. */
  flankPoint(g, reach) {
    const p = g.player;
    const rx = -Math.sin(p.aim), ry = Math.cos(p.aim);
    const side = this.flankSide || 1;
    const r = reach === undefined ? p.r + this.r - 2 : reach;
    return { x: p.x + rx * side * r, y: p.y + ry * side * r };
  }

  /* ------------------------------------------------------------- damage */

  hit(dmg, vx, vy, g, cause) {
    if (this.dead) return;
    cause = cause || 'other';
    this.hp -= dmg;
    this.hurtFlash = 1;
    const m = Math.hypot(vx, vy) || 1;
    // Enough to sell the impact, not so much that a warrior is flung clear
    // of the arc between the two bites it takes to kill it.
    const knock = this.def.mass > 3 ? 16 : (this.def.mass > 1.5 ? 62 : 105);
    this.vx += (vx / m) * knock;
    this.vy += (vy / m) * knock;
    this.stagger = Math.max(this.stagger, this.def.mass > 3 ? 0.08 : 0.16);
    // The wall-splat death supplies its own, reduced burst; do not double it.
    // Body-leaving kills also spill 20% less blood on the killing bite.
    const lethal = this.hp <= 0;
    const leavingBody = lethal && (cause === 'sword' || cause === 'bolter');
    if (!this.wallKilled) {
      g.gore(this.x, this.y, vx, vy, leavingBody ? 6 * 0.8 : 6, '#7d4ac0');
    }
    if (!this.scanned || this.state === 'idle') this.alert(g, g.player.x, g.player.y, true);

    if (this.hp <= 0) { this.die(g, vx, vy, cause); return; }
    SND.chainBite(false);
    SND.gore(1.2);
  }

  die(g, vx, vy, cause) {
    if (this.dead) return;
    cause = cause || 'other';
    this.dead = true;
    const m = Math.hypot(vx, vy) || 1;
    const dx = vx / m, dy = vy / m;
    const big = this.def.mass > 3;
    const leavingBody = cause === 'sword' || cause === 'bolter';
    const bloodScale = leavingBody ? 0.8 : 1;

    if (this.def.boss) {
      // The tyrant does not topple; it tears itself apart. Bursts ring the
      // whole body so the silhouette comes apart at once, then limbs, chitin
      // and a pool wide enough to walk around.
      const burst = 9;
      for (let i = 0; i < burst; i++) {
        const a = (i / burst) * TAU + U.rand(-0.22, 0.22);
        const bx = this.x + Math.cos(a) * this.r * 0.72;
        const by = this.y + Math.sin(a) * this.r * 0.72;
        g.gore(bx, by, Math.cos(a), Math.sin(a), 30 * bloodScale, '#7d4ac0');
        g.gore(bx, by, -Math.sin(a), Math.cos(a), 10 * bloodScale, '#4a2a6e');
        g.decal(bx, by, U.rand(0.7, 1.2), '#3a1d5c');
      }
      g.gore(this.x, this.y, dx, dy, 170 * bloodScale, '#7d4ac0');
      g.gore(this.x, this.y, -dy, dx, 60 * bloodScale, '#5c2f86');
      g.bodyParts(this.x, this.y, ['#6d43a8', '#3a1d5c', '#b9a8d8'], 28, 1.7);
      g.debris(this.x, this.y, 32);
      g.decal(this.x, this.y, 2.6, '#2a1040');
      g.ring(this.x, this.y, '#c98cff', 130, 0.6, 7);
      g.ring(this.x, this.y, '#ffffff', 84, 0.34, 3);
      g.light(this.x, this.y, 340, 'rgba(190,120,255,0.95)', 0.45, 'white');
      g.shake(38);
      g.flash('#c98cff', 0.5);
      SND.chainBite(true);
      SND.quake();
    } else if (cause === 'clash') {
      // A red hormagaunt that loses a head-on charge does not leave a corpse;
      // it bursts into a short, violent cloud of carapace and ichor.
      g.gore(this.x, this.y, dx, dy, 34, '#7d4ac0');
      g.gore(this.x, this.y, -dy, dx, 14, '#5c2f86');
      g.bodyParts(this.x, this.y, [this.def.body, this.def.carapace, this.def.claw], 12, 1.35);
      g.decal(this.x, this.y, 0.95, '#3a1d5c');
      g.ring(this.x, this.y, '#ff7a4d', 46, 0.28, 3);
      g.ring(this.x, this.y, '#ffffff', 26, 0.16, 2);
      g.shake(9);
      g.flash('#ff9a5c', 0.16);
      g.fx.hitStopNow(0.05);
      SND.screech(false);
      SND.chomp();
    } else if (big) {
      // The carnifex is the second-largest killer on the deck; its death
      // throws twice the blood of anything below it.
      g.gore(this.x, this.y, dx, dy, 120 * bloodScale, '#7d4ac0');
      g.decal(this.x, this.y, 1.4 * bloodScale, '#3a1d5c');
      g.debris(this.x, this.y, 14); g.shake(18); g.flash('#ffd6c0', 0.25); SND.chainBite(true);
    } else {
      // A wall splat already stamps the plate, so it throws half the loose
      // gore of an open-floor kill and leaves the rest to the bulkhead.
      const baseGore = this.r > 12 ? 34 : 22;
      const goreAmount = (this.wallKilled ? (baseGore + 6) * 0.5 : baseGore) * bloodScale;
      g.gore(this.x, this.y, dx, dy, goreAmount, '#7d4ac0');
      if (!this.wallKilled) g.decal(this.x, this.y, (0.7 + this.r / 30) * bloodScale, '#3a1d5c');
      g.debris(this.x, this.y, 5); SND.chomp();
    }

    // Even the tyrant leaves a corpse, though its death spectacle stays
    // unique. A chainsword cut leaves the whole faded body, bolter hits blow
    // it into faded chunks, and melta leaves nothing but vapour.
    if (!this.wallKilled) {
      if (cause === 'sword') g.spawnCorpse(this);
      else if (cause === 'bolter') g.spawnBolterRemains(this, dx, dy);
    }

    SND.gore(1);
    g.onXenoDeath(this);
  }

  /** The marine won the head-on charge; the hormagaunt bursts apart. */
  explodeFromCharge(g, player) {
    if (this.dead) return false;
    const a = Math.atan2(this.y - player.y, this.x - player.x);
    this.vx = this.vy = 0;
    this.die(g, Math.cos(a) * 420, Math.sin(a) * 420, 'clash');
    return true;
  }

  /**
   * Small xenos die against bulkheads when the dash throws them into one.
   * Probes the deck just beyond each edge in the direction of travel; if the
   * shove is still fast and one edge is flush to a wall, it splats.
   */
  wallDashCheck(g) {
    if (this.dead || this.def.mass > 1) return false;
    const speed = Math.hypot(this.vx, this.vy);
    if (speed < PLAYER.dashWallSpeed) return false;

    const nx = this.vx > 0 ? 1 : -1, ny = this.vy > 0 ? 1 : -1;
    const probeX = Math.abs(this.vx) > 1 && Physics.solidAt(g, this.x + nx * (this.r + 1.5), this.y);
    const probeY = Math.abs(this.vy) > 1 && Physics.solidAt(g, this.x, this.y + ny * (this.r + 1.5));
    if (!probeX && !probeY) return false;

    // Prefer the axis carrying most of the shove; a corner splats either way.
    if (probeX && (!probeY || Math.abs(this.vx) >= Math.abs(this.vy))) this.splatWall(g, 'x', nx);
    else this.splatWall(g, 'y', ny);
    return true;
  }

  /** Burst against a bulkhead: a flat violet splat on the plate, then death. */
  splatWall(g, axis, sign) {
    this.dashWall = 0;
    const angle = axis === 'x'
      ? (sign > 0 ? 0 : Math.PI)
      : (sign > 0 ? Math.PI / 2 : -Math.PI / 2);
    const cx = this.x + (axis === 'x' ? sign * (this.r + 2) : 0);
    const cy = this.y + (axis === 'y' ? sign * (this.r + 2) : 0);

    g.wallSplat(cx, cy, angle, '#5c1f7a');
    g.spark(cx, cy, 7, '#c9a0ff');
    g.ring(cx, cy, '#8f4ad8', 16, 0.2, 2);
    g.decal(this.x, this.y, 0.32, '#3a1d5c');
    g.shake(4);
    SND.gore(1.2);

    this.wallKilled = true;
    this.vx = this.vy = 0;
    this.hit(9999, Math.cos(angle) * 300, Math.sin(angle) * 300, g, 'wall');
  }

  /**
   * Landing after a leap. The tyrant lands in a shockwave; a hormagaunt just
   * skids to a stop in a puff of deck dust and starts hunting again.
   */
  landPounce(g) {
    const po = this.def.pounce;
    const big = po.shock > 0;
    this.pounces++;
    this.pounceCd = U.rand(po.cd[0], po.cd[1]);
    this.attackAnim = 0.13;
    this.attackDur = 0.285;

    if (big) {
      g.ring(this.x, this.y, '#c98cff', po.shock, 0.42, 5);
      g.ring(this.x, this.y, '#ffffff', po.shock * 0.55, 0.26, 3);
      g.debris(this.x, this.y, 14);
      g.decal(this.x, this.y, 0.9, '#2a1a3d');
      g.light(this.x, this.y, 190, 'rgba(200,140,255,0.9)', 0.3, 'white');
      g.flash('#c98cff', 0.18);
      g.shake(22);
      g.noise(this.x, this.y, 1200, this);
      SND.quake();

      const p = g.player;
      if (!p.dead) {
        const d = U.dist(this.x, this.y, p.x, p.y);
        if (d < po.shock + 8) {
          const a = Math.atan2(p.y - this.y, p.x - this.x);
          const k = 1 - d / (po.shock + 8);
          p.vx += Math.cos(a) * 700 * k;
          p.vy += Math.sin(a) * 700 * k;
        }
      }
    } else {
      g.ring(this.x, this.y, '#c96b5a', 26, 0.22, 2);
      g.debris(this.x, this.y, 4);
      g.decal(this.x, this.y, 0.22, '#2a1a1d');
      g.shake(3);
      g.noise(this.x, this.y, 260, this);
    }
  }

  /* -------------------------------------------------------------- update */

  update(dt, g) {
    if (this.dead) return;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3.2);
    this.fireCd -= dt;
    this.gunKick = Math.max(0, this.gunKick - dt);
    this.roarCd -= dt;
    if (this.pounceCd > 0) this.pounceCd -= dt;
    this.stepPhase += dt * (2 + Math.hypot(this.vx, this.vy) * 0.02);
    const moveSp = Math.hypot(this.vx, this.vy);
    if (moveSp > 10) {
      const heavy = this.def.mass > 3;
      const effSp = heavy ? Math.max(moveSp, 42) : moveSp;
      this.walkPhase = (this.walkPhase + dt * (effSp / (heavy ? 112 : 150)) * 3.4) % 1;
    }
    if (this.attackAnim > 0) this.attackAnim = Math.max(0, this.attackAnim - dt);
    if (this.attackCd > 0) this.attackCd = Math.max(0, this.attackCd - dt);

    if (this.birth > 0) {
      this.birth -= dt;
      this.vx = U.damp(this.vx, 0, 6, dt);
      this.vy = U.damp(this.vy, 0, 6, dt);
      Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);
      return;
    }

    /* ---------------------------------------------- tyrant / pouncer leap */
    // A locked-on tyrant rears back, then hurls itself the length of the
    // chamber and lands in a shockwave. Hormagaunts do the same, slower and
    // with a longer tell. No steering in the air — it commits.
    // A light pouncer can be staggered out of the wind-up. The tyrant cannot.
    if (this.pounceWind > 0 && !this.def.boss && this.stagger > 0) {
      this.pounceWind = 0;
      this.vx = 0;
      this.vy = 0;
    }
    if (this.pounceWind > 0 || this.pounceAir > 0) {
      const pl = g.player;
      if (this.pounceWind > 0) {
        this.pounceWind -= dt;
        this.vx = U.damp(this.vx, 0, 12, dt);
        this.vy = U.damp(this.vy, 0, 12, dt);
        Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);
        this.facing = U.angApproach(this.facing, Math.atan2(pl.y - this.y, pl.x - this.x), 16 * dt);
        this.mood = 1;
        if (this.pounceWind <= 0) {
          const po = this.def.pounce;
          const a = Math.atan2(pl.y - this.y, pl.x - this.x);
          const d = U.clamp(U.dist(this.x, this.y, pl.x, pl.y), po.min, po.max);
          this.vx = Math.cos(a) * po.speed;
          this.vy = Math.sin(a) * po.speed;
          this.facing = a;
          this.pounceAir = U.clamp(d / po.speed + 0.12, 0.26, 0.85);
          const big = po.shock > 0;
          g.ring(this.x, this.y, big ? '#c98cff' : '#c96b5a', this.r * 1.6, 0.28, 3);
          g.debris(this.x, this.y, big ? 8 : 4);
          SND.leap();
          g.shake(big ? 8 : 3);
          g.noise(this.x, this.y, big ? 1000 : 520, this);
        }
      } else {
        this.pounceAir -= dt;
        Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);
        const big = this.def.pounce.shock > 0;
        if (Math.random() < 0.7) {
          g.light(this.x, this.y, 66,
            big ? 'rgba(180,120,255,0.5)' : 'rgba(255,100,80,0.4)', 0.1, 'white');
        }
        if (this.pounceAir <= 0) this.landPounce(g);

        // A roll straight into the leap is a counter-charge, not a collision.
        if (this.pounceAir > 0 && this.type === 'hormagaunt' && pl.dash > 0) {
          pl.chargeClash(g);
          if (this.dead) return;
        }
      }
      // it can still crush you on the way through the air
      if (!pl.dead && U.dist(this.x, this.y, pl.x, pl.y) < this.r + pl.r - 1) pl.hit(g, 1, this);
      return;
    }

    if (this.stagger > 0) {
      this.stagger -= dt;
      this.dashWall = Math.max(0, this.dashWall - dt);
      this.vx = U.damp(this.vx, 0, 5, dt);
      this.vy = U.damp(this.vy, 0, 5, dt);
      Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);
      // A light xeno flung by the chainsword dash does not bounce: if the
      // shove has pressed it flush to a bulkhead, it bursts against it.
      if (this.dashWall > 0 && this.wallDashCheck(g)) return;
      this.facing = U.angApproach(this.facing, Math.atan2(this.vy, this.vx), 6 * dt);
      return;
    }

    const p = g.player;
    const distToPlayer = U.dist(this.x, this.y, p.x, p.y);

    /* ------------------------------------------------------------ senses */
    if (this.lockedOn) {
      // sealed in with the marine: it always knows exactly where he is
      this.state = 'hunt';
      this.target.x = p.x; this.target.y = p.y;
      this.seenAt = g.time;
      this.lostTimer = 0;
      this.mood = 1;
    } else if (this.canSee(g)) {
      if (this.def.boss && !this.revealed) {
        this.revealed = true;
        this.scanned = true;
        SND.tyrantRoar();
        g.shake(14);
      }
      if (this.state !== 'hunt') this.alert(g, p.x, p.y, true);
      this.target.x = p.x; this.target.y = p.y;
      this.seenAt = g.time;
      this.lostTimer = 0;
      this.mood = U.clamp01(this.mood + dt * 2);
    } else if (this.state === 'hunt') {
      this.lostTimer += dt;
      if (this.lostTimer > 4.5) { this.state = 'investigate'; this.lostTimer = 0; }
    }

    /* -------------------------------------------------------------- move */
    let ax = 0, ay = 0;
    let speed = this.def.speed;

    if (this.state === 'hunt') {
      speed *= 1.08;
      let tx = this.target.x, ty = this.target.y;

      // Rippers are cowards. If another xeno is already pinning the marine
      // from the front, circle to the nearer flank instead of joining the
      // crush. Once committed, they hold that side while he stands still;
      // if he moves, they re-read the nearest flank and keep tracking him.
      if (this.type === 'ripper' && distToPlayer < 430 &&
          Physics.los(g, this.x, this.y, p.x, p.y) && this.frontThreat(g)) {
        const pv = Math.hypot(p.vx, p.vy);
        if (pv > 8) {
          this.flankSide = this.flankSideFor(g);
          this.flankLocked = false;
          this.flankPhase = 0;
          this.flankClock = 0;
        } else if (!this.flankLocked) {
          this.flankSide = this.flankSideFor(g);
          this.flankLocked = true;
          this.flankPhase = 0;
          this.flankClock = 0;
        }
        // Already inside his guard? Do not back off to make a pretty arc.
        if (distToPlayer < p.r + this.r + 16) this.flankPhase = 1;

        // First swing wide of the marine's shoulder, then turn in for the
        // bite. The clock is a fallback so a blocked arc still commits.
        if (this.flankPhase === 0) {
          this.flankClock += dt;
          const wide = this.flankPoint(g, p.r + this.r + 44);
          if (this.flankClock > 0.9 ||
              U.dist2(this.x, this.y, wide.x, wide.y) < 22 * 22) {
            this.flankPhase = 1;
          } else {
            tx = wide.x; ty = wide.y;
          }
        }
        if (this.flankPhase === 1) {
          const fp = this.flankPoint(g);
          tx = fp.x; ty = fp.y;
        }
      } else {
        this.flankLocked = false;
        this.flankPhase = 0;
        this.flankClock = 0;
        // With no line of sight, follow the flow field the game keeps toward
        // the marine. It makes corridors and doorways read as intentional.
        if (!Physics.los(g, this.x, this.y, p.x, p.y)) {
          const f = g.flowAt(this.x, this.y);
          if (f) { tx = this.x + f.x * 48; ty = this.y + f.y * 48; }
        } else {
          tx = p.x; ty = p.y;
        }
      }

      const ranged = this.def.ranged;
      if (ranged && distToPlayer < ranged.keep) {
        // warriors hold the line and spit spines
        tx = this.x - (p.x - this.x) * 0.4;
        ty = this.y - (p.y - this.y) * 0.4;
        speed *= 0.45;
      }

      let dx = tx - this.x, dy = ty - this.y;
      const d = Math.hypot(dx, dy) || 1;
      ax = dx / d; ay = dy / d;

      /* ------------------------------------------- warrior ranged attack */
      if (ranged && Physics.los(g, this.x, this.y, p.x, p.y) && distToPlayer < ranged.range && this.fireCd <= 0) {
        const a = Math.atan2(p.y - this.y, p.x - this.x) + U.rand(-0.06, 0.06);
        g.spawnProj(this.x + Math.cos(a) * (this.r + 4), this.y + Math.sin(a) * (this.r + 4),
          Math.cos(a) * ranged.speed, Math.sin(a) * ranged.speed, false, 'spine', this);
        this.fireCd = ranged.cd + U.rand(-0.3, 0.6);
        this.gunKick = 0.16;
        this.attackDur = 0.285;
        this.attackAnim = 0.23;
        this.vx -= Math.cos(a) * 40;
        this.vy -= Math.sin(a) * 40;
        SND.spine();
      }

      /* --------------------------------------- tyrant / hormagaunt pounce */
      const po = this.def.pounce;
      if (po && this.pounceCd <= 0 && distToPlayer > po.min && distToPlayer < po.max &&
          Physics.los(g, this.x, this.y, p.x, p.y)) {
        this.pounceWind = po.wind;
        this.roarCd = Math.max(this.roarCd, po.wind + 1.2);   // no bellow mid-leap
        SND.screech(po.shock > 0);
        g.shake(po.shock > 0 ? 4 : 1);
      }

      /* ------------------------------------------------- carnifex bellow */
      if (this.def.mass > 3 && this.roarCd <= 0 && distToPlayer < 420) {
        this.roarCd = U.rand(8, 13);
        this.attackDur = 0.42;
        this.attackAnim = 0.42;
        g.shake(10);
        SND.screech(true);
        g.gore(this.x, this.y - 14, 0, -1, 14, '#6d43a8');
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * TAU;
          g.spawnXeno('gaunt', this.x + Math.cos(a) * 40, this.y + Math.sin(a) * 40, false);
        }
        g.noise(this.x, this.y, 800, this);
      }
    } else if (this.state === 'investigate') {
      const dx = this.target.x - this.x, dy = this.target.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 24) { this.state = 'idle'; this.wanderCd = 0.2; }
      ax = dx / d; ay = dy / d;
      speed *= 0.92;
      this.mood = U.damp(this.mood, 0.4, 1.2, dt);
    } else {
      /* ------------------------------------------------------ idle wander */
      this.wanderCd -= dt;
      if (this.wanderCd <= 0) {
        this.wanderCd = U.rand(1.4, 4.2);
        const a = Math.random() * TAU;
        const dd = U.rand(40, 170);
        this.target.x = this.x + Math.cos(a) * dd;
        this.target.y = this.y + Math.sin(a) * dd;
      }
      const dx = this.target.x - this.x, dy = this.target.y - this.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 18) { ax = dx / d; ay = dy / d; }
      speed *= 0.34;
      // scan the corridor while idle
      this.facing = U.angApproach(this.facing, this.angle + Math.sin(g.time * 0.9 + this.stepPhase) * 0.7, dt * 1.5);
      this.mood = U.damp(this.mood, 0, 1, dt);
    }

    /* -------------------------------------------------------- separation */
    for (let i = 0; i < g.xenos.length; i++) {
      const o = g.xenos[i];
      if (o === this || o.dead) continue;
      const dx = this.x - o.x, dy = this.y - o.y;
      const dd = dx * dx + dy * dy;
      const want = (this.r + o.r + 6);
      if (dd > 0.01 && dd < want * want) {
        const d = Math.sqrt(dd);
        const push = (1 - d / want) * 2.1 * (o.r / this.r > 1.5 ? 1.6 : 1);
        ax += (dx / d) * push;
        ay += (dy / d) * push;
      }
    }

    // Rippers writhe as they run.
    if (this.type === 'ripper') {
      ax += Math.cos(g.time * 7 + this.stepPhase) * 0.35;
      ay += Math.sin(g.time * 6.3 + this.stepPhase) * 0.35;
    }

    const an = Math.hypot(ax, ay) || 1;
    ax /= an; ay /= an;
    this.vx += ax * speed * 8 * dt;
    this.vy += ay * speed * 8 * dt;
    const sp = Math.hypot(this.vx, this.vy);
    if (sp > speed) { this.vx = (this.vx / sp) * speed; this.vy = (this.vy / sp) * speed; }
    if (this.state === 'idle' && sp > 0.01) {
      this.vx = U.damp(this.vx, 0, 3, dt);
      this.vy = U.damp(this.vy, 0, 3, dt);
    }

    /* --------------------------------------------------- doors & movement */
    const px = this.x, py = this.y;
    Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);

    // Bump-and-smash: whatever bulkhead is in the way gets opened the hard way.
    if (this.state === 'hunt') {
      const ahead = 26;
      const hx = this.x + Math.cos(this.facing) * ahead;
      const hy = this.y + Math.sin(this.facing) * ahead;
      const door = g.doorAt(hx, hy);
      if (door && door.solid) {
        door.hit(dt * 9 + 0.02, g);
        this.blocked += dt;
        if (this.attackAnim <= 0 && this.attackCd <= 0) {
          this.attackDur = 0.285;
          this.attackAnim = 0.285;
          this.attackCd = 0.42;
        }
      }
    }
    const minMove = 24 * dt;
    if (dt > 0 && U.dist2(this.x, this.y, px, py) < minMove * minMove && this.state === 'hunt') this.blocked += dt;
    else this.blocked = Math.max(0, this.blocked - dt * 2);

    if (this.blocked > 0.8) {
      // shove sideways out of a corner
      const s = U.sign(Math.sin(this.stepPhase * 3));
      this.vx += Math.cos(this.facing + Math.PI / 2 * s) * 180 * dt * 6;
      this.vy += Math.sin(this.facing + Math.PI / 2 * s) * 180 * dt * 6;
      if (this.blocked > 1.6) this.blocked = 0;
    }

    /* ------------------------------------------------------------ facing */
    const moving = Math.hypot(this.vx, this.vy) > 8;
    const want = this.state === 'hunt' && Physics.los(g, this.x, this.y, p.x, p.y)
      ? Math.atan2(p.y - this.y, p.x - this.x)
      : (moving ? Math.atan2(this.vy, this.vx) : this.facing);
    const turn = this.state === 'hunt' ? 8 : 3;
    this.facing = U.angApproach(this.facing, want, turn * dt);

    if (!p.dead && this.state === 'hunt' && this.birth <= 0 &&
        distToPlayer < this.r + p.r + 22 && this.attackAnim <= 0 && this.attackCd <= 0) {
      this.attackDur = 0.285;
      this.attackAnim = 0.285;
      this.attackCd = 0.44;
    }

    /* ------------------------------------------------------- contact kill */
    if (!p.dead && distToPlayer < this.r + p.r - 1 && this.birth <= 0) {
      p.hit(g, 1, this);
    }
  }
}
