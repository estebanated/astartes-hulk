'use strict';
/* ==========================================================================
   player.js — the Adeptus Astartes.

   Powered armour makes him fast: 236 px/s base, a combat roll on SHIFT or
   SPACE, and a chainsword that kills anything it touches. What it does not
   make him is immortal. Two flak plates at the start, three at most, and only
   one of them buys a second of breathing room.
   ========================================================================== */

const PLAYER = {
  speed: 236,
  accel: 3000,
  friction: 16,
  r: 11,
  dashSpeed: 830,
  dashTime: 0.15,
  dashCd: 0.52,
  dashIframes: 0.14,

  // Chainsword dash — a shoulder-first charge. Anything in the forward cone
  // is hurled clear without a scratch; anything flanking the dash line takes a
  // light cut from the teeth. Unarmed, the roll is just a roll.
  dashReach: 26,        // px beyond the two body radii that can be struck
  dashCone: 0.55,       // tan of the half-angle of the forward shove cone
  dashShove: 980,       // px/s added to a light xeno caught ahead
  dashSideDamage: 1,
  // The shoulder-check at the instant the roll starts: a radial burst that
  // throws everything close off its feet.
  dashBurstRange: 46,   // px from the marine's centre
  dashBurstForce: 620,  // px/s radial shove
  // The chainsword power-up turns that dash into a full 360° spinning cut
  // all along the charge path, shoving forward threats while cutting around him.
  dashSpinRange: 70,
  dashSpinRippleEvery: 0.032,
  dashWallTime: 0.45,   // how long a shove can still pin a light xeno to a wall
  dashWallSpeed: 220,   // below this it is a nudge, not a killing impact
  dashBoostWindow: 0.30, // after a roll, the next strike lands at double power
  // A head-on dash into a leaping hormagaunt wins the collision outright.
  chargeClashReach: 14,
  chargeClashDot: 0.35,

  swordRange: 50,
  swordArc: 0.98,
  // A larger ring around the swing only bats xenos clear; the teeth stay a
  // precise, lethal arc. The shove covers one body length and does no damage.
  swordOuterRange: 84,
  swordOuterArc: 1.15,
  swordKnockLength: 2,   // x radius: one full body length
  swordKnockTime: 0.18,  // how long the shove interrupts the xeno
  swordDamage: 3,
  swingWind: 0.055,
  swingActive: 0.10,
  swingRec: 0.13,

  boltSpeed: 1250,
  boltCd: 0.20,
  boltSpread: 0.035,
  reloadTime: 0.85,
  magSize: 8,

  // Gun magnetism — a forgiving nudge on the bolter and meltagun, never a
  // lock-on: only xenos already inside a narrow cone of the crosshair bend the
  // shot. See Player.assistAim.
  aimAssistCone: 0.19,      // rad; half-angle of the cone that gets bent
  aimAssistRange: 520,      // px; nothing further away is ever considered
  aimAssistStrength: 0.85,  // fraction of the correction actually applied

  // Twin-stick guns. A stick is not a mouse, so the pad gets a far wider cone
  // and a full snap. The melta is greedier still: it looks for the angle that
  // puts the most of the brood inside the lance.
  padAimCone: 0.70,         // rad; ~40 degrees either side of the stick
  padAimRange: 820,
  padAimStrength: 1,
  padMeltaCone: 0.95,       // rad; ~54 degrees — the lance is already wide
  padMeltaRange: 640,

  // meltagun — point-blank fusion lance. It burns through carapace and thin
  // bulkheads alike, and anything it touches simply ceases to exist.
  meltaRange: 340,
  meltaHalfWidth: 44,
  meltaDamage: 30,
  // The tyrant's carapace eats most of the lance: eight blasts to put it down.
  meltaBossMult: 0.4,
  meltaNestDamage: 18,
  meltaPierce: 2,        // tiles of bulkhead the lance burns through
  meltaCd: 0.62,
  meltaMagSize: 3,
  meltaReserveStart: 3,
  meltaReloadTime: 1.25,

  shoveRange: 62,
  shoveArc: 1.5,
  shoveCd: 0.85,
  shoveForce: 460,
  shoveStun: 0.75,      // seconds a shove or a chainsword dash leaves a xeno helpless

  maxArmor: 3,
  startArmor: 2,
  pickupRange: 22,
  interactRange: 44,

  // Tyranid ichor bakes onto the armour when a kill happens close enough to
  // spray him. Purely cosmetic: four stages, cleaned by a flak plate.
  bloodReach: 90,             // px, plus twice the xeno's body radius
  bloodStageAt: [2, 8, 18],   // nearby kills for stages 1, 2 and 3
};

class Player {
  constructor(x, y) {
    this.x = x; this.y = y;
    this.vx = 0; this.vy = 0;
    this.r = PLAYER.r;
    this.angle = 0;
    this.aim = 0;

    this.armor = PLAYER.startArmor;
    this.invuln = 0;
    this.dead = false;
    this.deadTimer = 0;
    this.gibbed = false;

    this.weapon = 'sword';
    this.owned = { sword: true, bolter: false, melta: false };
    this.mag = 0;
    this.reserve = 0;
    this.meltaMag = 0;
    this.meltaReserve = 0;
    this.reload = 0;
    this.reloadTotal = PLAYER.reloadTime;
    this.reloadWeapon = null;

    this.swing = 0;             // >0 while the chainsword is out in front
    this.swingPhase = 0;        // 0..1 across the whole animation
    this.swingHits = null;
    this.swingSwing = false;
    this.attackHeld = false;    // last frame's attack button, for edge detection

    this.shootCd = 0;
    this.shoveCd = 0;
    this.dashCd = 0;
    this.dash = 0;
    this.dashDir = 0;
    this.dashHits = new Set();   // one shove or cut per target, per dash
    this.dashSpin = false;       // chainsword pickup: dash becomes a 360° cut
    this.dashBoost = 0;          // seconds left for a dash-end power strike
    this.swingEmpowered = false; // this swing is the one that followed the roll

    this.recoil = 0;
    this.strongAim = false;     // twin-stick aim assist
    this.muzzle = 0;
    this.meltaFlash = 0;
    this.spinUp = 0;            // chainsword rev ramp
    this.bloodPoints = 0;       // nearby kills (chimney = 4) spray the armour
    this.bloodStage = 0;        // 0 clean, 1 spattered, 2 bloody, 3 drenched
    this.stepPhase = 0;
    this.trail = [];
    this.trailTimer = 0;
    this.spinRippleTimer = 0;
    this.kills = 0;
  }

  get moving() { return Math.hypot(this.vx, this.vy) > 20; }

  /* ==================================================================== */

  update(dt, g, input) {
    if (this.dead) {
      this.deadTimer += dt;
      this.vx = U.damp(this.vx, 0, 8, dt);
      this.vy = U.damp(this.vy, 0, 8, dt);
      Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);
      return;
    }

    // rising edge of the attack button — one chainsword rev per press, not per
    // swing, so holding LMB doesn't stack revs (see SND.chainSwing)
    const freshAttack = input.attack && !this.attackHeld;
    this.attackHeld = input.attack;

    this.invuln = Math.max(0, this.invuln - dt);
    this.shootCd = Math.max(0, this.shootCd - dt);
    this.shoveCd = Math.max(0, this.shoveCd - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.dashBoost = Math.max(0, this.dashBoost - dt);
    this.recoil = U.damp(this.recoil, 0, 12, dt);
    this.muzzle = Math.max(0, this.muzzle - dt);
    this.meltaFlash = Math.max(0, this.meltaFlash - dt);

    /* --------------------------------------------------------------- aim */
    this.aim = Math.atan2(input.wy - this.y, input.wx - this.x);
    this.strongAim = !!input.strongAim;

    /* ---------------------------------------------------------- reloading */
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) {
        if (this.reloadWeapon === 'melta') {
          const need = Math.min(PLAYER.meltaMagSize - this.meltaMag, this.meltaReserve);
          this.meltaMag += need;
          this.meltaReserve -= need;
        } else {
          const need = Math.min(PLAYER.magSize - this.mag, this.reserve);
          this.mag += need;
          this.reserve -= need;
        }
        SND.reload();
      }
    }

    /* ------------------------------------------------------------ weapons */
    if (input.switchTo === 'sword' && this.owned.sword) this.setWeapon('sword');
    if (input.switchTo === 'bolter' && this.owned.bolter) this.setWeapon('bolter');
    if (input.switchTo === 'melta' && this.owned.melta) this.setWeapon('melta');

    // R (or R3 on a pad) tops up the firearm in hand. It does nothing for the
    // chainsword, which has no magazine to change.
    if (input.reload) this.beginReload();

    /* --------------------------------------------------------------- dash */
    if (input.dash && this.dashCd <= 0 && this.dash <= 0) {
      let dx = input.moveX, dy = input.moveY;
      if (dx === 0 && dy === 0) { dx = Math.cos(this.aim); dy = Math.sin(this.aim); }
      const d = Math.hypot(dx, dy) || 1;
      this.dashDir = Math.atan2(dy / d, dx / d);
      this.dash = PLAYER.dashTime;
      this.dashCd = PLAYER.dashCd;
      // Any strike during the roll or in the short beat after it lands at
      // double power. The window starts at the roll, so 0.30 s remain once
      // the 0.15 s dash ends.
      this.dashBoost = PLAYER.dashTime + PLAYER.dashBoostWindow;
      this.dashHits.clear();
      this.spinRippleTimer = PLAYER.dashSpinRippleEvery;
      this.invuln = Math.max(this.invuln, PLAYER.dashIframes);
      SND.dash();
      g.noise(this.x, this.y, 190, this);
      g.ring(this.x, this.y, '#ffd9a0', 26);
      if (this.weapon === 'sword') this.dashBurst(g);
    }

    /* ----------------------------------------------------------- movement */
    // Keyboard input is always full tilt. An analog stick can walk.
    const tilt = Math.hypot(input.moveX, input.moveY);
    let speed = PLAYER.speed * (tilt > 0 && tilt < 1 ? tilt : 1);
    const dashing = this.dash > 0;
    if (dashing) {
      this.dash -= dt;
      this.vx = Math.cos(this.dashDir) * PLAYER.dashSpeed;
      this.vy = Math.sin(this.dashDir) * PLAYER.dashSpeed;
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.017;
        g.pushTrail(this.x, this.y, this.aim, this.weapon, this.dashSpin && this.weapon === 'sword');
      }
    } else {
      const len = Math.hypot(input.moveX, input.moveY);
      if (len > 0.01) {
        const nx = input.moveX / len, ny = input.moveY / len;
        this.vx += nx * PLAYER.accel * dt;
        this.vy += ny * PLAYER.accel * dt;
        const sp = Math.hypot(this.vx, this.vy);
        if (sp > speed) { this.vx = (this.vx / sp) * speed; this.vy = (this.vy / sp) * speed; }
      } else {
        this.vx = U.damp(this.vx, 0, PLAYER.friction, dt);
        this.vy = U.damp(this.vy, 0, PLAYER.friction, dt);
      }
    }

    const bd = Math.hypot(this.vx, this.vy);
    if (bd > 0) this.angle = U.angApproach(this.angle, Math.atan2(this.vy, this.vx), 14 * dt);
    Physics.move(g, this, this.vx * dt, this.vy * dt, this.r);

    // A head-on counter-charge beats a hormagaunt's leap, sword or not.
    if (dashing) {
      this.chargeClash(g);
      // The roll is a weapon only while the chainsword is in hand.
      this.dashStrike(g);
      if (this.dashSpin && this.weapon === 'sword') {
        this.spinRippleTimer -= dt;
        if (this.spinRippleTimer <= 0 || this.dash <= 0) {
          this.spinRippleTimer = PLAYER.dashSpinRippleEvery;
          this.emitSpinRipple(g, false);
        }
      }
    }

    /* scary-heavy footfalls that ramp with speed */
    if (bd > 40) {
      this.stepPhase += dt * (bd / 150) * 3.4;
      if (this.stepPhase > 1) { this.stepPhase -= 1; SND.step(); }
    }

    /* ------------------------------------------------------ melee / firing */
    if (this.swing > 0) {
      // Original one-direction cut: a short wind-up, a fast sweep through the
      // active window, then a recovery beat. No hitch or slow-motion grind.
      this.swing -= dt;
      const total = PLAYER.swingWind + PLAYER.swingActive + PLAYER.swingRec;
      this.swingPhase = 1 - this.swing / total;
      const t = 1 - this.swing / total;
      if (t > PLAYER.swingWind / total && t < (PLAYER.swingWind + PLAYER.swingActive) / total) {
        this.meleeSweep(g);
      }
      if (this.swing <= 0) {
        this.swing = 0;
        this.swingPhase = 0;
      }
    }

    if (input.attack && this.weapon === 'sword' && this.swing <= 0 && this.dash <= 0) {
      this.swing = PLAYER.swingWind + PLAYER.swingActive + PLAYER.swingRec;
      this.swingPhase = 0.001;
      this.swingHits = new Set();
      this.swingSwing = true;
      this.swingEmpowered = this.dashBoost > 0;
      SND.chainSwing(freshAttack);
      SND.chainRev(1);
    }

    if (input.attack && this.weapon === 'bolter' && this.shootCd <= 0 && this.dash <= 0) {
      this.fire(g);
    }

    if (input.attack && this.weapon === 'melta' && this.shootCd <= 0 && this.dash <= 0) {
      this.fireMelta(g);
    }

    if (input.shove && this.shoveCd <= 0) this.doShove(g);

    /* ------------------------------------------------------------ pickups */
    for (let i = 0; i < g.pickups.length; i++) {
      const p = g.pickups[i];
      if (p.taken) continue;
      if (U.dist2(this.x, this.y, p.x, p.y) < PLAYER.pickupRange * PLAYER.pickupRange) {
        this.collect(p, g);
      }
    }

    /* ----------------------------------------------------------- interact */
    if (input.interact) {
      const d = g.nearestDoor(this.x, this.y, PLAYER.interactRange);
      if (d) { if (d.locked) SND.dry(); else d.setOpen(g, !d.open); }
    }

    /* -------------------------------------------------- chainsword engine */
    if (this.weapon === 'sword') {
      SND.chainStart();
      const want = this.swing > 0 ? 1 : (this.moving ? 0.45 : 0.12);
      SND.chainRev(want);
    } else {
      SND.chainStop();
    }
  }

  /* ------------------------------------------------------------------ */

  setWeapon(w) {
    if (this.weapon === w) return;
    this.weapon = w;
    SND.ui(w !== 'sword');
    if (w !== 'sword') SND.chainStop();
  }

  /** The chainsword arc: hits everything in front, once per swing. */
  meleeSweep(g) {
    const R = PLAYER.swordRange;
    const damage = PLAYER.swordDamage * (this.swingEmpowered ? 2 : 1);
    let enemyBite = false;
    let wallBite = false;
    let shakeSomething = false;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead) continue;
      const d = U.dist(this.x, this.y, x.x, x.y);
      const a = Math.atan2(x.y - this.y, x.x - this.x);
      const off = Math.abs(U.angDiff(a, this.aim));

      // The swipe itself: the original reach and arc, full damage.
      if (d <= R + x.r && off <= PLAYER.swordArc) {
        if (this.swingHits.has(x)) continue;
        this.swingHits.add(x);
        enemyBite = true;
        shakeSomething = true;
        const kx = Math.cos(this.aim), ky = Math.sin(this.aim);
        x.hit(damage, kx * 300, ky * 300, g, 'sword');
        continue;
      }

      // The outer ring: batted a body length clear, no cut.
      if (d <= PLAYER.swordOuterRange + x.r && off <= PLAYER.swordOuterArc) {
        if (this.swingHits.has(x)) continue;
        this.swingHits.add(x);
        enemyBite = true;
        shakeSomething = true;
        this.knockXeno(g, x, d);
      }
    }

    for (let i = 0; i < g.nests.length; i++) {
      const n = g.nests[i];
      if (n.dead || this.swingHits.has(n)) continue;
      if (U.dist(this.x, this.y, n.x, n.y) > R + n.r) continue;
      const a = Math.atan2(n.y - this.y, n.x - this.x);
      if (Math.abs(U.angDiff(a, this.aim)) > PLAYER.swordArc) continue;
      this.swingHits.add(n);
      shakeSomething = true;
      n.hit(damage, g);
    }

    for (let i = 0; i < g.doors.length; i++) {
      const d = g.doors[i];
      if (!d.solid || this.swingHits.has(d)) continue;
      if (U.dist(this.x, this.y, d.x, d.y) > R) continue;
      const a = Math.atan2(d.y - this.y, d.x - this.x);
      if (Math.abs(U.angDiff(a, this.aim)) > PLAYER.swordArc) continue;
      this.swingHits.add(d);
      shakeSomething = true;
      d.hit(this.swingEmpowered ? 6 : 3, g);
    }

    // The teeth bite into bulkheads too, but only scab the plate. Walking
    // through still takes a meltagun.
    const kx = Math.cos(this.aim), ky = Math.sin(this.aim);
    let chipped = false;
    for (let s = -2; s <= 2; s++) {
      const ox = Math.cos(this.aim + s * 0.16), oy = Math.sin(this.aim + s * 0.16);
      for (let d = 16; d <= R + 10; d += 10) {
        const wx = this.x + ox * d, wy = this.y + oy * d;
        if (!Physics.solidAt(g, wx, wy)) continue;
        const tx = (wx / TILE) | 0, ty = (wy / TILE) | 0;
        const t = g.tiles[ty * g.w + tx];
        if (t === T_WALL || t === T_WALL_D) {
          if (g.damageTile(tx, ty, 1)) chipped = true;
          wallBite = true;
        }
        break;                            // the first solid thing stops the arc
      }
    }
    if (chipped) {
      g.spark(this.x + kx * R * 0.75, this.y + ky * R * 0.75, 7, '#ffd9a0');
    }

    if (shakeSomething) g.shake(3.5);
    return { bite: enemyBite || wallBite, enemy: enemyBite };
  }

  /**
   * The flat of the blade catches a xeno outside the teeth: bat it back one
   * body length without cutting it. The brief stagger is the shove itself,
   * not a stun — it stops the xeno running straight back through the swing.
   */
  knockXeno(g, x, d) {
    const nx = (x.x - this.x) / (d || 1), ny = (x.y - this.y) / (d || 1);
    const mass = x.def.mass > 3 ? 0.3 : 1;
    const dist = x.r * PLAYER.swordKnockLength * mass;
    const v0 = dist * 8.7;        // exactly one body length over the stagger decay
    x.vx += nx * v0;
    x.vy += ny * v0;
    x.stagger = Math.max(x.stagger, PLAYER.swordKnockTime);
    g.spark(x.x, x.y, 3, '#c9b48a');
  }

  /* ------------------------------------------------------------ aim assist */

  /** True when nothing solid sits between the marine and (tx, ty). */
  clearLine(g, tx, ty) {
    const dx = tx - this.x, dy = ty - this.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return true;
    const steps = Math.ceil(d / 10);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (Physics.solidAt(g, this.x + dx * t, this.y + dy * t)) return false;
    }
    return true;
  }

  /**
   * A little shot magnetism for the guns. If a xeno sits inside a narrow cone
   * of where the marine is already pointing, bend the shot onto it. The cone is
   * small enough that this only forgives near-misses — it never drags a round
   * somewhere the player was not aiming. Melee gets none of it: the chainsword
   * stays the skill check.
   */
  assistAim(g, a0, strong) {
    const cone = strong ? PLAYER.padAimCone : PLAYER.aimAssistCone;
    const range = strong ? PLAYER.padAimRange : PLAYER.aimAssistRange;
    let best = null, bestScore = Infinity;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead) continue;
      const dx = x.x - this.x, dy = x.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > range || d < 1) continue;
      // a fat, close xeno is easier to magnetise onto than a thin, far one
      const off = Math.abs(U.angDiff(Math.atan2(dy, dx), a0)) - x.r / d;
      if (off >= cone) continue;
      if (!this.clearLine(g, x.x, x.y)) continue;
      // On the pad, lean towards the nearest quarry as well as the straightest
      // one; on the mouse, the shot is only ever nudged inside the stick cone.
      const score = strong ? off + d / 2200 : off;
      if (score >= bestScore) continue;
      bestScore = score;
      best = Math.atan2(dy, dx);
    }

    if (best === null) return a0;
    if (strong) return best;
    return a0 + U.angDiff(best, a0) * PLAYER.aimAssistStrength;
  }

  /**
   * Pad-only melta assist: among the directions close to the stick, prefer
   * the one whose fusion corridor covers the most xenos. A lance that catches
   * three gaunts is better than one that catches the nearest single gaunt.
   */
  assistMelta(g, a0) {
    let best = a0, bestScore = -Infinity;
    const hw = PLAYER.meltaHalfWidth;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead) continue;
      const dx = x.x - this.x, dy = x.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d > PLAYER.padMeltaRange || d < 1) continue;
      const ang = Math.atan2(dy, dx);
      const off = Math.abs(U.angDiff(ang, a0)) - x.r / d;
      if (off >= PLAYER.padMeltaCone) continue;
      if (!this.clearLine(g, x.x, x.y)) continue;

      const ux = Math.cos(ang), uy = Math.sin(ang);
      let caught = 0, nearest = d;
      for (let j = 0; j < g.xenos.length; j++) {
        const y = g.xenos[j];
        if (y.dead) continue;
        const rx = y.x - this.x, ry = y.y - this.y;
        const t = rx * ux + ry * uy;
        if (t < 0 || t > PLAYER.meltaRange) continue;
        if (Math.abs(rx * -uy + ry * ux) > hw + y.r) continue;
        caught++;
        if (t < nearest) nearest = t;
      }
      const score = caught * 2 - off * 2 - nearest / 900;
      if (score > bestScore) { bestScore = score; best = ang; }
    }
    return best;
  }

  /** Start a reload of the firearm in hand, if it needs and has rounds. */
  beginReload() {
    if (this.dead || this.reload > 0) return false;
    if (this.weapon === 'bolter' && this.owned.bolter) {
      if (this.mag >= PLAYER.magSize || this.reserve <= 0) return false;
      this.reload = PLAYER.reloadTime;
      this.reloadTotal = PLAYER.reloadTime;
      this.reloadWeapon = 'bolter';
      SND.reload();
      return true;
    }
    if (this.weapon === 'melta' && this.owned.melta) {
      if (this.meltaMag >= PLAYER.meltaMagSize || this.meltaReserve <= 0) return false;
      this.reload = PLAYER.meltaReloadTime;
      this.reloadTotal = PLAYER.meltaReloadTime;
      this.reloadWeapon = 'melta';
      SND.reload();
      return true;
    }
    return false;
  }

  fire(g) {
    if (this.reload > 0) return;
    if (this.mag <= 0) {
      if (!this.beginReload()) { this.shootCd = 0.35; SND.dry(); }
      return;
    }

    this.mag--;
    this.shootCd = PLAYER.boltCd;
    const spread = this.strongAim ? 0 : PLAYER.boltSpread * (this.moving ? 1.9 : 1);
    const a = this.assistAim(g, this.aim, this.strongAim) + U.rand(-spread, spread);
    const mx = this.x + Math.cos(a) * 20,
          my = this.y + Math.sin(a) * 20;

    g.spawnProj(mx, my, Math.cos(a) * PLAYER.boltSpeed, Math.sin(a) * PLAYER.boltSpeed, true, 'bolt');
    g.spark(mx, my, 5, '#ffd08a');
    g.explosion(mx, my, 22, 0.07);
    g.light(mx, my, 190, 'rgba(255,180,90,0.9)', 0.09);

    this.muzzle = 0.055;
    this.recoil = 1;
    this.vx -= Math.cos(this.aim) * 46;
    this.vy -= Math.sin(this.aim) * 46;

    SND.boltgun();
    g.shake(3.2);
    g.noise(this.x, this.y, 620, this);
    g.shell(mx, my, a);
  }

  /**
   * Meltagun: a white-hot fusion lance. It hitscans everything in a wide
   * corridor in front of the marine, burns straight through thin bulkheads,
   * and turns chitin, chimney flesh and doors into slag. Anything it touches
   * below a bio-titan simply dies.
   */
  fireMelta(g) {
    if (this.reload > 0) return;
    if (this.meltaMag <= 0) {
      if (!this.beginReload()) { this.shootCd = 0.4; SND.dry(); }
      return;
    }

    this.meltaMag--;
    this.shootCd = PLAYER.meltaCd;

    const a = this.strongAim ? this.assistMelta(g, this.aim) : this.assistAim(g, this.aim);
    const dx = Math.cos(a), dy = Math.sin(a);
    const mx = this.x + dx * 22, my = this.y + dy * 22;

    // The lance burns through thin bulkheads; only a wall thicker than its
    // penetration stops it, and then only where the wall begins.
    let len = PLAYER.meltaRange;
    let run = 0;
    const maxRun = PLAYER.meltaPierce * TILE;
    for (let d = 0; d <= PLAYER.meltaRange; d += 4) {
      if (Physics.solidAt(g, mx + dx * d, my + dy * d)) {
        run += 4;
        if (run > maxRun) { len = Math.max(30, d - run + maxRun); break; }
      } else run = 0;
    }

    const hw = PLAYER.meltaHalfWidth;
    const inBeam = (px, py, r) => {
      const rx = px - mx, ry = py - my;
      const t = rx * dx + ry * dy;
      if (t < -r || t > len + r) return false;
      return Math.abs(rx * -dy + ry * dx) <= hw + r;
    };

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || !inBeam(x.x, x.y, x.r)) continue;
      g.light(x.x, x.y, 130, 'rgba(190,235,255,0.95)', 0.16, 'white');
      g.spark(x.x, x.y, 5, '#eaf8ff');
      const dmg = x.def.boss ? PLAYER.meltaDamage * PLAYER.meltaBossMult : PLAYER.meltaDamage;
      x.hit(dmg, dx * 900, dy * 900, g, 'melta');
    }
    for (let i = 0; i < g.nests.length; i++) {
      const n = g.nests[i];
      if (n.dead || !inBeam(n.x, n.y, n.r)) continue;
      n.hit(PLAYER.meltaNestDamage, g);
    }
    for (let i = 0; i < g.doors.length; i++) {
      const d = g.doors[i];
      if (!d.solid || !inBeam(d.x, d.y, 14)) continue;
      d.hit(4, g);
    }

    // Bulkheads don't survive a melta. Burn the block out of the deck and
    // scab the plates around it, so the lance can open a new way through.
    const wallBeam = (px, py) => {
      const rx = px - mx, ry = py - my;
      const t = rx * dx + ry * dy;
      if (t < -6 || t > len + TILE) return false;
      return Math.abs(rx * -dy + ry * dx) <= hw + 6;
    };
    const ex = mx + dx * (len + TILE), ey = my + dy * (len + TILE);
    const bx0 = Math.max(0, ((Math.min(mx, ex) - hw - TILE) / TILE) | 0);
    const bx1 = Math.min(g.w - 1, ((Math.max(mx, ex) + hw + TILE) / TILE) | 0);
    const by0 = Math.max(0, ((Math.min(my, ey) - hw - TILE) / TILE) | 0);
    const by1 = Math.min(g.h - 1, ((Math.max(my, ey) + hw + TILE) / TILE) | 0);
    for (let ty = by0; ty <= by1; ty++) {
      for (let tx = bx0; tx <= bx1; tx++) {
        const t = g.tiles[ty * g.w + tx];
        if (t !== T_WALL && t !== T_WALL_D) continue;
        if (!wallBeam(tx * TILE + 16, ty * TILE + 16)) continue;
        g.destroyTile(tx, ty);
      }
    }

    // visuals: a fat fusion lance, a bloom at the point of contact, a wash of heat
    g.beam(mx, my, a, len, '#bfe9ff', 0.18, 13);
    g.light(mx + dx * len * 0.5, my + dy * len * 0.5, len * 1.2, 'rgba(185,232,255,0.95)', 0.16, 'white');
    g.spark(mx, my, 12, '#dff4ff');
    g.explosion(mx + dx * len, my + dy * len, 40, 0.14);
    g.decal(mx + dx * len, my + dy * len, 0.7, '#1a2a33');
    g.flash('#bfe9ff', 0.12);

    this.muzzle = 0.09;
    this.meltaFlash = 0.16;
    this.recoil = 1;
    this.vx -= dx * 150;
    this.vy -= dy * 150;

    SND.melta();
    g.shake(11);
    g.noise(this.x, this.y, 640, this);
  }

  /* ---------------------------------------------------------- dash strike */

  /**
   * A leaping hormagaunt is a charge; a combat roll straight into it is a
   * counter-charge. If both are committed toward each other, the marine wins
   * and the red xeno bursts instead of landing its pounce.
   */
  chargeClash(g) {
    if (this.dash <= 0) return false;
    const dx = Math.cos(this.dashDir), dy = Math.sin(this.dashDir);
    let won = false;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || x.type !== 'hormagaunt' || x.pounceAir <= 0) continue;

      const rx = x.x - this.x, ry = x.y - this.y;
      const d = Math.hypot(rx, ry) || 1;
      if (d > this.r + x.r + PLAYER.chargeClashReach) continue;

      const nx = rx / d, ny = ry / d;
      const playerTowards = dx * nx + dy * ny;
      const xenoSpeed = Math.hypot(x.vx, x.vy) || 1;
      const xenoTowards = (-x.vx * nx - x.vy * ny) / xenoSpeed;
      if (playerTowards < PLAYER.chargeClashDot ||
          xenoTowards < PLAYER.chargeClashDot) continue;

      if (x.explodeFromCharge(g, this)) won = true;
    }
    return won;
  }

  /**
   * Emit expanding golden + cyan shock ripples showing the spinning charge AOE.
   */
  emitSpinRipple(g, opening) {
    if (opening) {
      g.ring(this.x, this.y, '#ffe6b0', PLAYER.dashSpinRange * 0.78, 0.30, 3.8);
      g.ring(this.x, this.y, '#8fe6ff', PLAYER.dashSpinRange * 0.52, 0.22, 2.2);
      return;
    }
    g.ring(this.x, this.y, '#ffe6b0', PLAYER.dashSpinRange * 0.72, 0.26, 2.8);
    g.ring(this.x, this.y, '#8fe6ff', PLAYER.dashSpinRange * 0.44, 0.20, 1.6);
    g.spark(this.x, this.y, 2, '#ffe6b0');
  }

  /**
   * Full 360-degree spinning chainsword sweep along the charge path. Every xeno
   * within dashSpinRange (with LOS) takes chainsword damage once per dash, and
   * threats in the forward cone are shoved back as well.
   */
  dashSpinSweep(g, opening) {
    const R = PLAYER.dashSpinRange;
    const dx = Math.cos(this.dashDir), dy = Math.sin(this.dashDir);
    let any = false, shoved = false;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || this.dashHits.has(x)) continue;
      const rx = x.x - this.x, ry = x.y - this.y;
      const d = Math.hypot(rx, ry);
      if (d > R + x.r) continue;
      if (!Physics.los(g, this.x, this.y, x.x, x.y)) continue;

      const nx = d > 0.01 ? rx / d : dx;
      const ny = d > 0.01 ? ry / d : dy;
      const along = rx * dx + ry * dy;
      const side = Math.abs(rx * -dy + ry * dx);
      const ahead = along > 0 && side <= along * PLAYER.dashCone + x.r;

      this.dashHits.add(x);
      x.hit(PLAYER.swordDamage, nx * 240, ny * 240, g, 'sword');
      if (!x.dead && ahead) {
        const push = PLAYER.dashShove * (x.def.mass > 3 ? 0.22 : 1);
        x.vx += dx * push;
        x.vy += dy * push;
        x.stagger = Math.max(x.stagger, PLAYER.shoveStun);
        x.dashWall = PLAYER.dashWallTime;
        x.hurtFlash = 1;
        shoved = true;
      }
      any = true;
    }

    if (any) {
      g.shake(opening ? 5 : 3.5);
      g.spark(this.x, this.y, opening ? 14 : 6, '#ffe6b0');
      if (shoved) SND.shove();
    }
  }

  /**
   * A chainsword dash is a weapon, not just a dodge. Without the spinning
   * upgrade, xenos ahead are shoved clear and flankers take a light cut. With
   * the spinning upgrade, every step of the charge sweeps full 360° AOE teeth.
   */
  dashStrike(g) {
    if (this.weapon !== 'sword') return;
    if (this.dashSpin) {
      this.dashSpinSweep(g, false);
      return;
    }
    const dx = Math.cos(this.dashDir), dy = Math.sin(this.dashDir);
    let shoved = false, cut = false;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || this.dashHits.has(x)) continue;

      const rx = x.x - this.x, ry = x.y - this.y;
      const reach = this.r + x.r + PLAYER.dashReach;
      if (rx * rx + ry * ry > reach * reach) continue;

      const along = rx * dx + ry * dy;
      if (along < -this.r) continue;              // never reach behind him
      const side = Math.abs(rx * -dy + ry * dx);

      if (along > 0 && side <= along * PLAYER.dashCone + x.r) {
        // Dead ahead: shoulder-first, no damage, just distance.
        this.dashHits.add(x);
        const push = PLAYER.dashShove * (x.def.mass > 3 ? 0.22 : 1);
        x.vx += dx * push;
        x.vy += dy * push;
        x.stagger = Math.max(x.stagger, PLAYER.shoveStun);
        x.dashWall = PLAYER.dashWallTime;
        x.hurtFlash = 1;
        if (x.state === 'idle') x.alert(g, this.x, this.y, true);
        g.spark(x.x, x.y, 5, '#ffe6b0');
        shoved = true;
      } else if (side <= this.r + x.r + 10) {
        // Flanking the dash line: the teeth catch them as he passes.
        this.dashHits.add(x);
        x.hit(PLAYER.dashSideDamage, dx * 300, dy * 300, g, 'sword');
        cut = true;
      }
    }

    if (shoved || cut) {
      g.shake(3);
      g.ring(this.x + dx * 22, this.y + dy * 22, '#ffe6b0', 22);
    }
    if (shoved) SND.shove();
  }

  /**
   * The first instant of the chainsword roll: a radial shoulder-check. Every
   * xeno within arm's reach is thrown away from the marine and left stunned
   * for the same beat as a shove — front, flank and back alike.
   *
   * Once the chainsword pickup is claimed, the dash becomes a full spinning cut
   * along the entire charge path, starting with this departure burst.
   */
  dashBurst(g) {
    if (this.dashSpin && this.weapon === 'sword') {
      this.dashSpinSweep(g, true);
      this.emitSpinRipple(g, true);
      return;
    }
    const R = PLAYER.dashBurstRange;
    const dx = Math.cos(this.dashDir), dy = Math.sin(this.dashDir);
    let any = false, shoved = false;

    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead || this.dashHits.has(x)) continue;
      const rx = x.x - this.x, ry = x.y - this.y;
      const d = Math.hypot(rx, ry);
      if (d > R + x.r) continue;

      const nx = d > 0.01 ? rx / d : dx;
      const ny = d > 0.01 ? ry / d : dy;
      const push = PLAYER.dashBurstForce * (x.def.mass > 3 ? 0.3 : 1);
      x.vx += nx * push;
      x.vy += ny * push;
      x.stagger = Math.max(x.stagger, PLAYER.shoveStun);
      x.dashWall = PLAYER.dashWallTime;
      x.hurtFlash = 1;
      if (x.state === 'idle') x.alert(g, this.x, this.y, true);
      this.dashHits.add(x);        // one shove per xeno, per dash
      shoved = true;
      any = true;
    }

    if (any) {
      g.shake(4);
      g.spark(this.x, this.y, 10, '#ffe6b0');
      if (shoved) SND.shove();
    }
    g.ring(this.x, this.y, '#ffd9a0', 40, 0.24, 3);
  }

  /** Powered shove — the answer to being surrounded. */
  doShove(g) {
    this.shoveCd = PLAYER.shoveCd;
    SND.shove();
    g.ring(this.x + Math.cos(this.aim) * 26, this.y + Math.sin(this.aim) * 26, '#cfe6ff', 30);
    g.shake(4);
    g.noise(this.x, this.y, 300, this);

    const boost = this.dashBoost > 0 ? 2 : 1;
    let any = false;
    for (let i = 0; i < g.xenos.length; i++) {
      const x = g.xenos[i];
      if (x.dead) continue;
      const d = U.dist(this.x, this.y, x.x, x.y);
      if (d > PLAYER.shoveRange + x.r) continue;
      const a = Math.atan2(x.y - this.y, x.x - this.x);
      if (Math.abs(U.angDiff(a, this.aim)) > PLAYER.shoveArc) continue;
      // A bulkhead stops the push as surely as it stops a bolt.
      if (!Physics.los(g, this.x, this.y, x.x, x.y)) continue;
      const push = PLAYER.shoveForce * boost * (x.def.mass > 3 ? 0.25 : 1);
      x.vx += Math.cos(a) * push;
      x.vy += Math.sin(a) * push;
      x.stagger = Math.max(x.stagger, PLAYER.shoveStun);
      x.dashWall = PLAYER.dashWallTime;
      any = true;
    }
    for (let i = 0; i < g.nests.length; i++) {
      const n = g.nests[i];
      if (n.dead) continue;
      const d = U.dist(this.x, this.y, n.x, n.y);
      if (d >= PLAYER.shoveRange + n.r) continue;
      // Stop the LOS ray just outside the solid T_NEST tile, matching nestScream().
      const nr = (n.r || 19) + 5;
      if (d > nr) {
        const a = Math.atan2(this.y - n.y, this.x - n.x);
        if (!Physics.los(g, this.x, this.y, n.x + Math.cos(a) * nr, n.y + Math.sin(a) * nr)) continue;
      }
      n.stunned = 1.6;
      any = true;
    }
    if (any) SND.chainBite(false);
  }

  /** Ichor from a kill in reach bakes onto the armour. Cosmetic only. */
  addBlood(points) {
    this.bloodPoints += points;
    const t = PLAYER.bloodStageAt;
    this.bloodStage = this.bloodPoints >= t[2] ? 3
      : this.bloodPoints >= t[1] ? 2
        : this.bloodPoints >= t[0] ? 1 : 0;
  }

  /** A fresh flak plate is wiped down before it is strapped on. */
  cleanBlood() {
    this.bloodPoints = 0;
    this.bloodStage = 0;
  }

  collect(p, g) {
    p.taken = true;
    SND.pickup();
    switch (p.kind) {
      case 'sword':
        this.owned.sword = true;
        this.dashSpin = true;
        this.setWeapon('sword');
        if (typeof g.callout === 'function') {
          const isPad = typeof PAD !== 'undefined' && PAD.mode === 'pad';
          g.callout({
            kicker: 'CHAINSWORD OVERDRIVE',
            title: 'SPINNING DASH ACTIVE',
            key: isPad ? 'A' : 'SHIFT',
            detail: 'TO DASH — NOW UNLEASHES A 360° SPIN ATTACK',
            duration: 4600,
          });
        } else {
          g.toast('CHAIN SWORD REVVED  ·  SPINNING DASH');
        }
        break;
      case 'bolter':
        if (!this.owned.bolter) {
          this.owned.bolter = true;
          this.mag = PLAYER.magSize;
          this.reserve = 24;
          this.setWeapon('bolter');
          if (typeof g.callout === 'function') {
            const isPad = typeof PAD !== 'undefined' && PAD.mode === 'pad';
            const img = (typeof window !== 'undefined' && window.UI_ASSETS && window.UI_ASSETS.bolter) || '';
            g.callout({
              tone: 'bolter',
              image: img,
              kicker: 'ARMOURY REQUISITION',
              title: 'BOLTGUN ACQUIRED',
              parts: isPad
                ? ['EXPLOSIVE ROUNDS ·', { key: 'LT / LB' }, 'SHOVE ·', { key: 'B / D-PAD' }, 'SWAP']
                : ['EXPLOSIVE ROUNDS ·', { key: 'RMB' }, 'SHOVE ·', { key: '1/2/3' }, 'SWAP'],
              duration: 4600,
            });
          } else {
            g.toast('BOLTGUN ACQUIRED  ·  RMB SHOVE  ·  1/2/3 SWAP');
          }
        } else {
          this.reserve += 12;
          g.toast('+12 BOLT ROUNDS');
        }
        break;
      case 'ammo':
        this.reserve += 8;
        if (this.owned.bolter && this.mag === 0 && this.reload <= 0) {
          this.reload = PLAYER.reloadTime; this.reloadTotal = PLAYER.reloadTime; this.reloadWeapon = 'bolter';
        }
        if (typeof g.callout === 'function') {
          const img = (typeof window !== 'undefined' && window.UI_ASSETS && window.UI_ASSETS.ammo) || '';
          g.callout({
            tone: 'ammo',
            image: img,
            title: '25mm EXPLOSIVE ROUNDS',
            duration: 2400,
          });
        } else {
          g.toast('+8 BOLT ROUNDS');
        }
        break;
      case 'melta':
        if (!this.owned.melta) {
          this.owned.melta = true;
          this.meltaMag = PLAYER.meltaMagSize;
          this.meltaReserve += PLAYER.meltaReserveStart;
          this.setWeapon('melta');
          if (typeof g.callout === 'function') {
            const isPad = typeof PAD !== 'undefined' && PAD.mode === 'pad';
            const img = (typeof window !== 'undefined' && window.UI_ASSETS && window.UI_ASSETS.melta) || '';
            g.callout({
              tone: 'melta',
              image: img,
              kicker: 'THERMAL ORDNANCE',
              title: 'MELTAGUN ACQUIRED',
              parts: isPad
                ? ['MELTS XENOS & WALLS CLOSE-UP ·', { key: 'B / D-PAD' }, 'SWAP']
                : ['MELTS XENOS & WALLS CLOSE-UP ·', { key: '3' }, 'EQUIP ·', { key: '1/2/3' }, 'SWAP'],
              duration: 4600,
            });
          } else {
            g.toast('MELTAGUN ACQUIRED  ·  POINT-BLANK HEAT  ·  3 SWAP');
          }
        } else {
          this.meltaReserve += 2;
          g.toast('+2 MELTA CHARGES');
        }
        break;
      case 'meltaAmmo':
        this.meltaReserve += 3;
        if (typeof g.callout === 'function') {
          const img = (typeof window !== 'undefined' && window.UI_ASSETS && window.UI_ASSETS.meltaAmmo) || '';
          g.callout({
            tone: 'melta',
            image: img,
            title: 'Additional Charges',
            duration: 2400,
          });
        } else {
          g.toast('+3 MELTA CHARGES');
        }
        break;
      case 'flak':
        this.armor = Math.min(PLAYER.maxArmor, this.armor + 1);
        this.cleanBlood();
        if (typeof g.callout === 'function') {
          g.callout({
            tone: 'flak',
            icon: 'flak',
            kicker: 'ARMOUR REINFORCED',
            title: 'FLAK PLATE RESTORED',
            detail: 'ARMOUR ' + (Math.round(this.armor * 10) / 10) + '/' + PLAYER.maxArmor,
            duration: 2400,
          });
        } else {
          g.toast('FLAK PLATE  ·  ARMOUR ' + (Math.round(this.armor * 10) / 10) + '/' + PLAYER.maxArmor);
        }
        break;
    }
  }

  /* ------------------------------------------------------------------ */

  /**
   * Something reached him. One plate buys a second of life. `source` is the
   * xeno that struck the blow, so the death can read the killer's weight.
   */
  hit(g, amount, source) {
    if (this.dead || this.invuln > 0) return;

    if (this.armor > 0) {
      this.armor = Math.max(0, this.armor - (amount == null ? 1 : amount));
      this.invuln = 1.15;
      const a = Math.random() * TAU;
      this.vx += Math.cos(a) * 300;
      this.vy += Math.sin(a) * 300;
      SND.armour();
      g.shake(16);
      g.flash('#ff2a2a', 0.4);
      g.gore(this.x, this.y, Math.cos(a), Math.sin(a), 10, '#8f1f2f');
      g.decal(this.x, this.y, 0.4, '#4a060c');
      g.onPlayerHurt();
    } else {
      this.die(g, source);
    }
  }

  die(g, source) {
    if (this.dead) return;
    this.dead = true;
    this.deadTimer = 0;
    this.armor = 0;

    // A carnifex or the hive tyrant does not leave a body: the marine comes
    // apart in a red mist of blood, ceramite and bone.
    const gibbed = !!(source && source.def && source.def.gib);
    this.gibbed = gibbed;

    if (gibbed) {
      this.vx = this.vy = 0;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + U.rand(-0.25, 0.25);
        g.gore(this.x, this.y, Math.cos(a), Math.sin(a), 16, '#8f1f2f');
        g.decal(this.x + Math.cos(a) * U.rand(8, 24), this.y + Math.sin(a) * U.rand(8, 24),
          U.rand(0.45, 0.95), '#4a060c');
      }
      g.gore(this.x, this.y, U.rand(-1, 1), U.rand(-1, 1), 90, '#8f1f2f');
      g.bodyParts(this.x, this.y, ['#8f1f2f', '#2f6fb0', '#d9a441'], 16, 1.35);
      g.helmet(this.x, this.y, '#22303f');
      g.debris(this.x, this.y, 24);
      g.decal(this.x, this.y, 2.4, '#5c0710');
      g.flash('#ff2a2a', 0.55);
      g.shake(30);
      SND.gore(1.4);
    } else {
      const a = Math.random() * TAU;
      this.vx = Math.cos(a) * 190;
      this.vy = Math.sin(a) * 190;
      g.gore(this.x, this.y, Math.cos(a), Math.sin(a), 46, '#8f1f2f');
      g.decal(this.x, this.y, 1.6, '#5c0710');
      g.debris(this.x, this.y, 12);
    }

    SND.chainStop();
    SND.marineDown();
    g.onPlayerDown();
  }
}
