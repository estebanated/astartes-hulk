'use strict';
/* ==========================================================================
   ui.js — the briefing screens, level select, pause / death / debrief panels
   and the little DOM flourishes (toasts, red damage pulse).

   All menus are plain DOM so they scale with the window; the in-game HUD is
   drawn on the canvas by render.js.

   The panel chrome (brass plate, corner brackets, hazard rail, servo-skull
   crest, data strip) is injected at runtime by dress() rather than written
   into the markup: one place to edit, and the headless harness gets the same
   furniture for free.
   ========================================================================== */

const UI = {

  SAVE_KEY: 'astartes-hulk-save-v1',
  save: { unlocked: 0, best: {}, cleared: {} },

  /* Threat ratings, borrowed from the ordos' own scale. Straight index by
     deck — the deeper the deck, the worse the odds. */
  THREAT: ['SEDITION', 'UPRISING', 'MALICE', 'HERESY', 'DAMNATION'],

  /* Cogitator handshake lines: the machinery of the Imperium is loud and slow
     and says so at length. */
  BOOT: [
    ['COGITATOR HANDSHAKE', 'NOMINAL'],
    ['AUSPEX SWEEP', '5 DECKS · MASS RISING'],
    ['PROTOCOL "DANKTIDE"', 'ENGAGED'],
  ],

  /* Loadings-screen litanies. Original lines in the house register — the
     Imperium has a proverb for everything, most of them about killing. */
  LITANIES: [
    ['Suffer not the xeno to live, nor the thought that it might be spared.', 'Litany of Hatred'],
    ['Hatred is the Emperor\'s greatest gift to humanity.', 'War Doctrine, M.41'],
    ['Speed is the armour of the righteous.', 'Saying of the swift Chapters'],
    ['The bolt is the argument. The chainsword is the rebuttal.', 'Armoury proverb'],
    ['A mind without purpose will walk in dark places.', 'Reclusiam catechism'],
    ['One marine is a knife. A deck is a throat.', 'Kill-Team Sigma, field note'],
    ['We do not retreat. We reload.', 'Apocrypha of the Fury'],
    ['Fear is a dry magazine. Keep it empty.', 'Sergeant to initiate'],
  ],

  /* A winged skull crest: two serrated wings around a skull. At crest size an
     anatomically correct two-headed aquila just reads as a smudge, so this is
     drawn for the silhouette — feathers as hard points, eye sockets punched
     out in paper-black. The geometry lives in U.crest so the in-game HUD bezel
     draws the identical mark. */
  AQUILA: (() => {
    const C = U.crest;
    let s = '<svg viewBox="0 0 160 44" aria-hidden="true">' +
      '<g fill="currentColor">' +
      '<path d="' + C.wings[0] + '"/>' +
      '<path d="' + C.wings[1] + '"/>' +
      '<path d="' + C.skull + '"/>' +
      '</g><g fill="rgba(0,0,0,0.78)">';
    for (let i = 0; i < C.sockets.length; i++) {
      const e = C.sockets[i];
      s += '<ellipse cx="' + e[0] + '" cy="' + e[1] + '" rx="' + e[2] + '" ry="' + e[3] + '"/>';
    }
    s += '<path d="' + C.nose + '"/>';
    for (let i = 0; i < C.teeth.length; i++) {
      s += '<rect x="' + C.teeth[i][0] + '" y="' + C.teeth[i][1] +
        '" width="' + C.toothW + '" height="' + C.toothH + '"/>';
    }
    return s + '</g></svg>';
  })(),

  init(game) {
    this.game = game;
    this.el = {
      overlay: document.getElementById('overlay'),
      kicker: document.getElementById('ovKicker'),
      title: document.getElementById('ovTitle'),
      sub: document.getElementById('ovSub'),
      body: document.getElementById('ovBody'),
      actions: document.getElementById('ovActions'),
      hint: document.getElementById('ovHint'),
      toast: document.getElementById('toast'),
      damage: document.getElementById('damage'),
    };
    this.primary = null;
    this.secondary = null;
    this.selectedLevel = 0;

    this.load();
    this.dress();

    // One delegated listener on the whole overlay, so buttons work wherever
    // they sit — the action row *and* the deck cards in the body.
    this.el.overlay.addEventListener('click', (e) => {
      const card = e.target.closest('.level');
      if (card) { if (!card.disabled) this.selectLevel(+card.getAttribute('data-level')); return; }

      const btn = e.target.closest('button[data-action]');
      if (!btn || btn.disabled) return;
      SND.unlock();
      const act = btn.getAttribute('data-action');
      const arg = btn.getAttribute('data-arg');
      SND.ui(true);
      if (act === 'level') UI.game.startLevel(parseInt(arg, 10));
      else if (act === 'levels') UI.showLevels();
      else if (act === 'title') UI.showTitle();
      else if (act === 'briefing') UI.showBriefing(arg === null ? UI.selectedLevel : parseInt(arg, 10));
      else if (act === 'resume') UI.game.resume();
      else if (act === 'restart') UI.game.restart();
      else if (act === 'next') UI.game.startLevel(parseInt(arg, 10));
      else if (act === 'quit') UI.game.toTitle();
    });

    // Double-clicking a deck deploys straight to it, skipping the briefing.
    this.el.overlay.addEventListener('dblclick', (e) => {
      const card = e.target.closest('.level');
      if (!card || card.disabled) return;
      SND.unlock();
      SND.ui(true);
      UI.game.startLevel(+card.getAttribute('data-level'));
    });
  },

  /**
   * Wrap the panel's content in the gothic furniture: brass plate, chamfered
   * inner shield, scrolling content well, crest and foot strip. Idempotent,
   * and the content nodes keep their ids so show() is unaffected.
   */
  dress() {
    const panel = this.el.overlay.querySelector('.panel');
    if (!panel || panel.dataset.dressed) return;

    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.appendChild(this.el.kicker);
    scroll.appendChild(this.el.title);
    scroll.appendChild(this.el.sub);
    scroll.appendChild(this.el.body);

    const inner = document.createElement('div');
    inner.className = 'inner';
    inner.appendChild(scroll);
    // actions and the hint stay bolted below the scroll well: the way out of
    // a screen should never be hiding under a long briefing
    inner.appendChild(this.el.actions);
    inner.appendChild(this.el.hint);
    inner.insertAdjacentHTML('beforeend',
      '<div class="footbar" aria-hidden="true">' +
        '<span class="haz"></span>' +
        '<span class="ser">+ Adeptus Astartes + Sigismund\'s Fury +</span>' +
        '<span class="haz"></span>' +
      '</div>');

    const plate = document.createElement('div');
    plate.className = 'plate';
    plate.appendChild(inner);

    const crest = document.createElement('div');
    crest.className = 'crest';
    crest.setAttribute('aria-hidden', 'true');
    crest.innerHTML = this.AQUILA;

    while (panel.firstChild) panel.removeChild(panel.firstChild);
    panel.appendChild(plate);
    panel.appendChild(crest);
    panel.dataset.dressed = '1';
    this.el.panel = panel;
  },

  /** Highlight a deck card and remember it as the Enter-to-deploy target. */
  selectLevel(i) {
    if (!this.isUnlocked(i)) return;
    this.selectedLevel = i;
    if (!this.el.body) return;
    const cards = this.el.body.querySelectorAll('.level');
    for (let c = 0; c < cards.length; c++) {
      cards[c].classList.toggle('selected', +cards[c].getAttribute('data-level') === i);
    }
    SND.ui(true);
  },

  /* ------------------------------------------------------------- storage */

  load() {
    try {
      const raw = localStorage.getItem(this.SAVE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        this.save = Object.assign({ unlocked: 0, best: {}, cleared: {} }, d);
      }
    } catch (e) { /* private mode — play without persistence */ }
  },

  store() {
    try { localStorage.setItem(this.SAVE_KEY, JSON.stringify(this.save)); } catch (e) { /* ignore */ }
  },

  recordClear(index, score, time, rank) {
    this.save.cleared[index] = true;
    const cur = this.save.best[index];
    if (!cur) {
      this.save.best[index] = { score, time, rank };
    } else {
      if (score > cur.score) { cur.score = score; cur.rank = rank; }
      if (time < cur.time) cur.time = time;
    }
    if (index + 1 > this.save.unlocked) this.save.unlocked = Math.min(LEVELS.length - 1, index + 1);
    this.store();
  },

  isUnlocked(i) { return i <= this.save.unlocked; },

  /* -------------------------------------------------------------- helpers */

  hide() {
    this.el.overlay.classList.add('hidden');
    this.primary = null;
    this.secondary = null;
    this.padClearFocus();
  },

  isOpen() {
    return !!(this.el && this.el.overlay && !this.el.overlay.classList.contains('hidden'));
  },

  show(opts) {
    this.el.kicker.innerHTML = opts.kicker || '';
    this.el.title.className = opts.titleClass || '';
    this.el.title.innerHTML = opts.title || '';
    this.el.sub.innerHTML = opts.sub || '';
    this.el.body.innerHTML = opts.body || '';
    this.el.actions.innerHTML = opts.actions || '';
    this.el.hint.innerHTML = opts.hint || '';
    this.el.overlay.classList.toggle('title-screen', !!opts.titleScreen);
    this.el.overlay.classList.remove('hidden');
    this.primary = opts.primary || null;
    this.secondary = opts.secondary || null;

    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') this.padResetFocus();
    else this.padClearFocus();

    // retint the plate: default brass, or a screen's own mood
    const panel = this.el.panel;
    if (panel) {
      panel.classList.remove('tone-live', 'tone-dead', 'tone-clear');
      if (opts.tone) panel.classList.add('tone-' + opts.tone);
    }
  },

  toast(msg) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 1400);
  },

  damage() {
    const d = this.el.damage;
    d.classList.add('on');
    clearTimeout(this._dmgT);
    this._dmgT = setTimeout(() => d.classList.remove('on'), 150);
  },

  /** A litany, drawn at random so the loading screen never says the same thing. */
  litanyHTML() {
    const l = this.LITANIES[(Math.random() * this.LITANIES.length) | 0];
    return '<blockquote class="litany"><p>' + l[0] + '</p><cite>' + l[1] + '</cite></blockquote>';
  },

  /** Cogitator handshake readout, typed out line by line. */
  bootHTML() {
    let rows = '';
    for (let i = 0; i < this.BOOT.length; i++) {
      rows += '<div class="boot-line" style="animation-delay:' + (i * 150) + 'ms">' +
              '<span>+++ ' + this.BOOT[i][0] + '</span><b>' + this.BOOT[i][1] + '</b></div>';
    }
    return '<div class="boot">' + rows + '</div>';
  },

  /* ----------------------------------------------------- controller UI */

  padStatusHTML() {
    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') {
      return '<span>USB CONTROLLER</span> ONLINE · LEFT STICK MOVES · RIGHT STICK AIMS · RT FIRES';
    }
    return '<span>KEYBOARD + MOUSE</span> · plug in a controller and press any button to switch';
  },

  bindingRows() {
    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') {
      return '<div><span>Move</span><b>LEFT STICK</b></div>' +
        '<div><span>Aim</span><b>RIGHT STICK</b></div>' +
        '<div><span>Fire / swing</span><b>RT</b></div>' +
        '<div><span>Shove</span><b>LT</b></div>' +
        '<div><span>Combat roll</span><b>A</b></div>' +
        '<div><span>Swap weapon</span><b>Y / LB / RB</b></div>' +
        '<div><span>Bulkhead door</span><b>X</b></div>' +
        '<div><span>Reload / Celeritas Reflex</span><b>R3 / B</b></div>' +
        '<div><span>System</span><b>START · D-PAD · A · B</b></div>';
    }
    return '<div><span>Move</span><b>W A S D</b></div>' +
      '<div><span>Aim</span><b>MOUSE</b></div>' +
      '<div><span>Attack</span><b>LEFT CLICK / J</b></div>' +
      '<div><span>Shove</span><b>RIGHT CLICK / K</b></div>' +
      '<div><span>Combat roll</span><b>SPACE / SHIFT</b></div>' +
      '<div><span>Swap weapon</span><b>1 / 2 / 3 · WHEEL</b></div>' +
      '<div><span>Bulkhead door</span><b>X</b></div>' +
      '<div><span>Reload / Celeritas Reflex</span><b>R / E</b></div>' +
      '<div><span>System</span><b>ESC · M · F</b></div>';
  },

  titleHint(cleared) {
    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') {
      return 'USB controller · D-pad navigate · A select · B back';
    }
    return cleared + ' / ' + LEVELS.length + ' decks sanitised · progress saved locally';
  },

  /** PAD calls this whenever the player swaps between keyboard and pad. */
  onInputMode() {
    if (!this.el || !this.el.overlay) return;
    const status = this.el.body.querySelector('#padStatus');
    if (status) {
      status.innerHTML = this.padStatusHTML();
      status.classList.toggle('on', PAD.mode === 'pad');
    }
    const keys = this.el.body.querySelector('#bindKeys');
    if (keys) keys.innerHTML = this.bindingRows();
    if (this.el.overlay.classList.contains('title-screen')) {
      this.el.hint.innerHTML = this.titleHint(Object.keys(this.save.cleared).length);
    }
    if (PAD.mode === 'pad' && this.isOpen()) this.padResetFocus();
    else this.padClearFocus();
  },

  padFocusables() {
    const out = [];
    if (!this.isOpen()) return out;
    const cards = this.el.body.querySelectorAll('.level');
    for (let i = 0; i < cards.length; i++) if (!cards[i].disabled) out.push(cards[i]);
    const btns = this.el.actions.querySelectorAll('button[data-action]');
    for (let i = 0; i < btns.length; i++) if (!btns[i].disabled) out.push(btns[i]);
    return out;
  },

  padClearFocus() {
    if (this._padEl) this._padEl.classList.remove('pad-focus');
    this._padEl = null;
  },

  padFocus(el) {
    if (this._padEl === el) return;
    this.padClearFocus();
    this._padEl = el || null;
    if (!el) return;
    el.classList.add('pad-focus');
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* old browser */ }
  },

  /** Choose the first sensible target: the selected deck, else the first action. */
  padResetFocus() {
    if (typeof PAD === 'undefined' || PAD.mode !== 'pad' || !this.isOpen()) return;
    if (this._padEl && document.body.contains(this._padEl) && this._padEl.classList.contains('pad-focus')) return;
    const cards = this.el.body.querySelectorAll('.level');
    let el = this.el.body.querySelector('.level.selected');
    for (let i = 0; i < cards.length && !el; i++) if (!cards[i].disabled) el = cards[i];
    if (!el) {
      const btns = this.el.actions.querySelectorAll('button[data-action]');
      for (let i = 0; i < btns.length; i++) if (!btns[i].disabled) { el = btns[i]; break; }
    }
    this.padFocus(el || null);
  },

  /** Geometric d-pad focus: nearest candidate in the pressed direction. */
  padMove(dx, dy) {
    if (!this.isOpen()) return;
    const els = this.padFocusables();
    if (!els.length) return;
    if (!this._padEl || !document.body.contains(this._padEl)) {
      this.padFocus(els[0]);
      return;
    }
    const cur = this._padEl.getBoundingClientRect();
    const cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
    let best = null, bestScore = Infinity;

    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (el === this._padEl) continue;
      const r = el.getBoundingClientRect();
      const vx = r.left + r.width / 2 - cx;
      const vy = r.top + r.height / 2 - cy;
      let primary, perp;
      if (dx < 0) { primary = -vx; perp = Math.abs(vy); }
      else if (dx > 0) { primary = vx; perp = Math.abs(vy); }
      else if (dy < 0) { primary = -vy; perp = Math.abs(vx); }
      else { primary = vy; perp = Math.abs(vx); }
      if (primary < 4) continue;
      const score = primary + perp * 1.9;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best) {
      // Action rows are horizontal. If there is nothing above/below (or left/
      // right) the focused button, let the d-pad step through the row instead
      // of doing nothing.
      const i = els.indexOf(this._padEl);
      const step = (dx > 0 || dy > 0) ? 1 : -1;
      if (i >= 0) best = els[(i + step + els.length) % els.length];
      else best = els[0];
    }
    if (best) this.padFocus(best);
  },

  padConfirm() {
    if (!this.isOpen()) return;
    if (typeof SND !== 'undefined') { SND.unlock(); }

    const el = this._padEl;
    if (el && document.body.contains(el)) {
      // A confirms the focused deck in one press: select it, then open the
      // briefing. (Clicking a card with the mouse still only selects it.)
      if (el.classList.contains('level')) {
        const i = +el.getAttribute('data-level');
        this.selectLevel(i);
        this.showBriefing(i);
        return;
      }
      el.click();
      return;
    }
    if (this.primary) this.primary();
  },

  padBack() {
    if (!this.isOpen()) return;
    if (typeof SND !== 'undefined') SND.ui(false);
    if (this.secondary) { this.secondary(); return; }
    if (this.game && this.game.state === 'paused') this.game.resume();
    else if (this.game && (this.game.state === 'dead' || this.game.state === 'clear')) this.showLevels();
  },

  /* --------------------------------------------------------------- screens */

  showTitle() {
    this.game.setState('menu');
    if (typeof SND !== 'undefined') SND.setMusicScene('title');
    const cleared = Object.keys(this.save.cleared).length;
    this.show({
      kicker: 'Adeptus Astartes · Kill Team Sigma · Boarding Action',
      title: '<span class="wordmark-small">SPACE HULK</span>' +
             '<span class="wordmark-big">PURGE</span>',
      titleClass: 'game-title',
      titleScreen: true,
      sub: 'Five decks. One marine. Nothing gets off this ship.',
      tone: 'clear',
      body:
        '<p>The <strong>Sigismund\'s Fury</strong> has snagged a space hulk adrift in the ' +
        'Ghoul Stars. Genestealer broods hold the decks; you are the only Astartes aboard.</p>' +
        '<p><em>Purge them deck by deck. Keep moving, keep the combo alive.</em></p>' +
        this.bootHTML() +
        '<p class="pad-status' + (PAD.mode === 'pad' ? ' on' : '') + '" id="padStatus">' +
        this.padStatusHTML() + '</p>' +
        '<div class="keys" id="bindKeys">' + this.bindingRows() + '</div>',
      actions:
        '<button class="btn btn-wide" data-action="levels">Board the hulk</button>' +
        '<button class="btn ghost" data-action="level" data-arg="0">Quick purge (deck 1)</button>',
      hint: this.titleHint(cleared),
      primary: () => this.showLevels(),
    });
  },

  showLevels() {
    this.game.setState('menu');
    if (typeof SND !== 'undefined') { SND.hush(false); SND.setMusicScene('title'); }
    // default the selection to the furthest deck the marine has opened
    if (!this.isUnlocked(this.selectedLevel)) this.selectedLevel = this.save.unlocked;
    let cards = '';
    for (let i = 0; i < LEVELS.length; i++) {
      const L = LEVELS[i];
      const unlocked = this.isUnlocked(i);
      const best = this.save.best[i];
      const done = this.save.cleared[i];
      const threat = this.THREAT[i] || 'SEDITION';
      // five pips, one per deck depth — the deeper in, the more of them lit
      const pips = '\u25C6'.repeat(i + 1) + '\u25C7'.repeat(Math.max(0, LEVELS.length - 1 - i));
      const status = unlocked
        ? (best ? 'BEST ' + U.commas(best.score) + ' · ' + U.formatTime(best.time) : 'NOT PURGED')
        : 'SEALED';
      cards +=
        `<button class="level${unlocked ? '' : ' locked'}${done ? ' cleared' : ''}` +
        `${i === this.selectedLevel ? ' selected' : ''}" ` +
        `data-level="${i}" ${unlocked ? '' : 'disabled'}>` +
        (done ? '<span class="seal" aria-hidden="true">PURGED</span>' : '') +
        '<span class="lv-plate"><span class="lv-in">' +
        '<span class="lv-top">' +
        '<span class="n">DECK ' + U.pad(i + 1, 2) + '</span>' +
        '<span class="pips" title="' + threat + '">' + pips + '</span>' +
        '</span>' +
        '<span class="t">' + L.name + '</span>' +
        '<span class="d">' + L.codename + '</span>' +
        '<span class="lv-bot">' +
        '<span class="b">' + status + '</span>' +
        '<span class="tier">' + threat + '</span>' +
        '</span>' +
        '</span></span>' +
        '</button>';
    }
    this.show({
      kicker: 'Boarding action roster',
      title: 'SELECT DECK',
      sub: 'Purge the infestation and the next hatch opens',
      body: '<div class="levels">' + cards + '</div>' + this.litanyHTML(),
      actions:
        '<button class="btn" data-action="briefing">Brief the selected deck</button>' +
        '<button class="btn ghost" data-action="title">Back</button>',
      hint: '',
      primary: () => this.game.startLevel(this.selectedLevel),
      secondary: () => this.showTitle(),
    });
  },

  showBriefing(index) {
    if (typeof SND !== 'undefined') SND.setMusicScene('title');
    const L = LEVELS[index];
    const nestCount = (L.map.join('').match(/N/g) || []).length;
    const xenoCount = (L.map.join('').match(/[gGwrcT]/g) || []).length;
    this.show({
      kicker: 'Deck ' + U.pad(index + 1, 2) + ' · ' + L.codename,
      title: L.name,
      sub: 'Objective: ' + (L.final
        ? 'kill the hive tyrant'
        : (L.objective === 'nests'
          ? 'destroy ' + nestCount + ' spore chimney' + (nestCount === 1 ? '' : 's')
          : 'purge every xeno on the deck')),
      tone: 'live',
      body:
        '<p>' + L.briefing + '</p>' +
        '<div class="keys">' +
        '<div><span>Threat rating</span><b>' + (this.THREAT[index] || 'SEDITION') + '</b></div>' +
        '<div><span>Par time</span><b>' + U.formatTime(L.par) + '</b></div>' +
        '<div><span>Xenos on deck</span><b>' + xenoCount + (nestCount ? ' + broods' : '') + '</b></div>' +
        (L.breach ? '<div><span>Breach pressure</span><b>EVERY ' + L.breach.every + 's</b></div>' : '') +
        '</div>' +
        '<p class="note"><span>Field note</span>' + L.hint + '</p>',
      actions:
        '<button class="btn" data-action="level" data-arg="' + index + '">Insert</button>' +
        '<button class="btn ghost" data-action="levels">Back</button>',
      hint: PAD.mode === 'pad'
        ? 'A inserts · B returns to the deck roster'
        : 'Beating par time is worth a large score bonus',
      primary: () => this.game.startLevel(index),
      secondary: () => this.showLevels(),
    });
  },

  showPause() {
    this.show({
      kicker: 'Suit vox · channel closed',
      title: 'PAUSED',
      sub: this.game.level ? this.game.level.name : '',
      body: '<p>The Emperor does not pause. Neither should you.</p>' +
            this.litanyHTML(),
      actions:
        '<button class="btn" data-action="resume">Resume</button>' +
        '<button class="btn ghost" data-action="restart">Restart deck</button>' +
        '<button class="btn ghost" data-action="levels">Abort to roster</button>',
      hint: PAD.mode === 'pad'
        ? 'START or B resumes · A selects'
        : 'Press ESC to resume · R reloads · E Celeritas Reflex',
      primary: () => this.game.resume(),
    });
  },

  showDead(g) {
    const killed = g.kills;
    this.show({
      kicker: 'Biometrics flatlined',
      title: 'YOU HAVE FAILED<br>THE EMPEROR',
      sub: g.level.name + ' · deck ' + U.pad(g.level.index + 1, 2),
      tone: 'dead',
      body:
        '<p>Ceramite holds. Flesh does not. The brood takes the deck.</p>' +
        '<div class="keys">' +
        '<div><span>Xenos purged</span><b>' + killed + '</b></div>' +
        '<div><span>Time survived</span><b>' + U.formatClock(g.time) + '</b></div>' +
        '<div><span>Best combo</span><b>×' + g.bestCombo + '</b></div>' +
        '<div><span>Score</span><b>' + U.commas(g.score) + '</b></div>' +
        '</div>' +
        '<blockquote class="litany"><p>Only the dead have finished their duty.</p>' +
        '<cite>Reclusiam, on failure</cite></blockquote>',
      actions:
        '<button class="btn" data-action="restart">Retry deck</button>' +
        '<button class="btn ghost" data-action="levels">Roster</button>',
      hint: PAD.mode === 'pad'
        ? 'A retries the deck · B returns to the roster'
        : '',
      primary: () => this.game.restart(),
    });
  },

  showClear(g, stats) {
    this.show({
      kicker: 'Deck sanitised',
      title: 'PURGE COMPLETE',
      sub: g.level.name + ' · ' + stats.rank,
      tone: 'clear',
      body:
        '<p>' + stats.flavour + '</p>' +
        '<div class="keys">' +
        '<div><span>Time</span><b>' + U.formatClock(g.time) + ' / ' + U.formatTime(g.level.par) + '</b></div>' +
        '<div><span>Xenos purged</span><b>' + g.kills + '</b></div>' +
        '<div><span>Best combo</span><b>×' + g.bestCombo + '</b></div>' +
        '<div><span>Chimneys destroyed</span><b>' + g.nestsDestroyed + '</b></div>' +
        '<div><span>Combat score</span><b>' + U.commas(g.score) + '</b></div>' +
        '<div><span>Time bonus</span><b>' + U.commas(stats.timeBonus) + '</b></div>' +
        '<div><span>RANK TOTAL</span><b>' + U.commas(stats.total) + '</b></div>' +
        '</div>',
      actions:
        (stats.next !== null
          ? '<button class="btn" data-action="next" data-arg="' + stats.next + '">Next deck</button>'
          : '') +
        '<button class="btn ghost" data-action="restart">Replay</button>' +
        '<button class="btn ghost" data-action="levels">Roster</button>',
      hint: (stats.next === null ? 'The hulk is silent. Well fought, brother.' : 'Unlocked: ' + LEVELS[stats.next].name) +
        (PAD.mode === 'pad' ? ' · A select · B roster' : ''),
      primary: () => stats.next !== null ? this.game.startLevel(stats.next) : this.game.restart(),
    });
  },

  showVictory(g, stats) {
    this.show({
      kicker: 'Hulk secured',
      title: 'THE HULK IS<br>SILENT',
      sub: 'Every deck sanitised',
      tone: 'clear',
      body:
        '<p>The spore chimneys are cold. The last of the brood has been rendered down ' +
        'and vented to the void. Somewhere far below, the <strong>Sigismund\'s Fury</strong> ' +
        'signals its serfs to begin the burn.</p>' +
        '<p><em>You are the only thing that walked on board and walked off. ' +
        'Report to the Reclusiam for debrief, brother.</em></p>' +
        '<div class="keys">' +
        '<div><span>Final score</span><b>' + U.commas(stats.total) + '</b></div>' +
        '<div><span>Rank</span><b>' + stats.rank + '</b></div>' +
        '</div>' +
        '<blockquote class="litany"><p>And He looked upon the hulk, and saw that it was empty.</p>' +
        '<cite>Apocrypha of the Fury, closing verse</cite></blockquote>',
      actions: '<button class="btn" data-action="levels">Roster</button>',
      hint: PAD.mode === 'pad'
        ? 'A select · B roster · replay any deck for a cleaner time'
        : 'Replay any deck to chase a cleaner time',
      primary: () => this.showLevels(),
    });
  },
};
