'use strict';
/* ==========================================================================
   levels.js — the five boarding actions, stored as ASCII deck plans.

   Legend
     #  hull wall              .  deck plating          ~  vent grating
     +  bulkhead door          P  marine insertion point
     g  termagant              G  hormagaunt            w  tyranid warrior
     r  ripper swarm           c  carnifex              N  spore chimney
     T  hive tyrant (boss)
     S  chainsword (dash spin) B  boltgun               A  bolt magazine
     M  meltagun              m  melta canister        F  flak plate

   Rows are padded to the widest row on load, so index.html never has to know
   the exact dimensions of a deck.
   ========================================================================== */

const T_VOID = 0, T_WALL = 1, T_FLOOR = 2, T_GRATE = 3, T_DOOR = 4, T_NEST = 5;
/* Structural damage. A chipped wall still stops a marine dead; a burnt-out
   one leaves rubble you can walk over. */
const T_WALL_D = 6, T_RUBBLE = 7;

const LEVELS = [

  /* ==================================================== 1 · DOCKING SPINE */
  {
    name: 'DOCKING SPINE',
    codename: 'OPERATION: WET DECK',
    objective: 'purge',
    par: 70,
    breach: null,
    briefing:
      'The strike cruiser <strong>Sigismund\'s Fury</strong> has snagged a space hulk ' +
      'drifting out of the Ghoul Stars. Boarding torpedo away. ' +
      'You are the only Astartes on the deck and the genestealer brood has already ' +
      'eaten the ratings.<br><br>' +
      '<em>Purge the infestation. The Emperor watches.</em>',
    hint: 'Chainsword equipped. Get close. Do not stop moving.',
    map: [
      '########################################',
      '#...........###.........###............#',
      '#...........###.....g...###...g........#',
      '#..P..g.....###.........###............#',
      '#...........###.........###............#',
      '#...........###.......g.###.........g..#',
      '#...........###.........###............#',
      '######.############.############.#######',
      '######+############+############+#######',
      '#..........g...........................#',
      '#..g..............g....................#',
      '########+###################+###########',
      '########.###################.###########',
      '###..............####................###',
      '###......g.......####...g............###',
      '###..................................###',
      '###......S.......####............F...###',
      '###............g.####......g......g..###',
      '###..g...........####................###',
      '###..............####................###',
      '########################################',
    ],
  },

  /* =================================================== 2 · GUNNERY DECK */
  {
    name: 'GUNNERY DECK',
    codename: 'OPERATION: COLD IRON',
    objective: 'nests',
    par: 110,
    breach: { every: 13, count: 2, cap: 26 },
    briefing:
      'The hulk\'s dorsal gunnery deck is a cathedral of rusted macro-cannons. ' +
      'Spore chimneys have taken root along the ammunition galleries and are ' +
      'pumping fresh broods into the ship.<br><br>' +
      '<em>Burn the chimneys. Everything that crawls out of them dies too.</em>',
    hint: 'Spore chimneys are the source. Kill them and the tide stops.',
    map: [
      '############################################',
      '#............####..........###.............#',
      '#............####........g.###......w...F..#',
      '#..P.........####..........###.............#',
      '#............####....N.....###.............#',
      '#..........g.####..........###...g.....G...#',
      '#............####.....r....###.............#',
      '#............####..........###.............#',
      '######.###############.#############.#######',
      '######+###############+#############+#######',
      '#...........g.......g......................#',
      '##########+######################+##########',
      '##....................##...................#',
      '##......g.............##...................#',
      '##...g................##......g............#',
      '##....................##..............N....#',
      '##.............g......##..........g........#',
      '##................A...##......B............#',
      '##....................##.............G.....#',
      '######+##############################+######',
      '#..........................................#',
      '######.##############################.######',
      '####........N.......####...G.....g.......###',
      '####..S.............####....G.....G...g..###',
      '####..g.....r...g...####..G.............g###',
      '####....F...........####........G..F.....###',
      '####................####.........r..G....###',
      '############################################',
    ],
  },

  /* ============================================== 3 · REACTOR CATACOMBS */
  {
    name: 'REACTOR CATACOMBS',
    codename: 'OPERATION: LITANY OF HATE',
    objective: 'nests',
    par: 150,
    breach: { every: 14, count: 2, cap: 26 },
    briefing:
      'Beneath the gunnery deck the plasma spines of the hulk still breathe. ' +
      'The catacombs are hot, wet and crawling. Synapse creatures have taken ' +
      'the junction chambers — warriors, three of them at least.<br><br>' +
      '<em>Warriors are armoured. Two bites of the chainsword. Or one bolter round.</em>',
    hint: 'Warriors shoot. Close the distance or shoot first. A meltagun is cached below.',
    map: [
      '################################################',
      '################################################',
      '##~~~~~~~~~~~~~~################~~~~~~~~~~~~~~##',
      '##~P~~~~~~~~~~~~################~~~~~~~~~~~F~~##',
      '##~~~~~~~g~~~g~~################~~~g~~~~~~~~~~##',
      '##~~~~N~~~~~~~~~~~~~G~~+~~~~G~~~~~~F~~~~~~~~~~##',
      '##~~~~~~~~~~~~~~#######~########~~~~~~~~~~~~~~##',
      '##~~~~~~~~r~~~~~#######~########~~~~~~~~~~g~N~##',
      '##~~w~~~~~~~~~~~#######~########~~G~~~~~~~~~~~##',
      '##~~~~~~~~~~~~~~#######~########~~~~~~r~~~~~~~##',
      '########~##############~###############~########',
      '########~########~~~~~~~~~~~~~~########~########',
      '########~########~~~~~~~g~~r~~~########~########',
      '########~########~~~g~~~~~~~~~~########~########',
      '########+########~~~~~~~~~~~~~~########+########',
      '########~########~~~~~~~N~~~~~~########~########',
      '########~########~~~~w~~~~~~~~~########~########',
      '########g########~~~~~~~~~~~~~~########g########',
      '########~########~~~~~~~~~~~g~~########~########',
      '########~########~~~~~~~g~~~~~~########~########',
      '##~~~~~~~~~~~~~~#~~~~~~~~~~~~~~#~~~~~~~~~~~~~~##',
      '##~~~~~~g~~~~~~~#######~########~~~~~~~~~~~~~~##',
      '##~~~~~~~~~~~~~~#######~########~~~~B~~r~~~w~~##',
      '##~~~~~~~r~~~G~~#######~########~~~~~~~g~~~~~~##',
      '##~~~~~~~~~~~~~~~~~~G~~+~~~~G~~~~~~~~~~~~~~~~~##',
      '##~~~g~~A~~~M~~~################~~~~~~~~~~N~~~##',
      '##~~~~~~~~~~~g~~################~~~~~~~~~~~~g~##',
      '##~~~~~~~~~~~~~~################~~~~~~~~~~~~~~##',
      '################################################',
    ],
  },

  /* ================================================ 4 · SPECIMEN VAULT */
  {
    name: 'SPECIMEN VAULT',
    codename: 'OPERATION: STERILISE',
    objective: 'nests',
    par: 190,
    breach: { every: 12, count: 3, cap: 30 },
    briefing:
      'This is where the hulk\'s original crew kept their prizes. ' +
      'Nine hundred stasis crypts. All of them open. The vault floor is ' +
      'waist-deep in brood matter and the rippers are everywhere.<br><br>' +
      '<em>A meltagun is racked in the entry vault. The specimen bulkheads are thin — burn your own doors.</em>',
    hint: 'The melta burns through bulkheads. Cut a shortcut or cook a nest — charges are finite.',
    map: [
      '######################################################',
      '#.....r..........................##..................#',
      '#...............r................##...r..............#',
      '#..P........G....................##...........G......#',
      '#................................##..................#',
      '#..................G....g.....M..##..................#',
      '#.....g.........................................g....#',
      '#....................................................#',
      '#.......................................r............#',
      '########+#################+#################+#########',
      '#....................................................#',
      '##...............##................##...............##',
      '##..........r....##...r............##...r...........##',
      '##...............######...B........##...............##',
      '##.......N.......##.w......N.......##.......N.......##',
      '##......g........##................##...............##',
      '##............r..##.............r..##...........r...##',
      '##..........w....##................##....G..........##',
      '########.#################.#################.#########',
      '#.........................m..........................#',
      '########+#################+#################+#########',
      '##...............##................##...............##',
      '##...........c...##................##.....##.....N..##',
      '##...rS..........##................##.....##........##',
      '##...A...........##.G......N....wr.##...G...F.......##',
      '##........g......##................##...............##',
      '##..........w....##................##...............##',
      '##...............##................##...............##',
      '######################################################',
    ],
  },

  /* ================================================= 5 · INFECTED BRIDGE */
  {
    name: 'INFECTED BRIDGE',
    codename: 'OPERATION: EXTERMINATUS',
    objective: 'nests',
    final: true,
    par: 250,
    breach: { every: 10, count: 3, cap: 34 },
    briefing:
      'The heart of the hulk. A spore chimney has breached the hull and rooted ' +
      'through six decks. At its base something enormous is awake — a carnifex, ' +
      'full grown, and it has heard you coming.<br><br>' +
      '<em>Everything you have learned on this ship is required now, brother.</em>',
    hint: 'Melta and a spare plate in the chamber before the heart. Put down the hive tyrant.',
    map: [
      '##############################################################',
      '#............................................................#',
      '#............................................................#',
      '#..P....................g.............g..................S...#',
      '#............................................................#',
      '#.....g.............A.....................F...........g......#',
      '#............................................................#',
      '##########+###################+###################+###########',
      '#............................................................#',
      '#............................................................#',
      '#.....................g...............................g......#',
      '#.......N...........................................N........#',
      '#...........w.................B.................w............#',
      '#.....g.................................g....................#',
      '#............................................................#',
      '##########+###################+###################+###########',
      '#............................................................#',
      '#............................................................#',
      '#...................G........................................#',
      '#.............................c..............................#',
      '#.......N...........................................N........#',
      '#...........w.............................G.....w...F........#',
      '#.................................................M..........#',
      '##########+###################+###################+###########',
      '#............................................................#',
      '#...........................................A................#',
      '#.................g.................g........................#',
      '#.......G...........T.........N..............................#',
      '#.........................g..........A......g.......G........#',
      '#....................................................A.......#',
      '#............................................................#',
      '##############################################################',
    ],
  },
];

/* ==========================================================================
   Parsing
   ========================================================================== */

const CHAR_TILE = {
  '#': T_WALL,
  '.': T_FLOOR,
  '~': T_GRATE,
  '+': T_DOOR,
  ' ': T_VOID,
};

const CHAR_SPAWN = {
  g: 'gaunt', G: 'hormagaunt', w: 'warrior', r: 'ripper', c: 'carnifex', T: 'tyrant',
};

const CHAR_PICKUP = {
  S: 'sword', B: 'bolter', M: 'melta', m: 'meltaAmmo', A: 'ammo', F: 'flak',
};

const Levels = {

  count: LEVELS.length,
  data: LEVELS,

  /** Build a playable deck from LEVELS[index]. */
  build(index) {
    const def = LEVELS[U.clamp(index, 0, LEVELS.length - 1)];
    const rows = def.map;
    const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const h = rows.length;
    const baseFloor = rows.some((r) => r.includes('~')) && !rows.some((r) => r.includes('.')) ? T_GRATE : T_FLOOR;

    const tiles = new Uint8Array(w * h);
    const spawns = [];
    const pickups = [];
    const nests = [];
    const doors = [];
    let playerStart = { x: (w * TILE) / 2, y: (h * TILE) / 2 };

    for (let ty = 0; ty < h; ty++) {
      const row = rows[ty];
      for (let tx = 0; tx < w; tx++) {
        const ch = tx < row.length ? row[tx] : '#';
        const i = ty * w + tx;
        const cx = tx * TILE + TILE / 2;
        const cy = ty * TILE + TILE / 2;

        if (ch in CHAR_TILE) {
          tiles[i] = CHAR_TILE[ch];
        } else if (ch === 'P') {
          tiles[i] = baseFloor;
          playerStart = { x: cx, y: cy };
        } else if (ch in CHAR_SPAWN) {
          tiles[i] = baseFloor;
          spawns.push({ type: CHAR_SPAWN[ch], x: cx, y: cy });
        } else if (ch in CHAR_PICKUP) {
          tiles[i] = baseFloor;
          pickups.push(new Pickup(CHAR_PICKUP[ch], cx, cy));
        } else if (ch === 'N') {
          tiles[i] = T_NEST;
          nests.push(new Nest(cx, cy, index));
        } else {
          tiles[i] = T_VOID;
        }
      }
    }

    // Doors are created after the grid so they can read their neighbours.
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        if (tiles[ty * w + tx] !== T_DOOR) continue;
        // Horizontal bulkhead ('h') spans a vertical corridor (walls on left/right);
        // vertical bulkhead ('v') spans a horizontal corridor (open left/right).
        const ewOpen = tx > 0 && tx < w - 1 && tiles[ty * w + tx - 1] !== T_WALL && tiles[ty * w + tx + 1] !== T_WALL;
        doors.push(new Door(tx, ty, ewOpen ? 'v' : 'h'));
      }
    }

    const vents = this.makeVents(w, h, tiles, playerStart, index, pickups);

    return {
      index,
      name: def.name,
      codename: def.codename,
      objective: def.objective,
      final: def.final,
      briefing: def.briefing,
      hint: def.hint,
      par: def.par,
      breach: def.breach,
      w, h, tiles, baseFloor,
      spawns, pickups, nests, doors, vents,
      playerStart,
    };
  },

  /**
   * Pick wall vents for a deck. A vent must look down at least five open tiles,
   * so it cannot sit on the long side of a corridor staring across two feet of
   * deck; hall vents land on the end walls where the lane runs the length of
   * the hall. The insertion room is excluded entirely.
   */
  makeVents(w, h, tiles, playerStart, levelIndex, pickups) {
    const open = (t) => t === T_FLOOR || t === T_GRATE || t === T_RUBBLE;
    const stx = U.clamp((playerStart.x / TILE) | 0, 0, w - 1);
    const sty = U.clamp((playerStart.y / TILE) | 0, 0, h - 1);

    // Flood the insertion room. Doors and bulkheads bound it, exactly as they
    // do for the marine, so a vent can never open onto his first room.
    const startRoom = new Uint8Array(w * h);
    const qx = [stx], qy = [sty];
    startRoom[sty * w + stx] = 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let head = 0; head < qx.length; head++) {
      const tx = qx[head], ty = qy[head];
      for (let k = 0; k < 4; k++) {
        const nx = tx + dirs[k][0], ny = ty + dirs[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (startRoom[ni] || !open(tiles[ni])) continue;
        startRoom[ni] = 1;
        qx.push(nx); qy.push(ny);
      }
    }

    const MIN_RUN = 5, MAX_RUN = 10;
    const cands = [];
    for (let ty = 0; ty < h; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = tiles[ty * w + tx];
        if (t !== T_WALL && t !== T_WALL_D) continue;

        // A vent needs a solid wall behind it: exactly one open face. This
        // rejects the long side wall of a corridor (open deck inches away
        // across the aisle) and leaves the end wall as the only hall seat.
        let openCount = 0, touchesStart = false;
        for (let k = 0; k < 4; k++) {
          const nx = tx + dirs[k][0], ny = ty + dirs[k][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (!open(tiles[ny * w + nx])) continue;
          openCount++;
          if (startRoom[ny * w + nx]) touchesStart = true;
        }
        if (openCount !== 1 || touchesStart) continue;

        let best = null;
        for (let k = 0; k < 4; k++) {
          const dx = dirs[k][0], dy = dirs[k][1];
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (!open(tiles[ny * w + nx])) continue;
          let run = 0, cx = nx, cy = ny;
          while (run < MAX_RUN && cx >= 0 && cy >= 0 && cx < w && cy < h &&
                 open(tiles[cy * w + cx])) {
            run++; cx += dx; cy += dy;
          }
          if (run >= MIN_RUN && (!best || run > best.run)) best = { dx, dy, run };
        }
        if (best) cands.push({ tx, ty, dx: best.dx, dy: best.dy, run: best.run });
      }
    }

    const count = levelIndex + 1;
    const vents = [];
    const tryPlace = (gap) => {
      for (let n = 0; n < cands.length * 2 && vents.length < count; n++) {
        const c = cands[(Math.random() * cands.length) | 0];
        const tooClose = vents.some((v) =>
          (v.tx === c.tx && v.ty === c.ty) ||
          Math.hypot(v.tx - c.tx, v.ty - c.ty) < gap);
        if (tooClose) continue;
        vents.push(new Vent(c.tx, c.ty, c.dx, c.dy, c.run));
      }
    };
    tryPlace(6);
    if (vents.length < count) tryPlace(3);
    if (vents.length < count) tryPlace(0);

    // A quarter of the vents have a flak plate racked three tiles out on the
    // deck, directly in the lane. The lane is bounded by doors and bulkheads
    // (MIN_RUN is measured in open deck), so that tile is always in the same
    // room; if it is somehow occupied the vent simply gets no crate.
    const dropTiles = new Set();
    for (let i = 0; i < vents.length; i++) {
      if (Math.random() >= 0.25) continue;
      const v = vents[i];
      const tx = v.tx + v.dx * 3, ty = v.ty + v.dy * 3;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
      const ti = ty * w + tx;
      if (!open(tiles[ti]) || dropTiles.has(ti)) continue;
      const taken = pickups.some((pk) =>
        ((pk.x / TILE) | 0) === tx && ((pk.y / TILE) | 0) === ty);
      if (taken) continue;
      dropTiles.add(ti);
      pickups.push(new Pickup('flak', tx * TILE + TILE / 2, ty * TILE + TILE / 2));
    }

    return vents;
  },
};
