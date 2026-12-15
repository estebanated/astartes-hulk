'use strict';
/* ==========================================================================
   main.js — the game object, the flow-field pathing, all the wiring between
   the modules, and the frame loop.
   ========================================================================== */

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash',
  KeyJ: 'attack', KeyK: 'shove', KeyX: 'interact',
  KeyR: 'reload', KeyE: 'slowmo', KeyM: 'mute', KeyF: 'fullscreen',
  Escape: 'pause', KeyP: 'pause',
  Digit1: 'slot1', Digit2: 'slot2', Numpad1: 'slot1', Numpad2: 'slot2',
  Digit3: 'slot3', Numpad3: 'slot3',
  Enter: 'enter', NumpadEnter: 'enter',
  Minus: 'volDown', Equal: 'volUp',
};

const RANKS = {
  'S+': 'The brood never saw you. It never had the chance.',
  'S':  'Flawless work, brother. The deck is a butcher\'s floor.',
  'A':  'Efficient and brutal. The Reclusiam will be pleased.',
  'B':  'The deck is clean. It cost you time.',
  'C':  'Sanitised. Barely. The Apothecary will want a word.',
};

class Game {

  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    this.fx = new FX();

    this.state = 'menu';
    this.level = null;
    this.levelIndex = 0;

    this.mouse = { x: canvas.width / 2, y: canvas.height / 2 };
    this.mouseWorld = { x: 0, y: 0 };
    this.mouseLeft = false;
    this.mouseRight = false;

    this.keys = Object.create(null);
    this.pressed = Object.create(null);
    this.pendingSwitch = null;
    this.padAim = null;            // last twin-stick aim angle
    this.rubble = [];              // loose deck debris from broken bulkheads
    this.corpses = [];             // faded xeno corpses that persist on the deck
    this.remains = [];             // bolter-blown body parts, faded but persistent

    this.volume = 0.85;

    // Slow-mo is earned by score, not by a cooldown. Each charge buys one
    // eight-second burst; the world slows while the marine keeps his own pace.
    this.slowInterval = 25000;
    this.slowDuration = 8;
    this.slowScale = 0.35;
    this.slowmo = 0;               // seconds left on the current burst
    this.slowUsed = 0;             // charges spent on this deck
    this.slowReadyPulse = 0;       // highlight the over-head badge when one lands
    this.slowReadyPulseMax = 2.6;
    this._clearTimer = null;

    this.bindInput();
  }

  /* ======================================================================
     Level lifecycle
     ====================================================================== */

  buildLevel(index) {
    const L = Levels.build(index);
    this.level = L;
    this.levelIndex = index;
    this.w = L.w; this.h = L.h; this.tiles = L.tiles;
    this.baseFloor = L.baseFloor || T_FLOOR;

    this.doors = L.doors;
    this.nests = L.nests;
    this.pickups = L.pickups;
    this.vents = L.vents || [];
    this.xenos = [];
    this.projs = [];
    this.rubble = [];              // loose chunks that have spilled onto the deck
    this.corpses = [];             // faded bodies from chainsword kills
    this.remains = [];             // bolter-blown parts that settle on the deck
    this.player = new Player(L.playerStart.x, L.playerStart.y);

    this.fx.setLevel(this);
    this.renderer.setLevel(this);
    this.renderer.camX = L.playerStart.x;
    this.renderer.camY = L.playerStart.y;

    for (let i = 0; i < L.spawns.length; i++) {
      const s = L.spawns[i];
      this.spawnXeno(s.type, s.x, s.y, false);
    }

    this.openTiles = [];
    for (let ty = 0; ty < L.h; ty++) {
      for (let tx = 0; tx < L.w; tx++) {
        const t = L.tiles[ty * L.w + tx];
        if (t === T_FLOOR || t === T_GRATE || t === T_RUBBLE) this.openTiles.push(tx * TILE + 16, ty * TILE + 16);
      }
    }

    this.computeArena();

    // flow field buffers
    const n = L.w * L.h;
    this.flowDist = new Int32Array(n);
    this.flowX = new Float32Array(n);
    this.flowY = new Float32Array(n);
    this.flowQueue = new Int32Array(n);
    this.flowTimer = 0;

    // Deck-wide ceiling on live xenos. The chimneys also carry their own
    // per-nest brood caps (Nest.broodCap), so no single chimney can fill this
    // budget by itself and starve the others.
    this.spawnCap = 20 + index * 4;
    this.time = 0;
    this.score = 0;
    this.slowmo = 0;
    this.slowUsed = 0;
    this.slowReadyPulse = 0;
    this.kills = 0;
    this.nestsDestroyed = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.comboWindow = 2.6;
    this.bestCombo = 0;
    this.danger = 0;
    this.purgeTimer = 0;
    this.purgeKill = 0;
    this.deathDelay = 0;
    this.breachTimer = L.breach ? L.breach.every * 0.75 : Infinity;
    this.fx.timeScale = 1;
    this.fx.targetTimeScale = 1;
    this._deadShown = false;

    this.computeFlow();
  }

  startLevel(index) {
    if (this._clearTimer) { clearTimeout(this._clearTimer); this._clearTimer = null; }
    SND.unlock();
    SND.setMusicScene('deck');
    SND.startMusic();
    SND.jumpToBar(index * 4);
    SND.hush(false);
    this.buildLevel(index);
    this.padAim = this.player ? this.player.aim : null;
    if (typeof PAD !== 'undefined' && this.player) PAD.aimAngle = this.player.aim;
    this.setState('play');
    UI.hide();
    UI.hideCallout();
    const deckLabel = 'DECK ' + U.pad(index + 1, 2) + ' · ' + this.level.name;
    const objLabel = this.level.breach
      ? (this.level.objective === 'nests'
        ? (this.level.final ? 'KILL THE HIVE TYRANT' : 'DESTROY THE SPORE CHIMNEYS')
        : 'PURGE ALL XENOS')
      : '';
    this.toast(objLabel ? (deckLabel + ' — ' + objLabel) : deckLabel);
    SND.setIntensity(0.35);
  }

  restart() {
    if (this.state === 'menu' || !this.level) return;
    this.startLevel(this.levelIndex);
  }

  toTitle() {
    if (this._clearTimer) { clearTimeout(this._clearTimer); this._clearTimer = null; }
    UI.hideCallout();
    SND.chainStop();
    SND.hush(false);
    SND.setMusicScene('title');
    this.setState('menu');
    UI.showTitle();
  }

  resume() {
    this.setState('play');
    UI.hide();
    UI.hideCallout();
  }

  setState(s) {
    const prev = this.state;
    this.state = s;
    if (s !== 'play') {
      SND.chainStop();
    }
    if (s === 'paused') {
      SND.chainStop();
      UI.showPause();
    }
  }

  togglePause() {
    if (this.state === 'play') this.setState('paused');
    else if (this.state === 'paused') this.resume();
  }

  /* ======================================================================
     Slow-mo
     ====================================================================== */

  /** Unspent slow-mo charges earned by the current deck's score. */
  slowCharges() {
    const earned = Math.floor(Math.max(0, this.score) / this.slowInterval);
    return Math.max(0, earned - this.slowUsed);
  }

  activateSlowmo() {
    if (this.state !== 'play' || !this.player || this.player.dead) return;
    if (this.slowmo > 0 || this.purgeTimer > 0) return;

    if (this.slowCharges() <= 0) {
      const next = (Math.floor(this.score / this.slowInterval) + 1) * this.slowInterval;
      this.toast('CELERITAS REFLEX · ' + U.commas(Math.max(0, next - this.score)) + ' POINTS TO CHARGE');
      SND.dry();
      return;
    }

    this.slowUsed++;
    this.slowmo = this.slowDuration;
    this.fx.targetTimeScale = this.slowScale;
    // Snap down immediately so the burst starts at full strength rather than
    // easing in for the first second.
    this.fx.timeScale = Math.min(this.fx.timeScale, this.slowScale);
    this.fx.addFlash('#7fe0ff', 0.22);
    this.fx.addShake(2);
    this.ring(this.player.x, this.player.y, '#8fe6ff', 96, 0.55, 3);
    this.toast('CELERITAS REFLEX ENGAGED');
    SND.riser(0.55);
    SND.stab(0.45);
  }

  /** The one authority on world time: death, purge and slow-mo, in that order. */
  timeTarget() {
    if (this.state === 'dead') return 0.3;
    if (this.state === 'clear') return 1;
    if (this.purgeTimer > 0) return 0.42;
    if (this.slowmo > 0) return this.slowScale;
    return 1;
  }

  /* ======================================================================
     World helpers exposed to entities
     ====================================================================== */

  setTile(tx, ty, v) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return;
    this.tiles[ty * this.w + tx] = v;
    this.flowTimer = 0;                  // force a repath next frame
  }

  /* ---- structural damage ------------------------------------------------
     The chainsword and the bolter can only scab a bulkhead. The meltagun
     burns the block out entirely, leaving walkable rubble, and scorches the
     plates around it. */

  /** Spill chunks from a broken bulkhead onto the floor tiles around it. */
  scatterWallRubble(tx, ty, power) {
    const big = power >= 2;
    const dirs = [
      [-1, -1], [0, -1], [1, -1],
      [-1, 0],           [1, 0],
      [-1, 1],  [0, 1],  [1, 1],
    ];

    for (let n = 0; n < dirs.length; n++) {
      const dx = dirs[n][0], dy = dirs[n][1];
      const nx = tx + dx, ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
      const nt = this.tiles[ny * this.w + nx];
      if (nt !== T_FLOOR && nt !== T_GRATE && nt !== T_RUBBLE) continue;

      // A chip drops a few splinters; a melta leaves a proper spill.
      const count = big
        ? 2 + ((Math.random() * 3) | 0)
        : 1 + (U.chance(0.35) ? 1 : 0);
      if (!count) continue;

      const edgeX = (tx + 0.5 + dx * 0.5) * TILE;
      const edgeY = (ty + 0.5 + dy * 0.5) * TILE;
      for (let i = 0; i < count; i++) {
        if (this.rubble.length >= 1200) return;
        const depth = U.rand(big ? 4 : 2, big ? 15 : 9);
        const jitter = U.rand(-10, 10);
        let px = edgeX + dx * depth - dy * jitter;
        let py = edgeY + dy * depth + dx * jitter;
        px = U.clamp(px, nx * TILE + 3, nx * TILE + TILE - 3);
        py = U.clamp(py, ny * TILE + 3, ny * TILE + TILE - 3);

        const w = big ? U.rand(5, 10) : U.rand(2, 4);
        this.rubble.push({
          x: px, y: py,
          sx: edgeX - dy * jitter,
          sy: edgeY + dx * jitter,
          w, h: w * U.rand(0.35, 0.85),
          rot: U.rand(0, TAU),
          color: U.pick(['#4a5058', '#5a5f66', '#2f343b', '#6a6a68', '#3c4148']),
          born: this.time,
          settle: U.rand(0.16, 0.34),
        });
      }
    }
  }

  /** Chip (power 1) or burn out (power 2) the bulkhead at a world point. */
  damageWall(x, y, power) {
    return this.damageTile((x / TILE) | 0, (y / TILE) | 0, power);
  }

  damageTile(tx, ty, power) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    const t = this.tiles[ty * this.w + tx];
    if (t !== T_WALL && t !== T_WALL_D) return false;
    if (power >= 2) return this.destroyTile(tx, ty);
    if (t === T_WALL_D) return false;      // already broken; stays standing

    this.setTile(tx, ty, T_WALL_D);
    const px = tx * TILE + 16, py = ty * TILE + 16;
    this.spark(px, py, 4, '#c8d2e0');
    this.debris(px, py, 3);
    this.decal(px, py, 0.28, '#05070a');
    this.scatterWallRubble(tx, ty, 1);
    SND.crumble(0.32);
    return true;
  }

  /** Blast / lance damage spread over a radius. */
  damageWallRadius(x, y, r, power) {
    const x0 = Math.max(0, ((x - r) / TILE) | 0);
    const x1 = Math.min(this.w - 1, ((x + r) / TILE) | 0);
    const y0 = Math.max(0, ((y - r) / TILE) | 0);
    const y1 = Math.min(this.h - 1, ((y + r) / TILE) | 0);
    const r2 = r * r;
    let hits = 0;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (U.dist2(x, y, tx * TILE + 16, ty * TILE + 16) > r2) continue;
        if (this.damageTile(tx, ty, power)) hits++;
      }
    }
    return hits;
  }

  /** Melta-grade damage: the block is gone, its neighbours are cracked. */
  destroyTile(tx, ty) {
    if (tx <= 0 || ty <= 0 || tx >= this.w - 1 || ty >= this.h - 1) {
      if (tx >= 0 && ty >= 0 && tx < this.w && ty < this.h) this.damageTile(tx, ty, 1);
      return false;
    }
    const t = this.tiles[ty * this.w + tx];
    if (t !== T_WALL && t !== T_WALL_D) return false;

    const px = tx * TILE + 16, py = ty * TILE + 16;
    this.setTile(tx, ty, T_RUBBLE);

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        if (this.tiles[ny * this.w + nx] === T_WALL) this.setTile(nx, ny, T_WALL_D);
      }
    }

    this.scatterWallRubble(tx, ty, 2);
    this.debris(px, py, 22);
    this.explosion(px, py, 44, 0.22);
    this.decal(px, py, 0.9, '#20252d');
    this.light(px, py, 150, 'rgba(255,196,120,0.9)', 0.14);
    this.shake(6.5);
    SND.crumble(1);
    return true;
  }

  updateRemains(dt) {
    const bits = this.remains;
    for (let i = 0; i < bits.length; i++) {
      const p = bits[i];
      if (p.t >= p.settle) continue;
      p.t += dt;
      Physics.move(this, p, p.vx * dt, p.vy * dt, p.r);
      const damp = Math.exp(-3.2 * dt);
      p.vx *= damp; p.vy *= damp;
      p.rot += p.spin * dt;

      p.trail -= dt;
      if (p.trail <= 0) {
        p.trail = U.rand(0.09, 0.2);
        // Only meat leaves a trail; carapace skitters across the deck dry.
        if (p.blood && U.chance(0.32)) {
          this.decal(p.x, p.y, U.rand(0.06, 0.14), '#3a1d5c');
        }
      }
      if (p.t >= p.settle) { p.vx = p.vy = 0; p.spin = 0; }
    }
  }

  /** A chainsword kill leaves a faded, whole corpse on the deck. */
  spawnCorpse(x) {
    if (this.corpses.length >= 80) this.corpses.shift();
    this.corpses.push({
      type: x.type,
      def: x.def,
      x: x.x, y: x.y,
      r: x.r,
      facing: x.facing + U.rand(-0.22, 0.22),
      alpha: U.rand(0.42, 0.54),
    });
  }

  /** A bolter kill throws persistent, faded chunks in a wide fan. */
  spawnBolterRemains(x, dx, dy) {
    const boss = !!x.def.boss;
    const big = x.def.mass > 3;
    const count = boss ? 22 : (big ? 18 : (x.def.mass > 1.5 ? 13 : 9));
    const base = Math.atan2(dy, dx);
    const colors = [x.def.body, x.def.carapace, x.def.claw];
    for (let i = 0; i < count; i++) {
      if (this.remains.length >= 700) this.remains.shift();
      const a = base + U.rand(-2.3, 2.3);
      const speed = U.rand(70, boss ? 380 : (big ? 330 : 260));
      const w = boss ? U.rand(10, 26) : (big ? U.rand(8, 20) : U.rand(4, 12));
      this.remains.push({
        x: x.x + Math.cos(a) * x.r * U.rand(0.2, 0.7),
        y: x.y + Math.sin(a) * x.r * U.rand(0.2, 0.7),
        vx: Math.cos(a) * speed + dx * 30,
        vy: Math.sin(a) * speed + dy * 30,
        r: Math.max(1.5, w * 0.35),
        w, h: w * U.rand(0.25, 0.55),
        rot: U.rand(0, TAU),
        spin: U.rand(-12, 12),
        color: U.pick(colors),
        alpha: U.rand(0.45, 0.62),
        t: 0,
        settle: U.rand(0.55, 1.0),
        trail: U.rand(0.06, 0.16),
        blood: i % 3 !== 0,
      });
    }
  }

  doorAt(x, y) {
    const tx = (x / TILE) | 0, ty = (y / TILE) | 0;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.tx === tx && d.ty === ty) return d;
    }
    return null;
  }

  nearestDoor(x, y, range) {
    let best = null, bd = range * range;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.broken) continue;
      const dd = U.dist2(x, y, d.x, d.y);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }

  liveXenos() {
    let n = 0;
    for (let i = 0; i < this.xenos.length; i++) if (!this.xenos[i].dead) n++;
    return n;
  }

  /** The final-room boss, if it is still breathing. */
  liveBoss() {
    for (let i = 0; i < this.xenos.length; i++) {
      const x = this.xenos[i];
      if (!x.dead && x.def.boss) return x;
    }
    return null;
  }

  bossAlive() { return !!this.liveBoss(); }

  /** True once the player enters the Tyrant's room or the Tyrant spots them & roars. */
  bossBarVisible() {
    const b = this.liveBoss();
    return !!(b && (this.arenaLive || b.revealed));
  }

  /* ======================================================================
     The boss pit
     ====================================================================== */

  /**
   * Flood the open flooring the boss stands on. Closed bulkheads bound it, so
   * this finds the boss's room without hard-coding any level geometry.
   */
  computeArena() {
    this.boss = null;
    this.arena = null;
    this.arenaLive = false;      // the marine has crossed the threshold
    this.arenaIntro = 0;         // entrance flourish timer
    for (let i = 0; i < this.xenos.length; i++) {
      if (this.xenos[i].def.boss) { this.boss = this.xenos[i]; break; }
    }
    if (!this.boss) return;

    const b = this.boss;
    const stx = (b.x / TILE) | 0, sty = (b.y / TILE) | 0;
    const seen = new Uint8Array(this.w * this.h);
    const qx = [stx], qy = [sty];
    seen[sty * this.w + stx] = 1;
    let x0 = stx, x1 = stx, y0 = sty, y1 = sty;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let head = 0; head < qx.length; head++) {
      const tx = qx[head], ty = qy[head];
      if (tx < x0) x0 = tx; if (tx > x1) x1 = tx;
      if (ty < y0) y0 = ty; if (ty > y1) y1 = ty;
      for (let k = 0; k < 4; k++) {
        const nx = tx + dirs[k][0], ny = ty + dirs[k][1];
        if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        const idx = ny * this.w + nx;
        if (seen[idx]) continue;
        const t = this.tiles[idx];
        if (t !== T_FLOOR && t !== T_GRATE && t !== T_RUBBLE) continue;
        seen[idx] = 1;
        qx.push(nx); qy.push(ny);
      }
    }
    this.arena = { x0: x0 * TILE, y0: y0 * TILE, x1: (x1 + 1) * TILE, y1: (y1 + 1) * TILE };
  }

  /** Sealed in with the tyrant: slam the bulkheads, wake it, and let it roar. */
  enterArena() {
    this.arenaLive = true;
    this.arenaIntro = 3.0;

    const a = this.arena;
    const pad = TILE * 2;
    let sealed = 0;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.broken) continue;
      if (d.x > a.x0 - pad && d.x < a.x1 + pad && d.y > a.y0 - pad && d.y < a.y1 + pad) {
        d.locked = true;
        d.setOpen(this, false, true);
        sealed++;
      }
    }

    const alreadyRevealed = !!(this.boss && this.boss.revealed);
    if (this.boss) {
      this.boss.lockedOn = true;
      this.boss.revealed = true;
    }

    this.fx.hitStopNow(0.12);
    this.fx.addFlash('#c98cff', 0.5);
    this.fx.addShake(26);
    SND.hush(true);
    if (!alreadyRevealed) SND.tyrantRoar();
    this.toast('THE PIT IS SEALED');
    if (sealed) SND.door(false);
  }

  /** Watch for the marine crossing into the tyrant's room. */
  updateArena(dt) {
    if (this.arenaIntro > 0) {
      this.arenaIntro -= dt;
      if (this.arenaIntro <= 0) SND.hush(false);
    }
    if (!this.arena || this.arenaLive || this.state !== 'play') return;
    const p = this.player, a = this.arena;
    if (p.x > a.x0 && p.x < a.x1 && p.y > a.y0 && p.y < a.y1) this.enterArena();
  }

  spawnXeno(type, x, y, fromNest) {
    const X = new Xeno(type, x, y);
    X.birth = fromNest ? 0.5 : 0.3;
    // never birth inside a wall
    if (Physics.solidAt(this, X.x, X.y)) {
      let placed = false;
      for (let i = 0; i < 16 && !placed; i++) {
        const a = U.rand(0, TAU), d = U.rand(12, 60);
        const nx = X.x + Math.cos(a) * d, ny = X.y + Math.sin(a) * d;
        if (!Physics.solidAt(this, nx, ny)) { X.x = nx; X.y = ny; placed = true; }
      }
      if (!placed) return null;
    }
    this.xenos.push(X);
    return X;
  }

  spawnProj(x, y, vx, vy, friendly, kind, owner) {
    this.projs.push(new Proj(x, y, vx, vy, friendly, kind, owner));
  }

  /** Hearing — anything inside the radius comes looking. */
  noise(x, y, radius, source) {
    const r2 = radius * radius;
    for (let i = 0; i < this.xenos.length; i++) {
      const e = this.xenos[i];
      if (e.dead || e === source) continue;
      if (U.dist2(x, y, e.x, e.y) > r2) continue;
      if (e.state === 'hunt') { e.mood = 1; continue; }
      e.state = 'investigate';
      e.target.x = x + U.rand(-40, 40);
      e.target.y = y + U.rand(-40, 40);
      e.mood = Math.max(e.mood, 0.6);
    }
  }

  /**
   * A wounded spore chimney screams across the deck. Unlike an ordinary
   * noise, this is a sound wave: bulkheads and closed doors stop it. Every
   * xeno with a clear line from the chimney (or from the marine's attack)
   * is woken and sent toward the scream; if it can see the marine, it hunts.
   */
  nestScream(nest) {
    const p = this.player;
    const nr = (nest.r || 20) + 5;
    for (let i = 0; i < this.xenos.length; i++) {
      const e = this.xenos[i];
      if (e.dead) continue;

      // Start the chimney's sound just outside its own solid tile, otherwise
      // the line-of-sight check would immediately hit the nest tile itself.
      const a = Math.atan2(e.y - nest.y, e.x - nest.x);
      const sx = nest.x + Math.cos(a) * nr;
      const sy = nest.y + Math.sin(a) * nr;
      const hearsChimney = Physics.los(this, sx, sy, e.x, e.y);
      const hearsMarine = !!p && !p.dead && Physics.los(this, p.x, p.y, e.x, e.y);
      if (!hearsChimney && !hearsMarine) continue;

      const seesMarine = hearsMarine &&
        U.dist(e.x, e.y, p.x, p.y) < e.def.sight;
      if (seesMarine) {
        e.alert(this, p.x, p.y, false);
      } else if (e.state !== 'hunt') {
        e.state = 'investigate';
        e.target.x = nest.x;
        e.target.y = nest.y;
        e.mood = 1;
      } else {
        e.mood = 1;
      }
    }
  }

  /* ======================================================================
     Flow field — one BFS from the marine, shared by the whole brood.
     ====================================================================== */

  computeFlow() {
    const w = this.w, h = this.h, n = w * h;
    const dist = this.flowDist, fx = this.flowX, fy = this.flowY, q = this.flowQueue;

    dist.fill(-1);
    let head = 0, tail = 0;

    const px = U.clamp((this.player.x / TILE) | 0, 0, w - 1);
    const py = U.clamp((this.player.y / TILE) | 0, 0, h - 1);
    const start = py * w + px;
    dist[start] = 0;
    q[tail++] = start;

    while (head < tail) {
      const c = q[head++];
      const cx = c % w, cy = (c / w) | 0;
      const nd = dist[c] + 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (dist[ni] !== -1) continue;
          const t = this.tiles[ni];
          if (t === T_WALL || t === T_WALL_D || t === T_VOID) continue;
          // no cutting corners through diagonal gaps
          if (dx !== 0 && dy !== 0) {
            const a = this.tiles[cy * w + nx], b = this.tiles[ny * w + cx];
            if (a === T_WALL || a === T_WALL_D || a === T_VOID || b === T_WALL || b === T_WALL_D || b === T_VOID) continue;
          }
          if (tail >= n) break;
          dist[ni] = nd;
          q[tail++] = ni;
        }
      }
    }

    // direction: each cell points at its lowest-distance neighbour
    for (let i = 0; i < n; i++) {
      fx[i] = 0; fy[i] = 0;
      if (dist[i] < 0) continue;
      const cx = i % w, cy = (i / w) | 0;
      let bestD = dist[i], bx = 0, by = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (dist[ni] < 0) continue;
          if (dist[ni] < bestD) { bestD = dist[ni]; bx = dx; by = dy; }
        }
      }
      const len = Math.hypot(bx, by);
      if (len > 0) { fx[i] = bx / len; fy[i] = by / len; }
    }
  }

  flowAt(x, y) {
    const tx = U.clamp((x / TILE) | 0, 0, this.w - 1);
    const ty = U.clamp((y / TILE) | 0, 0, this.h - 1);
    const i = ty * this.w + tx;
    if (this.flowDist[i] < 0) return null;
    const dx = this.flowX[i], dy = this.flowY[i];
    if (dx === 0 && dy === 0) return null;
    return { x: dx, y: dy };
  }

  /* ======================================================================
     FX doorbells (entities call these; the renderer owns the implementation)
     ====================================================================== */

  gore(x, y, dx, dy, amount, color) { this.fx.gore(x, y, dx, dy, amount, color); }
  decal(x, y, scale, color) { this.fx.decal(x, y, scale, color); }
  wallSplat(x, y, angle, color) { this.fx.wallSplat(x, y, angle, color); }
  spark(x, y, amount, color) { this.fx.spark(x, y, amount, color); }
  debris(x, y, amount) { this.fx.debris(x, y, amount); }
  bodyParts(x, y, color, amount, spread) { this.fx.bodyParts(x, y, color, amount, spread); }
  helmet(x, y, color) { this.fx.helmet(x, y, color); }
  ring(x, y, color, r, dur, w) { this.fx.ring(x, y, color, r, dur, w); }
  explosion(x, y, r, dur) { this.fx.explosion(x, y, r, dur); }
  light(x, y, r, color, dur, tex) { this.fx.light(x, y, r, color, dur, tex); }
  shell(x, y, a) { this.fx.shell(x, y, a); }
  pushTrail(x, y, a, w, spin) { this.fx.pushTrail(x, y, a, w, spin); }
  beam(x, y, a, len, color, dur, w) { this.fx.beam(x, y, a, len, color, dur, w); }
  shake(v) { this.fx.addShake(v); }
  flash(c, d) { this.fx.addFlash(c, d); }
  toast(msg) { UI.toast(msg); }
  callout(opts) {
    const o = opts || {};
    if (o.position == null && this.player && this.renderer && this.renderer.h > 0) {
      const sy = this.player.y - this.renderer.camY + this.renderer.h / 2;
      if (sy >= this.renderer.h * (2 / 3)) {
        UI.showCallout(Object.assign({}, o, { position: 'top' }));
        return;
      }
    }
    UI.showCallout(o);
  }

  /* ======================================================================
     Scoring
     ====================================================================== */

  onXenoDeath(x) {
    const prevScore = this.score;
    this.kills++;
    this.combo++;
    this.comboTimer = this.comboWindow;
    if (this.combo > this.bestCombo) this.bestCombo = this.combo;

    const mult = 1 + (this.combo - 1) * 0.5;
    const pts = Math.round(x.def.score * mult);
    this.score += pts;

    const col = this.combo >= 8 ? '#ff3b30' : (this.combo >= 4 ? '#ff9a3c' : '#f0d060');
    this.fx.floater(x.x, x.y - x.r - 8, '+' + pts, col, 12 + Math.min(8, this.combo));

    // A kill inside arm's reach sprays ichor across the marine: one kill, one
    // step toward the next cosmetic stage.
    const p = this.player;
    if (p && !p.dead) {
      const reach = PLAYER.bloodReach + x.r * 2;
      if (Math.hypot(x.x - p.x, x.y - p.y) <= reach) p.addBlood(1);
    }

    if (this.combo >= 3 && this.combo % 3 === 0) {
      SND.stab(U.clamp01(this.combo / 16));
      this.toast('COMBO ×' + this.combo);
    }
    if (x.def.boss) {
      this.fx.hitStopNow(0.26);
      this.fx.addFlash('#c98cff', 0.45);
      this.toast('HIVE TYRANT SLAIN');
      this.score += 10000;
      SND.fanfare();
    } else if (x.def.mass > 3) {
      this.fx.hitStopNow(0.09);
      this.toast('CARNIFEX DOWN');
      this.score += 2500;
    }

    // Every 25,000 points banks another slow-mo burst. Announce each new
    // threshold once, after all of this kill's score has landed.
    const before = Math.floor(prevScore / this.slowInterval);
    const after = Math.floor(this.score / this.slowInterval);
    if (after > before) {
      const key = (typeof PAD !== 'undefined' && PAD.mode === 'pad') ? 'Y' : 'E';
      this.toast('CELERITAS REFLEX READY · ' + key);
      this.slowReadyPulse = this.slowReadyPulseMax;
      if (this.player) {
        this.ring(this.player.x, this.player.y, '#8fe6ff', 92, 0.8, 2.5);
      }
      SND.riser(0.35);
    }
  }

  onNestDestroyed(nest) {
    this.nestsDestroyed++;
    this.fx.hitStopNow(0.07);

    // Blowing a chimney apart at close range drenches the marine: it counts
    // as four kills for the armour stains.
    const p = this.player;
    if (p && !p.dead) {
      const reach = PLAYER.bloodReach + nest.r * 2;
      if (Math.hypot(nest.x - p.x, nest.y - p.y) <= reach) p.addBlood(4);
    }

    const left = this.nests.filter((n) => !n.dead).length;
    if (left === 0 && this.bossAlive()) this.toast('CHIMNEYS DOWN — THE HIVE TYRANT STILL STANDS');
    else this.toast(left > 0 ? (left + ' SPORE CHIMNEY' + (left === 1 ? '' : 'S') + ' REMAIN') : 'ALL CHIMNEYS DESTROYED');
  }

  onPlayerHurt() {
    UI.damage();
    this.fx.hitStopNow(0.06);
  }

  onPlayerDown() {
    UI.hideCallout();
    this.setState('dead');
    this.fx.targetTimeScale = 0.3;
    this.deathDelay = 1.5;
    UI.damage();
    SND.failure();
    SND.hush(true);
    SND.setIntensity(0.1);
  }

  /* ======================================================================
     Objective
     ====================================================================== */

  objectiveText() {
    if (!this.level) return '';
    if (this.purgeTimer > 0) return 'CONTAINMENT PURGE IN PROGRESS';
    const live = this.liveXenos();
    if (this.level.objective === 'nests') {
      if (this.level.final) {
        return this.bossAlive()
          ? 'KILL THE HIVE TYRANT  ·  XENOS ON DECK ' + live
          : 'THE HIVE TYRANT IS DEAD';
      }
      const left = this.nests.filter((n) => !n.dead).length;
      if (left === 0 && this.bossAlive()) return 'THE HIVE TYRANT STILL STANDS  ·  XENOS ' + live;
      return 'SPORE CHIMNEYS ' + left + '  ·  XENOS ON DECK ' + live;
    }
    return 'PURGE · XENOS REMAIN ' + live;
  }

  checkObjective() {
    if (this.state !== 'play') return;
    if (this.level.objective === 'purge') {
      if (this.liveXenos() === 0) this.levelClear();
    } else if (this.level.final) {
      // The deck dies with its master: the hive tyrant's death ends the level,
      // however many chimneys are still breathing.
      if (this.purgeTimer <= 0 && !this.bossAlive()) this.startPurge();
    } else if (this.nests.every((n) => n.dead) && this.purgeTimer <= 0) {
      // A living boss keeps the deck open, however many chimneys have fallen.
      if (this.bossAlive()) return;
      this.startPurge();
    }
  }

  startPurge() {
    this.purgeTimer = 2.8;
    this.purgeKill = 0;
    this.fx.targetTimeScale = 0.42;
    this.fx.addFlash('#c98cff', 0.5);
    SND.riser(1);
    SND.stab(1);
    this.toast(this.level.final ? 'THE HIVE TYRANT IS DEAD — PURGING THE DECK' : 'CHIMNEYS DOWN — PURGING THE DECK');
  }

  levelClear() {
    if (this.state === 'clear') return;
    this.setState('clear');
    SND.chainStop();
    this.fx.targetTimeScale = 1;
    this.fx.addFlash('#ffffff', 0.35);
    SND.fanfare();

    const par = this.level.par;
    const timeBonus = Math.max(0, Math.round((par - this.time) * 22));
    const total = this.score + timeBonus;

    let rank = 'C';
    if (this.time <= par * 1.25) rank = 'B';
    if (this.time <= par) rank = 'A';
    if (this.time <= par * 0.75) rank = 'S';
    if (this.time <= par * 0.55 && this.bestCombo >= 12) rank = 'S+';

    const wasAllDone = LEVELS.every((l, i) => UI.save.cleared[i]);
    UI.recordClear(this.levelIndex, total, this.time, rank);

    const allDone = LEVELS.every((l, i) => UI.save.cleared[i]);
    const showVictory = allDone && (!wasAllDone || !!this.level.final);
    const next = this.levelIndex + 1 < LEVELS.length ? this.levelIndex + 1 : null;

    if (this._clearTimer) clearTimeout(this._clearTimer);
    this._clearTimer = setTimeout(() => {
      this._clearTimer = null;
      if (this.state !== 'clear') return;
      if (showVictory) UI.showVictory(this, { total, rank });
      else UI.showClear(this, { total, rank, timeBonus, next, flavour: RANKS[rank] || RANKS.C });
    }, 900);
  }

  /* ======================================================================
     Breaches — the hulk keeps tearing open while chimneys live
     ====================================================================== */

  breachWave() {
    const b = this.level.breach;
    if (!b) return;
    const p = this.player;

    // pick an open tile a long way from the marine
    let bx = 0, by = 0, bestScore = -1;
    for (let attempt = 0; attempt < 24; attempt++) {
      const i = (Math.random() * (this.openTiles.length / 2)) | 0;
      const x = this.openTiles[i * 2], y = this.openTiles[i * 2 + 1];
      const d = U.dist(p.x, p.y, x, y);
      if (d < 380) continue;
      const score = d + Math.random() * 300;
      if (score > bestScore) { bestScore = score; bx = x; by = y; }
    }
    if (bestScore < 0) { bx = this.openTiles[0]; by = this.openTiles[1]; }

    this.fx.explosion(bx, by, 46, 0.3);
    this.fx.addShake(16);
    this.fx.addFlash('#b06cff', 0.3);
    this.gore(bx, by, U.rand(-1, 1), U.rand(-1, 1), 26, '#7d4ac0');
    this.decal(bx, by, 1.2, '#3a1d5c');
    this.debris(bx, by, 12);
    SND.breach();

    const kinds = ['gaunt'];
    if (this.levelIndex >= 1 && U.chance(0.4)) kinds.push('hormagaunt');
    if (this.levelIndex >= 2 && U.chance(0.3)) kinds.push('warrior');
    if (this.levelIndex >= 3 && U.chance(0.35)) kinds.push('ripper');

    for (let i = 0; i < b.count; i++) {
      const a = U.rand(0, TAU), d = U.rand(10, 44);
      this.spawnXeno(U.pick(kinds), bx + Math.cos(a) * d, by + Math.sin(a) * d, false);
    }
    this.toast('HULL BREACH — ' + b.count + ' CONTACTS');
  }

  /* ======================================================================
     Update
     ====================================================================== */

  update(dt) {
    SND.update(dt);

    if (this.state === 'menu' || this.state === 'paused') {
      this.fx.update(0, this, 0);
      return;
    }

    const ts = this.fx.timeScale;
    const step = dt * ts;
    // During slow-mo the world crawls but the marine keeps his own cadence.
    const pstep = this.slowmo > 0 && this.state === 'play' ? dt : step;

    /* ------------------------------------------------------------- input */
    const padOn = typeof PAD !== 'undefined' && PAD.mode === 'pad';
    let moveX = (this.key('right') ? 1 : 0) - (this.key('left') ? 1 : 0);
    let moveY = (this.key('down') ? 1 : 0) - (this.key('up') ? 1 : 0);
    let wx = this.mouseWorld.x, wy = this.mouseWorld.y;
    let attack = this.mouseLeft || this.key('attack');
    let shove = this.mouseRight || this.key('shove');
    let dash = this.pressed.dash === true;
    let interact = this.pressed.interact === true;
    let reload = this.pressed.reload === true;
    let slowmo = this.pressed.slowmo === true;
    let switchTo = this.pendingSwitch;
    let strongAim = false;

    if (padOn && this.player) {
      const pi = PAD.input;
      moveX = pi.moveX;
      moveY = pi.moveY;
      if (pi.aimMag > 0.001) this.padAim = pi.aimAngle;
      const aim = this.padAim == null ? this.player.aim : this.padAim;
      wx = this.player.x + Math.cos(aim) * 480;
      wy = this.player.y + Math.sin(aim) * 480;
      attack = pi.attack;
      shove = pi.shove;
      dash = pi.dash;
      interact = pi.interact;
      reload = pi.reload;
      slowmo = pi.slowmo;
      if (pi.switchTo) switchTo = pi.switchTo;
      strongAim = true;
    }

    const inp = this.input = {
      moveX, moveY, wx, wy, attack, shove, dash, interact, reload, slowmo,
      switchTo, strongAim,
    };
    this.pendingSwitch = null;

    if (slowmo) this.activateSlowmo();
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - dt);
    }
    if (this.slowReadyPulse > 0) {
      this.slowReadyPulse = Math.max(0, this.slowReadyPulse - dt);
    }

    if (this.state === 'play' || this.state === 'clear') {
      this.player.update(pstep, this, inp);
      if (this.state === 'clear') this.player.invuln = Math.max(this.player.invuln, 0.3);
    } else if (this.state === 'dead') {
      this.player.update(step, this, this.blankInput());
    }

    /* --------------------------------------------------------------- time */
    if (this.state === 'play') this.time += step;

    /* ---------------------------------------------------------- boss pit */
    this.updateArena(dt);

    /* ------------------------------------------------------------- combo */
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        if (this.combo >= 3) this.toast('COMBO ×' + this.combo + ' BANKED');
        this.combo = 0;
      }
    }

    /* ---------------------------------------------------------- the brood */
    for (let i = 0; i < this.xenos.length; i++) {
      const x = this.xenos[i];
      if (!x.dead) x.update(step, this);
    }
    this.updateRemains(step);

    /* ------------------------------------------------------- projectiles */
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const b = this.projs[i];
      b.update(step, this);
      if (b.dead) this.projs.splice(i, 1);
    }

    /* ------------------------------------------------------------- props */
    for (let i = 0; i < this.doors.length; i++) this.doors[i].update(dt);
    for (let i = 0; i < this.pickups.length; i++) this.pickups[i].update(dt);
    for (let i = 0; i < this.vents.length; i++) this.vents[i].update(step, this);
    for (let i = 0; i < this.nests.length; i++) this.nests[i].update(step, this);

    /* ------------------------------------------- cull / keep the list tidy */
    for (let i = this.xenos.length - 1; i >= 0; i--) {
      if (this.xenos[i].dead) this.xenos.splice(i, 1);
    }

    /* -------------------------------------------------- flow field repath */
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.flowTimer = 0.22;
      this.computeFlow();
    }

    /* ------------------------------------------------------------ danger */
    let d = 0;
    for (let i = 0; i < this.xenos.length; i++) {
      const x = this.xenos[i];
      if (x.dead || x.state !== 'hunt') continue;
      const dd = U.dist(this.player.x, this.player.y, x.x, x.y);
      if (dd < 540) d += (1 - dd / 540) * 0.55;
    }
    this.danger = U.damp(this.danger, U.clamp01(d), 3.4, dt);

    /* --------------------------------------------------------- breaches */
    if (this.state === 'play' && this.level.breach && this.liveXenos() < this.spawnCap &&
        this.nests.some((n) => !n.dead)) {
      this.breachTimer -= dt;
      if (this.breachTimer <= 0) {
        this.breachTimer = this.level.breach.every;
        this.breachWave();
      }
    }

    /* ------------------------------------------------------- purge cascade */
    if (this.purgeTimer > 0) {
      this.purgeTimer -= dt;
      this.purgeKill -= dt;
      this.player.invuln = Math.max(this.player.invuln, 0.25);
      if (this.purgeKill <= 0) {
        this.purgeKill = 0.085;
        const alive = [];
        for (let i = 0; i < this.xenos.length; i++) if (!this.xenos[i].dead) alive.push(this.xenos[i]);
        if (alive.length) {
          const x = U.pick(alive);
          x.hit(99, U.rand(-1, 1) * 200, U.rand(-1, 1) * 200, this, 'purge');
        }
      }
      if (this.purgeTimer <= 0) this.levelClear();
    }

    /* ---------------------------------------------------------- the score */
    SND.setIntensity(U.clamp01(0.30 + this.combo * 0.045 + this.danger * 0.45));

    /* --------------------------------------------------------- death delay */
    if (this.state === 'dead') {
      this.deathDelay -= dt;
      if (this.deathDelay <= 0 && !this._deadShown) {
        this._deadShown = true;
        UI.showDead(this);
      }
    }

    /* ---------------------------------------------------------- objective */
    this.checkObjective();

    /* ------------------------------------------------------------- fx tick */
    this.fx.targetTimeScale = this.timeTarget();
    this.fx.update(step, this, dt);
  }

  blankInput() {
    return { moveX: 0, moveY: 0, wx: this.mouseWorld.x, wy: this.mouseWorld.y,
      attack: false, shove: false, dash: false, interact: false, reload: false,
      slowmo: false, switchTo: null, strongAim: false };
  }

  key(name) { return this.keys[name] === true; }

  /* ======================================================================
     Input
     ====================================================================== */

  bindInput() {
    window.addEventListener('keydown', (e) => {
      const a = KEYMAP[e.code];
      if (a) e.preventDefault();
      if (PAD.mode === 'pad') PAD.noteKeyboard();
      if (!SND.ready) { SND.unlock(); SND.startMusic(); }

      if (e.repeat) return;
      if (!a) return;

      if (!this.keys[a]) this.pressed[a] = true;
      this.keys[a] = true;

      switch (a) {
        case 'pause':
          if (UI._padTestActive && UI.secondary) UI.secondary();
          else if (this.state === 'play' || this.state === 'paused') this.togglePause();
          else if (this.state === 'menu' && UI.secondary) UI.secondary();
          break;
        case 'mute': {
          const m = SND.toggleMute();
          UI.toast(m ? 'AUDIO MUTED' : 'AUDIO ON');
          break;
        }
        case 'fullscreen':
          this.toggleFullscreen();
          break;
        case 'enter':
          if (this.state !== 'play' && UI.primary) UI.primary();
          break;
        case 'volDown':
          this.setVolume(this.volume - 0.1);
          break;
        case 'volUp':
          this.setVolume(this.volume + 0.1);
          break;
        case 'slot1':
          this.pendingSwitch = 'sword';
          break;
        case 'slot2':
          this.pendingSwitch = 'bolter';
          break;
        case 'slot3':
          this.pendingSwitch = 'melta';
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      const a = KEYMAP[e.code];
      if (!a) return;
      this.keys[a] = false;
    });

    window.addEventListener('blur', () => {
      this.keys = Object.create(null);
      this.mouseLeft = false;
      this.mouseRight = false;
      if (typeof PAD !== 'undefined') PAD.clearInput();
    });

    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    // The overlay sits above the canvas, so its mouse events never reach the
    // canvas listener. Catch them at the window: any deliberate mouse use (in
    // a menu or on the deck) hands control back to the keyboard.
    let winMX = null, winMY = null;
    window.addEventListener('mousemove', (e) => {
      if (winMX !== null && Math.hypot(e.clientX - winMX, e.clientY - winMY) > 3) PAD.noteKeyboard();
      winMX = e.clientX; winMY = e.clientY;
    });
    window.addEventListener('mousedown', () => PAD.noteKeyboard());

    let lastMX = null, lastMY = null;
    c.addEventListener('mousemove', (e) => {
      if (lastMX !== null && Math.hypot(e.clientX - lastMX, e.clientY - lastMY) > 3) PAD.noteKeyboard();
      lastMX = e.clientX; lastMY = e.clientY;
      const r = c.getBoundingClientRect();
      this.mouse.x = U.clamp((e.clientX - r.left) * (c.width / r.width), 0, c.width);
      this.mouse.y = U.clamp((e.clientY - r.top) * (c.height / r.height), 0, c.height);
      this.renderer.mouse.x = this.mouse.x;
      this.renderer.mouse.y = this.mouse.y;
    });

    c.addEventListener('mousedown', (e) => {
      e.preventDefault();
      PAD.noteKeyboard();
      if (!SND.ready) { SND.unlock(); SND.startMusic(); }
      if (e.button === 0) this.mouseLeft = true;
      if (e.button === 2) this.mouseRight = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseLeft = false;
      if (e.button === 2) this.mouseRight = false;
    });

    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = this.player;
      if (!p) return;
      const order = ['sword', 'bolter', 'melta'].filter((w) => p.owned[w]);
      if (order.length < 2) return;
      const i = order.indexOf(p.weapon);
      const n = order.length;
      this.pendingSwitch = order[(i + (e.deltaY > 0 ? 1 : n - 1)) % n];
    }, { passive: false });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.setState('paused');
    });
  }

  setVolume(v, silent) {
    this.volume = U.clamp(v, 0, 1);
    SND.setMusicVolume(this.volume * 0.65);
    SND.setSfxVolume(this.volume);
    if (!silent) UI.toast('VOLUME ' + Math.round(this.volume * 100) + '%');
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      const el = document.documentElement;
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    } else if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  /* ======================================================================
     Loop
     ====================================================================== */

  start() {
    this.last = performance.now();
    this.setVolume(0.85, true);
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.step(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  step(dt) {
    PAD.poll(this, dt);

    if (PAD.mode === 'pad' && this.player) {
      // the twin-stick aim point lives in the world, not under the mouse
      if (this.padAim == null) this.padAim = this.player.aim;
      this.mouseWorld.x = this.player.x + Math.cos(this.padAim) * 480;
      this.mouseWorld.y = this.player.y + Math.sin(this.padAim) * 480;
      if (this.renderer.mouse) {
        this.renderer.mouse.x = this.renderer.w / 2 + Math.cos(this.padAim) * 260;
        this.renderer.mouse.y = this.renderer.h / 2 + Math.sin(this.padAim) * 260;
      }
    } else {
      // keep the aim vector current against the camera from last frame
      this.mouseWorld.x = this.renderer.camX + (this.mouse.x - this.renderer.w / 2);
      this.mouseWorld.y = this.renderer.camY + (this.mouse.y - this.renderer.h / 2);
    }

    this.update(dt);
    this.renderer.frame(this, dt);

    this.pressed = Object.create(null);
  }
}

/* ==========================================================================
   Boot
   ========================================================================== */

(function boot() {
  const canvas = document.getElementById('game');
  const game = new Game(canvas);
  window.GAME = game;

  UI.init(game);
  PAD.init(game);
  game.buildLevel(0);          // the title screen sits on a real deck
  UI.showTitle();
  game.start();

  // any gesture gets audio moving even before a level is chosen
  const kick = () => { SND.unlock(); SND.startMusic(); };
  window.addEventListener('pointerdown', kick, { once: true });
  window.addEventListener('keydown', kick, { once: true });
})();
