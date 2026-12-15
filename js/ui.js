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

  /** Return the Nano Banana 40k crest image when available, else fallback SVG. */
  crestHTML() {
    if (typeof window !== 'undefined' && window.UI_ASSETS && window.UI_ASSETS.crest) {
      return '<img class="crest-img" src="' + window.UI_ASSETS.crest + '" alt="" draggable="false">';
    }
    return this.AQUILA;
  },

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
      callout: document.getElementById('callout'),
      damage: document.getElementById('damage'),
    };
    if (!this.el.callout) {
      const c = document.createElement('div');
      c.id = 'callout';
      c.className = 'callout';
      c.setAttribute('role', 'status');
      c.setAttribute('aria-live', 'polite');
      c.setAttribute('aria-hidden', 'true');
      const host = document.getElementById('stage') || document.body;
      host.appendChild(c);
      this.el.callout = c;
    }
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
      else if (act === 'pad-test') UI.showPadTest(UI.game.state === 'paused' ? 'pause' : 'title');
      else if (act === 'pad-test-back') UI.closePadTest();
      else if (act === 'pad-test-reset') UI.resetPadTest();
      else if (act === 'pad-test-copy') UI.copyPadTestReport();
      else if (act === 'pad-cal-start') UI.startPadCalibration();
      else if (act === 'pad-cal-skip') UI.skipPadCalStep();
      else if (act === 'pad-cal-cancel') UI.cancelPadCalibration();
      else if (act === 'pad-map-save') UI.savePadMappingFile();
      else if (act === 'pad-map-load') UI.loadPadMappingFile();
      else if (act === 'pad-map-reset') UI.resetPadMapping();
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
    crest.innerHTML = this.crestHTML();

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
    this.stopPadTest();
    this.el.overlay.classList.add('hidden');
    this.primary = null;
    this.secondary = null;
    this.padClearFocus();
  },

  isOpen() {
    return !!(this.el && this.el.overlay && !this.el.overlay.classList.contains('hidden'));
  },

  show(opts) {
    this.stopPadTest();
    this.hideCallout();
    this.el.kicker.innerHTML = opts.kicker || '';
    this.el.title.className = opts.titleClass || '';
    this.el.title.innerHTML = opts.title || '';
    this.el.sub.innerHTML = opts.sub || '';
    this.el.body.innerHTML = opts.body || '';
    this.el.actions.innerHTML = opts.actions || '';
    this.el.hint.innerHTML = opts.hint || '';
    this.el.overlay.classList.toggle('title-screen', !!opts.titleScreen);
    this.el.overlay.classList.toggle('pad-test-screen', !!opts.padTestScreen);
    this.el.overlay.classList.remove('hidden');
    this.primary = opts.primary || null;
    this.secondary = opts.secondary || null;

    if (typeof PAD !== 'undefined' && PAD.mode === 'pad' && !opts.padTestScreen) this.padResetFocus();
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

  /**
   * Show a noticeable, self-dismissing tactical callout banner outside the
   * center combat zone (used for key powerups such as the spinning dash).
   */
  showCallout(opts) {
    const c = this.el && this.el.callout;
    if (!c) return;
    const o = opts || {};
    const dur = Math.max(50, o.duration != null ? o.duration : 4600);

    const plate = document.createElement('div');
    plate.className = 'callout-plate';

    const inner = document.createElement('div');
    inner.className = 'callout-inner';

    let lead;
    if (o.image) {
      lead = document.createElement('div');
      lead.className = 'callout-weapon';
      const img = document.createElement('img');
      img.className = 'callout-weapon-img';
      img.src = o.image;
      img.alt = '';
      img.draggable = false;
      lead.appendChild(img);
    } else if (o.icon === 'flak') {
      lead = document.createElement('div');
      lead.className = 'callout-badge callout-badge--static';
      lead.setAttribute('aria-hidden', 'true');
      lead.innerHTML =
        '<svg viewBox="0 0 36 36" fill="none">' +
          '<path d="M9 6 H27 V20 L18 30 L9 20 Z" fill="rgba(121, 216, 255, 0.26)" stroke="#79d8ff" stroke-width="2" stroke-linejoin="round"/>' +
          '<path d="M9 13 H27 M9 19 H27" stroke="#d8f6ff" stroke-width="1.6"/>' +
          '<path d="M18 9 V26" stroke="#d8f6ff" stroke-width="1.3" stroke-opacity="0.7"/>' +
        '</svg>';
    } else {
      lead = document.createElement('div');
      lead.className = 'callout-badge callout-badge--spin';
      lead.setAttribute('aria-hidden', 'true');
      lead.innerHTML =
        '<svg viewBox="0 0 36 36" fill="none">' +
          '<circle cx="18" cy="18" r="14" stroke="currentColor" stroke-width="1.6" stroke-dasharray="16 5 8 5"/>' +
          '<path d="M18 3 L21.5 9.5 L18 8 L14.5 9.5 Z" fill="#ffe6b0"/>' +
          '<path d="M33 18 L26.5 21.5 L28 18 L26.5 14.5 Z" fill="#ffe6b0"/>' +
          '<path d="M18 33 L14.5 26.5 L18 28 L21.5 26.5 Z" fill="#ffe6b0"/>' +
          '<path d="M3 18 L9.5 14.5 L8 18 L9.5 21.5 Z" fill="#ffe6b0"/>' +
          '<circle cx="18" cy="18" r="4.2" fill="#ffe6b0" fill-opacity="0.9"/>' +
        '</svg>';
    }

    const copy = document.createElement('div');
    copy.className = 'callout-copy';

    if (o.kicker) {
      const kicker = document.createElement('div');
      kicker.className = 'callout-kicker';
      kicker.textContent = o.kicker;
      copy.appendChild(kicker);
    }

    const title = document.createElement('div');
    title.className = 'callout-title';
    title.textContent = o.title || '';
    copy.appendChild(title);

    if (Array.isArray(o.parts) || o.key || o.detail) {
      const msg = document.createElement('div');
      msg.className = 'callout-msg';
      if (Array.isArray(o.parts)) {
        for (let i = 0; i < o.parts.length; i++) {
          const part = o.parts[i];
          if (part && typeof part === 'object' && part.key != null) {
            const kbd = document.createElement('kbd');
            kbd.className = 'callout-key';
            kbd.textContent = part.key;
            msg.appendChild(kbd);
          } else if (part != null) {
            const span = document.createElement('span');
            span.textContent = String(part);
            msg.appendChild(span);
          }
        }
      } else if (o.key) {
        const pre = document.createElement('span');
        pre.textContent = 'PRESS';
        const kbd = document.createElement('kbd');
        kbd.className = 'callout-key';
        kbd.textContent = o.key;
        const detail = document.createElement('span');
        detail.className = 'callout-detail';
        detail.textContent = o.detail || '';
        msg.appendChild(pre);
        msg.appendChild(kbd);
        msg.appendChild(detail);
      } else {
        const detail = document.createElement('span');
        detail.className = 'callout-detail';
        detail.textContent = o.detail || '';
        msg.appendChild(detail);
      }
      copy.appendChild(msg);
    }

    inner.appendChild(lead);
    inner.appendChild(copy);

    const bar = document.createElement('div');
    bar.className = 'callout-bar';
    const fill = document.createElement('div');
    fill.className = 'callout-bar-fill';
    bar.appendChild(fill);

    plate.appendChild(inner);
    plate.appendChild(bar);

    c.replaceChildren(plate);
    c.classList.remove('callout--bolter', 'callout--melta', 'callout--flak', 'callout--ammo');
    if (o.tone) c.classList.add('callout--' + o.tone);
    c.style.setProperty('--callout-ms', dur + 'ms');
    c.classList.remove('show');
    void c.offsetWidth;
    c.setAttribute('aria-hidden', 'false');
    c.classList.add('show');

    clearTimeout(this._calloutT);
    this._calloutT = setTimeout(() => this.hideCallout(), dur);
  },

  /** Dismiss the tactical callout immediately and clear its timer. */
  hideCallout() {
    clearTimeout(this._calloutT);
    this._calloutT = null;
    if (this.el && this.el.callout) {
      this.el.callout.classList.remove('show');
      this.el.callout.setAttribute('aria-hidden', 'true');
    }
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
      return '<span>USB CONTROLLER</span> ONLINE · LEFT STICK MOVES · RIGHT STICK AIMS · RT / RB ATTACKS';
    }
    return '<span>KEYBOARD + MOUSE</span> · plug in a controller &amp; press any button, or use Controller Test';
  },

  bindingRows() {
    if (typeof PAD !== 'undefined' && PAD.mode === 'pad') {
      return '<div><span>Move</span><b>LEFT STICK</b></div>' +
        '<div><span>Aim</span><b>RIGHT STICK</b></div>' +
        '<div><span>Attack</span><b>RT / RB</b></div>' +
        '<div><span>Shove</span><b>LT / LB</b></div>' +
        '<div><span>Combat roll</span><b>A</b></div>' +
        '<div><span>Celeritas Reflex</span><b>Y</b></div>' +
        '<div><span>Swap weapon</span><b>B / D-PAD</b></div>' +
        '<div><span>Door / Reload</span><b>X / R3</b></div>' +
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
    if (PAD.mode === 'pad' && this.isOpen() && !this._padTestActive) this.padResetFocus();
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
        '<button class="btn ghost" data-action="level" data-arg="0">Quick purge (deck 1)</button>' +
        '<button class="btn ghost" data-action="pad-test">Controller test</button>',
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

  /* ------------------------------------------------------ controller test */

  _padTestActive: false,
  _padTestRaf: null,
  _padTestState: null,
  _padTestReturn: 'title',
  _onPadTestConnect: null,
  _padCal: null,

  PAD_CAL_STEPS: [
    { key: 'a', prompt: 'PRESS BOTTOM FACE BUTTON (A)' },
    { key: 'b', prompt: 'PRESS RIGHT FACE BUTTON (B)' },
    { key: 'x', prompt: 'PRESS LEFT FACE BUTTON (X)' },
    { key: 'y', prompt: 'PRESS TOP FACE BUTTON (Y)' },
    { key: 'lb', prompt: 'PRESS LEFT BUMPER (LB)' },
    { key: 'lt', prompt: 'PULL LEFT TRIGGER (LT)' },
    { key: 'rb', prompt: 'PRESS RIGHT BUMPER (RB)' },
    { key: 'rt', prompt: 'PULL RIGHT TRIGGER (RT)' },
    { key: 'lsX', kind: 'stick', stick: 'L', wantSign: 1, prompt: 'PUSH LEFT STICK ALL THE WAY RIGHT' },
    { key: 'lsY', kind: 'stick', stick: 'L', wantSign: -1, excludeKey: 'lsX', prompt: 'PUSH LEFT STICK ALL THE WAY UP' },
    { key: 'l3', prompt: 'CLICK LEFT STICK IN (L3)' },
    { key: 'rsX', kind: 'stick', stick: 'R', wantSign: 1, prompt: 'PUSH RIGHT STICK ALL THE WAY RIGHT' },
    { key: 'rsY', kind: 'stick', stick: 'R', wantSign: -1, excludeKey: 'rsX', prompt: 'PUSH RIGHT STICK ALL THE WAY UP' },
    { key: 'r3', prompt: 'CLICK RIGHT STICK IN (R3)' },
    { key: 'dpadUp', prompt: 'PRESS D-PAD UP' },
    { key: 'dpadDown', prompt: 'PRESS D-PAD DOWN' },
    { key: 'dpadLeft', prompt: 'PRESS D-PAD LEFT' },
    { key: 'dpadRight', prompt: 'PRESS D-PAD RIGHT' },
    { key: 'back', prompt: 'PRESS BACK / SELECT / MINUS' },
    { key: 'start', prompt: 'PRESS START / MENU / PLUS' },
    { key: 'home', prompt: 'PRESS HOME / GUIDE BUTTON (OR SKIP)' },
  ],

  padTestActionsHTML(calibrating) {
    if (calibrating) {
      return '<button class="btn ghost" data-action="pad-cal-skip">Skip step</button>' +
        '<button class="btn" data-action="pad-cal-cancel">Cancel calibration</button>';
    }
    return '<button class="btn" data-action="pad-cal-start">Calibrate</button>' +
      '<button class="btn ghost" data-action="pad-map-save">Save file</button>' +
      '<button class="btn ghost" data-action="pad-map-load">Load file</button>' +
      '<button class="btn ghost" data-action="pad-map-reset">Reset default</button>' +
      '<button class="btn ghost" data-action="pad-test-copy">Copy report</button>' +
      '<button class="btn ghost" data-action="pad-test-back">Back</button>';
  },

  padDiagramSVG() {
    return '<svg id="padSvg" viewBox="0 0 600 302" role="img" aria-label="Controller diagnostic diagram">' +
      /* shoulders: LT / RT analog triggers and LB / RB bumpers */
      '<rect class="pad-ctl" data-pad-key="lt" x="96" y="10" width="76" height="22" rx="4"/>' +
      '<rect id="padFillLT" class="pad-fill" x="97" y="31" width="74" height="0" rx="2"/>' +
      '<text class="pad-lbl" x="134" y="21">LT <tspan class="pad-idx" data-pad-idx="lt">B6</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="lb" x="96" y="37" width="114" height="20" rx="5"/>' +
      '<text class="pad-lbl" x="153" y="47">LB <tspan class="pad-idx" data-pad-idx="lb">B4</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="rt" x="428" y="10" width="76" height="22" rx="4"/>' +
      '<rect id="padFillRT" class="pad-fill" x="429" y="31" width="74" height="0" rx="2"/>' +
      '<text class="pad-lbl" x="466" y="21">RT <tspan class="pad-idx" data-pad-idx="rt">B7</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="rb" x="390" y="37" width="114" height="20" rx="5"/>' +
      '<text class="pad-lbl" x="447" y="47">RB <tspan class="pad-idx" data-pad-idx="rb">B5</tspan></text>' +

      /* controller body shell */
      '<path class="pad-shell" d="M 122 64 L 478 64 C 514 64 536 96 544 158 L 554 242 ' +
        'C 558 274 536 290 508 286 C 482 282 464 258 432 248 L 168 248 ' +
        'C 136 258 118 282 92 286 C 64 290 42 274 46 242 L 56 158 C 64 96 86 64 122 64 Z"/>' +

      /* center cluster: BACK / HOME / START */
      '<rect class="pad-ctl" data-pad-key="back" x="246" y="110" width="40" height="16" rx="4"/>' +
      '<text class="pad-lbl sm" x="266" y="118">BK <tspan class="pad-idx" data-pad-idx="back">B8</tspan></text>' +
      '<circle class="pad-ctl" data-pad-key="home" cx="300" cy="118" r="12"/>' +
      '<text class="pad-lbl sm" x="300" y="118"><tspan class="pad-idx" data-pad-idx="home">B16</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="start" x="314" y="110" width="40" height="16" rx="4"/>' +
      '<text class="pad-lbl sm" x="334" y="118">ST <tspan class="pad-idx" data-pad-idx="start">B9</tspan></text>' +

      /* left stick (L3 + lsX/lsY) */
      '<circle id="padSockL" class="pad-socket" cx="160" cy="130" r="34"/>' +
      '<circle class="pad-dz" cx="160" cy="130" r="8"/>' +
      '<line class="pad-cross" x1="126" y1="130" x2="194" y2="130"/>' +
      '<line class="pad-cross" x1="160" y1="96" x2="160" y2="164"/>' +
      '<line id="padVecL" class="pad-vec" x1="160" y1="130" x2="160" y2="130"/>' +
      '<g id="padCalArrowL" class="pad-cal-arrow hidden" transform="translate(160,130)"><path d="M 8 -7 L 28 0 L 8 7 Z"/></g>' +
      '<g id="padStickL" class="pad-stick" data-pad-key="l3" transform="translate(160,130)">' +
        '<circle r="16"/>' +
        '<text class="pad-lbl sm" x="0" y="0">L3 <tspan class="pad-idx" data-pad-idx="l3">B10</tspan></text>' +
      '</g>' +

      /* d-pad */
      '<rect class="pad-hub" x="220" y="190" width="24" height="24"/>' +
      '<rect class="pad-ctl" data-pad-key="dpadUp" x="220" y="166" width="24" height="24" rx="3"/>' +
      '<text class="pad-lbl sm" x="232" y="178">U <tspan class="pad-idx" data-pad-idx="dpadUp">B12</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="dpadDown" x="220" y="214" width="24" height="24" rx="3"/>' +
      '<text class="pad-lbl sm" x="232" y="226">D <tspan class="pad-idx" data-pad-idx="dpadDown">B13</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="dpadLeft" x="196" y="190" width="24" height="24" rx="3"/>' +
      '<text class="pad-lbl sm" x="208" y="202">L <tspan class="pad-idx" data-pad-idx="dpadLeft">B14</tspan></text>' +
      '<rect class="pad-ctl" data-pad-key="dpadRight" x="244" y="190" width="24" height="24" rx="3"/>' +
      '<text class="pad-lbl sm" x="256" y="202">R <tspan class="pad-idx" data-pad-idx="dpadRight">B15</tspan></text>' +

      /* right stick (R3 + rsX/rsY) */
      '<circle id="padSockR" class="pad-socket" cx="368" cy="202" r="34"/>' +
      '<circle class="pad-dz" cx="368" cy="202" r="8"/>' +
      '<line class="pad-cross" x1="334" y1="202" x2="402" y2="202"/>' +
      '<line class="pad-cross" x1="368" y1="168" x2="368" y2="236"/>' +
      '<line id="padVecR" class="pad-vec" x1="368" y1="202" x2="368" y2="202"/>' +
      '<g id="padCalArrowR" class="pad-cal-arrow hidden" transform="translate(368,202)"><path d="M 8 -7 L 28 0 L 8 7 Z"/></g>' +
      '<g id="padStickR" class="pad-stick" data-pad-key="r3" transform="translate(368,202)">' +
        '<circle r="16"/>' +
        '<text class="pad-lbl sm" x="0" y="0">R3 <tspan class="pad-idx" data-pad-idx="r3">B11</tspan></text>' +
      '</g>' +

      /* right face buttons (Y, X, B, A) */
      '<circle class="pad-ctl" data-pad-key="y" cx="440" cy="98" r="14"/>' +
      '<text class="pad-lbl" x="440" y="98">Y <tspan class="pad-idx" data-pad-idx="y">B3</tspan></text>' +
      '<circle class="pad-ctl" data-pad-key="x" cx="408" cy="130" r="14"/>' +
      '<text class="pad-lbl" x="408" y="130">X <tspan class="pad-idx" data-pad-idx="x">B2</tspan></text>' +
      '<circle class="pad-ctl" data-pad-key="b" cx="472" cy="130" r="14"/>' +
      '<text class="pad-lbl" x="472" y="130">B <tspan class="pad-idx" data-pad-idx="b">B1</tspan></text>' +
      '<circle class="pad-ctl" data-pad-key="a" cx="440" cy="162" r="14"/>' +
      '<text class="pad-lbl" x="440" y="162">A <tspan class="pad-idx" data-pad-idx="a">B0</tspan></text>' +

      /* live stick vector readouts */
      '<text id="padReadL" class="pad-read" x="200" y="294">LS A0/A1: 0.00, 0.00</text>' +
      '<text id="padReadR" class="pad-read" x="400" y="294">RS A2/A3: 0.00, 0.00</text>' +
    '</svg>';
  },

  showPadTest(returnTo) {
    this._padTestReturn = returnTo || 'title';
    if (typeof PAD_MAP !== 'undefined' && !PAD_MAP.current) PAD_MAP.init();
    this.show({
      kicker: 'Hardware diagnostic · Web Gamepad API',
      title: 'CONTROLLER TEST',
      sub: 'Connect a controller, test every input, or run Calibrate to persist a custom map',
      tone: 'live',
      padTestScreen: true,
      body:
        '<div class="pad-tester">' +
          '<div class="pad-conn" id="padTestConn">WAITING FOR CONTROLLER · PRESS ANY BUTTON TO CONNECT</div>' +
          '<div class="pad-cal-banner hidden" id="padCalBanner">' +
            '<span class="pad-cal-step" id="padCalStep">STEP 1 / 21</span>' +
            '<b class="pad-cal-prompt" id="padCalPrompt">PRESS BOTTOM FACE BUTTON (A)</b>' +
            '<span class="pad-cal-msg" id="padCalMsg">WAITING FOR INPUT…</span>' +
          '</div>' +
          '<div class="pad-main">' +
            '<div class="pad-svg-wrap">' + this.padDiagramSVG() + '</div>' +
            '<div class="pad-raw-grid">' +
              '<div class="pad-raw-box">' +
                '<div class="pad-raw-hdr"><span>RAW BUTTONS</span><b id="padRawLast">NONE</b></div>' +
                '<div class="pad-raw-btns" id="padRawBtns"><span class="pad-empty">Waiting for input…</span></div>' +
              '</div>' +
              '<div class="pad-raw-box">' +
                '<div class="pad-raw-hdr"><span>RAW AXES (LIVE · [MIN..MAX])</span><b id="padRawAxisCount">0</b></div>' +
                '<div class="pad-raw-axes" id="padRawAxes"><span class="pad-empty">Waiting for input…</span></div>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>',
      actions: this.padTestActionsHTML(false),
      hint: 'Keyboard ESC cancels calibration or returns · mapping persists across sessions',
      secondary: () => this._padCal ? this.cancelPadCalibration() : this.closePadTest(),
    });

    this._padTestActive = true;
    this._padCal = null;
    this._padTestState = {
      index: null,
      id: '',
      mapping: '',
      restAxes: {},
      restButtons: {},
      minAxes: [],
      maxAxes: [],
      lastBtn: null,
      pressedSet: new Set(),
      latestButtons: [],
      latestAxes: [],
    };
    this.syncPadSvgLabels();
    this._onPadTestConnect = (e) => {
      if (!this._padTestActive || !this._padTestState) return;
      if (this._padTestState.index === null && e && e.gamepad) {
        this._padTestState.index = e.gamepad.index;
      }
    };
    window.addEventListener('gamepadconnected', this._onPadTestConnect);
    this.stepPadTest();
    const loop = () => {
      if (!this._padTestActive) return;
      this.stepPadTest();
      this._padTestRaf = requestAnimationFrame(loop);
    };
    this._padTestRaf = requestAnimationFrame(loop);
  },

  stopPadTest() {
    this._padTestActive = false;
    this._padCal = null;
    if (this._padTestRaf !== null) {
      cancelAnimationFrame(this._padTestRaf);
      this._padTestRaf = null;
    }
    if (this._onPadTestConnect) {
      window.removeEventListener('gamepadconnected', this._onPadTestConnect);
      this._onPadTestConnect = null;
    }
  },

  closePadTest() {
    const ret = this._padTestReturn || 'title';
    this.stopPadTest();
    if (ret === 'pause' && this.game && this.game.state === 'paused') this.showPause();
    else this.showTitle();
  },

  syncPadSvgLabels() {
    const svg = this.el && this.el.body ? this.el.body.querySelector('#padSvg') : null;
    const map = typeof PAD_MAP !== 'undefined' ? (PAD_MAP.current || PAD_MAP.defaultMapping()) : null;
    if (!svg || !map) return;
    const badges = svg.querySelectorAll('[data-pad-idx]');
    for (let i = 0; i < badges.length; i++) {
      const key = badges[i].getAttribute('data-pad-idx');
      badges[i].textContent = PAD_MAP.formatBinding(map.buttons[key]);
    }
    const lRead = svg.querySelector('#padReadL');
    const rRead = svg.querySelector('#padReadR');
    if (lRead) lRead.textContent = 'LS ' + PAD_MAP.formatAxisPair(map.axes.lsX, map.axes.lsY) + ': 0.00, 0.00';
    if (rRead) rRead.textContent = 'RS ' + PAD_MAP.formatAxisPair(map.axes.rsX, map.axes.rsY) + ': 0.00, 0.00';
  },

  resetPadTest() {
    if (!this._padTestActive) return;
    this._padCal = null;
    this.el.actions.innerHTML = this.padTestActionsHTML(false);
    this._padTestState = {
      index: null,
      id: '',
      mapping: '',
      restAxes: {},
      restButtons: {},
      minAxes: [],
      maxAxes: [],
      lastBtn: null,
      pressedSet: new Set(),
      latestButtons: [],
      latestAxes: [],
    };
    const conn = this.el.body.querySelector('#padTestConn');
    if (conn) {
      conn.classList.remove('on');
      conn.textContent = 'WAITING FOR CONTROLLER · PRESS ANY BUTTON TO CONNECT';
    }
    const btns = this.el.body.querySelector('#padRawBtns');
    if (btns) btns.innerHTML = '<span class="pad-empty">Waiting for input…</span>';
    const axes = this.el.body.querySelector('#padRawAxes');
    if (axes) axes.innerHTML = '<span class="pad-empty">Waiting for input…</span>';
    const last = this.el.body.querySelector('#padRawLast');
    if (last) last.textContent = 'NONE';
    const ac = this.el.body.querySelector('#padRawAxisCount');
    if (ac) ac.textContent = '0';
    this.clearPadSvgVisuals();
    this.updatePadCalUI();
    this.syncPadSvgLabels();
    this.stepPadTest();
  },

  clearPadSvgVisuals() {
    const svg = this.el.body.querySelector('#padSvg');
    if (!svg) return;
    const ctls = svg.querySelectorAll('[data-pad-key]');
    for (let i = 0; i < ctls.length; i++) ctls[i].classList.remove('active');
    const setFill = (id) => {
      const r = svg.querySelector('#' + id);
      if (!r) return;
      r.setAttribute('y', '31');
      r.setAttribute('height', '0');
    };
    setFill('padFillLT');
    setFill('padFillRT');
    const lStick = svg.querySelector('#padStickL');
    const rStick = svg.querySelector('#padStickR');
    if (lStick) lStick.setAttribute('transform', 'translate(160,130)');
    if (rStick) rStick.setAttribute('transform', 'translate(368,202)');
    const lVec = svg.querySelector('#padVecL');
    const rVec = svg.querySelector('#padVecR');
    if (lVec) { lVec.setAttribute('x2', '160'); lVec.setAttribute('y2', '130'); lVec.classList.remove('active'); }
    if (rVec) { rVec.setAttribute('x2', '368'); rVec.setAttribute('y2', '202'); rVec.classList.remove('active'); }
    this.syncPadSvgLabels();
  },

  stepPadTest() {
    if (!this._padTestActive || !this._padTestState) return;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    let list;
    try { list = navigator.getGamepads(); } catch (e) { return; }
    const st = this._padTestState;

    if (st.index === null) {
      let seenPad = null;
      for (let i = 0; i < list.length; i++) {
        const gp = list[i];
        if (!gp || !gp.connected) continue;
        if (!seenPad) seenPad = gp;
        if (!st.restAxes[gp.index]) st.restAxes[gp.index] = (gp.axes || []).map((v) => v || 0);
        if (!st.restButtons[gp.index]) st.restButtons[gp.index] = PAD_MAP.snapshotRestButtons(gp);
        const rest = st.restAxes[gp.index];
        const restB = st.restButtons[gp.index];
        const anyBtn = (gp.buttons || []).some((b, bi) => PAD_MAP.isButtonActive(b, restB[bi], 0.22));
        const anyAxis = (gp.axes || []).some((v, ai) => Math.abs((v || 0) - (rest[ai] || 0)) > 0.35);
        if (anyBtn || anyAxis) {
          st.index = gp.index;
          if (this._padCal) {
            this._padCal.waitRelease = true;
            this._padCal.settleAt = 0;
          }
          break;
        }
      }
      if (st.index === null) {
        const conn = this.el.body.querySelector('#padTestConn');
        if (conn) {
          conn.classList.remove('on');
          conn.textContent = seenPad
            ? 'CONTROLLER DETECTED (' + (seenPad.id || 'USB PAD') + ') · PRESS ANY BUTTON TO CONNECT'
            : 'WAITING FOR CONTROLLER · PRESS ANY BUTTON TO CONNECT';
        }
        if (this._padCal) this.updatePadCalUI();
        return;
      }
    }

    const gp = list[st.index];
    if (!gp || !gp.connected) {
      st.index = null;
      st.minAxes = [];
      st.maxAxes = [];
      this.clearPadSvgVisuals();
      const conn = this.el.body.querySelector('#padTestConn');
      if (conn) {
        conn.classList.remove('on');
        conn.textContent = 'CONTROLLER DISCONNECTED · PRESS ANY BUTTON TO RECONNECT';
      }
      if (this._padCal) this.updatePadCalUI();
      return;
    }

    st.id = gp.id || ('Gamepad #' + gp.index);
    st.mapping = gp.mapping || 'raw';
    const axes = gp.axes || [];
    if (st.minAxes.length !== axes.length) {
      st.minAxes = axes.map((v) => +(v || 0).toFixed(2));
      st.maxAxes = axes.map((v) => +(v || 0).toFixed(2));
    } else {
      for (let i = 0; i < axes.length; i++) {
        const v = +(axes[i] || 0).toFixed(2);
        if (v < st.minAxes[i]) st.minAxes[i] = v;
        if (v > st.maxAxes[i]) st.maxAxes[i] = v;
      }
    }
    if (!st.restAxes[gp.index]) st.restAxes[gp.index] = axes.map((v) => v || 0);
    if (!st.restButtons[gp.index]) st.restButtons[gp.index] = PAD_MAP.snapshotRestButtons(gp);

    if (this._padCal) {
      this.pollPadCalibration(gp);
    } else {
      this.updatePadTestVisuals(gp);
    }
  },

  startPadCalibration() {
    if (!this._padTestActive || !this._padTestState) return;
    const st = this._padTestState;
    const cal = {
      step: 0,
      waitRelease: false,
      settleAt: 0,
      doneKeys: new Set(),
      prevButtons: [],
      draft: {
        version: 1,
        name: (st.id || 'USB Controller') + ' (Calibrated)',
        deviceId: st.id || '',
        savedAt: 0,
        buttons: {},
        axes: {},
      },
    };
    if (st.index !== null && typeof navigator !== 'undefined' && navigator.getGamepads) {
      try {
        const gp = navigator.getGamepads()[st.index];
        if (gp && gp.connected) {
          st.restAxes[gp.index] = (gp.axes || []).map((v) => v || 0);
          const restB = PAD_MAP.snapshotRestButtons(gp);
          st.restButtons[gp.index] = restB;
          const anyBtn = (gp.buttons || []).some((b, bi) => PAD_MAP.isButtonActive(b, restB[bi], 0.22));
          cal.waitRelease = anyBtn;
          cal.prevButtons = (gp.buttons || []).map((b, bi) =>
            !PAD_MAP.isMidRestButton(restB[bi]) && !!(b && (b.pressed || b.value > 0.35)));
        }
      } catch (e) { /* ignore */ }
    }
    this._padCal = cal;
    this.el.actions.innerHTML = this.padTestActionsHTML(true);
    this.clearPadSvgVisuals();
    this.updatePadCalUI();
  },

  cancelPadCalibration() {
    if (!this._padCal) return;
    this._padCal = null;
    this.el.actions.innerHTML = this.padTestActionsHTML(false);
    this.updatePadCalUI();
    this.syncPadSvgLabels();
    this.toast('CALIBRATION CANCELLED');
  },

  skipPadCalStep() {
    const cal = this._padCal;
    if (!cal) return;
    const spec = this.PAD_CAL_STEPS[cal.step];
    if (spec) {
      if (spec.kind === 'stick') cal.draft.axes[spec.key] = null;
      else cal.draft.buttons[spec.key] = null;
      cal.doneKeys.add(spec.key);
    }
    cal.step++;
    cal.waitRelease = false;
    cal.settleAt = 0;
    if (cal.step >= this.PAD_CAL_STEPS.length) {
      const st = this._padTestState;
      let gp = null;
      try {
        if (st && st.index !== null) gp = navigator.getGamepads()[st.index];
      } catch (e) { /* ignore */ }
      this.finishPadCalibration(gp);
    } else {
      this.updatePadCalUI();
    }
  },

  finishPadCalibration(gp) {
    const cal = this._padCal;
    const st = this._padTestState;
    if (!cal) return;
    if (st && st.id) {
      cal.draft.deviceId = st.id;
      cal.draft.name = st.id + ' (Calibrated)';
    }
    PAD_MAP.save(cal.draft);
    this._padCal = null;
    this.el.actions.innerHTML = this.padTestActionsHTML(false);
    this.updatePadCalUI();
    this.syncPadSvgLabels();
    if (gp && gp.connected) this.updatePadTestVisuals(gp);
    this.toast('CALIBRATION SAVED · USE SAVE FILE TO EXPORT pad-mapping.js');
  },

  updatePadCalUI() {
    if (!this.el || !this.el.body) return;
    const banner = this.el.body.querySelector('#padCalBanner');
    const stepEl = this.el.body.querySelector('#padCalStep');
    const promptEl = this.el.body.querySelector('#padCalPrompt');
    const msgEl = this.el.body.querySelector('#padCalMsg');
    const svg = this.el.body.querySelector('#padSvg');
    const cal = this._padCal;
    const st = this._padTestState;

    if (!cal) {
      if (banner) banner.classList.add('hidden');
      if (svg) {
        const cls = svg.querySelectorAll('.cal-target, .cal-done');
        for (let i = 0; i < cls.length; i++) cls[i].classList.remove('cal-target', 'cal-done');
        const arrL = svg.querySelector('#padCalArrowL');
        const arrR = svg.querySelector('#padCalArrowR');
        if (arrL) arrL.classList.add('hidden');
        if (arrR) arrR.classList.add('hidden');
      }
      return;
    }

    const spec = this.PAD_CAL_STEPS[Math.min(cal.step, this.PAD_CAL_STEPS.length - 1)];
    if (banner) banner.classList.remove('hidden');
    if (stepEl) stepEl.textContent = 'STEP ' + (cal.step + 1) + ' / ' + this.PAD_CAL_STEPS.length;
    if (promptEl) promptEl.textContent = spec.prompt;
    if (msgEl) {
      if (st && st.index === null) msgEl.textContent = 'PRESS ANY CONTROLLER BUTTON TO CONNECT FIRST';
      else if (cal.waitRelease) msgEl.textContent = 'RELEASE ALL CONTROLS TO NEUTRAL…';
      else msgEl.textContent = 'WAITING FOR INPUT…';
    }

    if (svg) {
      const ctls = svg.querySelectorAll('[data-pad-key]');
      for (let i = 0; i < ctls.length; i++) {
        const k = ctls[i].getAttribute('data-pad-key');
        ctls[i].classList.toggle('cal-target', spec.kind !== 'stick' && spec.key === k);
        ctls[i].classList.toggle('cal-done', cal.doneKeys.has(k) && spec.key !== k);
      }
      const sockL = svg.querySelector('#padSockL');
      const sockR = svg.querySelector('#padSockR');
      const arrL = svg.querySelector('#padCalArrowL');
      const arrR = svg.querySelector('#padCalArrowR');
      const onL = spec.kind === 'stick' && spec.stick === 'L';
      const onR = spec.kind === 'stick' && spec.stick === 'R';
      if (sockL) {
        sockL.classList.toggle('cal-target', onL);
        sockL.classList.toggle('cal-done', !onL && cal.doneKeys.has('lsX') && cal.doneKeys.has('lsY'));
      }
      if (sockR) {
        sockR.classList.toggle('cal-target', onR);
        sockR.classList.toggle('cal-done', !onR && cal.doneKeys.has('rsX') && cal.doneKeys.has('rsY'));
      }
      if (arrL) {
        arrL.classList.toggle('hidden', !onL);
        if (onL) arrL.setAttribute('transform', spec.key === 'lsY' ? 'translate(160,130) rotate(-90)' : 'translate(160,130)');
      }
      if (arrR) {
        arrR.classList.toggle('hidden', !onR);
        if (onR) arrR.setAttribute('transform', spec.key === 'rsY' ? 'translate(368,202) rotate(-90)' : 'translate(368,202)');
      }
    }
  },

  pollPadCalibration(gp) {
    const cal = this._padCal;
    const st = this._padTestState;
    if (!cal || !st) return;

    this.updatePadRawPanels(gp);
    const conn = this.el.body.querySelector('#padTestConn');
    if (conn) {
      conn.classList.add('on');
      conn.textContent = 'CALIBRATING · ' + st.id + ' · ' + (gp.buttons ? gp.buttons.length : 0) +
        ' BTNS · ' + (gp.axes ? gp.axes.length : 0) + ' AXES';
    }

    const buttons = gp.buttons || [];
    const axes = gp.axes || [];
    const rest = st.restAxes[gp.index] || [];
    const restB = st.restButtons[gp.index] || [];
    const curBtnDown = buttons.map((b, bi) =>
      !PAD_MAP.isMidRestButton(restB[bi]) && !!(b && (b.pressed || b.value > 0.35)));
    const anyBtn = buttons.some((b, bi) => PAD_MAP.isButtonActive(b, restB[bi], 0.14));
    const anyAxis = axes.some((v, ai) => {
      const r = rest[ai] || 0;
      const val = v || 0;
      if (Math.abs(r) > 1.1) return Math.abs(val) <= 1.05;
      return Math.abs(val - r) > 0.25;
    });

    if (cal.waitRelease) {
      const settled = typeof window !== 'undefined' && window.__SMOKE__
        ? true
        : performance.now() >= cal.settleAt;
      if (!anyBtn && !anyAxis && settled) {
        cal.waitRelease = false;
      }
      cal.prevButtons = curBtnDown;
      this.updatePadCalUI();
      return;
    }

    const spec = this.PAD_CAL_STEPS[cal.step];
    if (!spec) {
      this.finishPadCalibration(gp);
      return;
    }

    let captured = false;
    if (spec.kind === 'stick') {
      const exclSpec = spec.excludeKey ? cal.draft.axes[spec.excludeKey] : null;
      const detected = PAD_MAP.detectStickAxis(gp, rest, restB, exclSpec, spec.wantSign);
      if (detected) {
        cal.draft.axes[spec.key] = detected;
        captured = true;
      }
    } else {
      const detected = PAD_MAP.detectControlInput(gp, rest, cal.prevButtons, restB);
      if (detected) {
        cal.draft.buttons[spec.key] = detected;
        captured = true;
      }
    }
    cal.prevButtons = curBtnDown;

    if (captured) {
      cal.doneKeys.add(spec.key);
      if (typeof SND !== 'undefined' && SND.ui) SND.ui(true);
      cal.step++;
      if (cal.step >= this.PAD_CAL_STEPS.length) {
        this.finishPadCalibration(gp);
        return;
      }
      cal.waitRelease = true;
      cal.settleAt = (typeof window !== 'undefined' && window.__SMOKE__) ? 0 : performance.now() + 140;
    }
    this.updatePadCalUI();
  },

  updatePadTestVisuals(gp) {
    const st = this._padTestState;
    const buttons = gp.buttons || [];
    const axes = gp.axes || [];
    const map = typeof PAD_MAP !== 'undefined' ? (PAD_MAP.current || PAD_MAP.defaultMapping()) : null;

    const conn = this.el.body.querySelector('#padTestConn');
    if (conn) {
      conn.classList.add('on');
      const srcTag = PAD_MAP.source === 'localStorage' ? 'CALIBRATED (SAVED)' : 'js/pad-mapping.js';
      conn.textContent = 'CONNECTED · ' + st.id + ' · ' + buttons.length + ' BTNS · ' + axes.length +
        ' AXES · MAP: ' + srcTag;
    }

    const svg = this.el.body.querySelector('#padSvg');
    if (svg && map) {
      const ctls = svg.querySelectorAll('[data-pad-key]');
      for (let i = 0; i < ctls.length; i++) {
        const key = ctls[i].getAttribute('data-pad-key');
        const res = PAD_MAP.evalControl(gp, map.buttons[key]);
        ctls[i].classList.toggle('active', res.pressed);
      }
      const updateTrig = (id, binding) => {
        const rect = svg.querySelector('#' + id);
        if (!rect) return;
        const val = PAD_MAP.evalControl(gp, binding).value;
        const h = Math.round(val * 20);
        rect.setAttribute('y', String(31 - h));
        rect.setAttribute('height', String(h));
      };
      updateTrig('padFillLT', map.buttons.lt);
      updateTrig('padFillRT', map.buttons.rt);

      const updateStick = (stickId, vecId, readId, cx, cy, axSpec, aySpec, prefix) => {
        const x = PAD_MAP.evalAxis(gp, axSpec);
        const y = PAD_MAP.evalAxis(gp, aySpec);
        const mag = Math.hypot(x, y);
        const nx = mag > 1 ? x / mag : x;
        const ny = mag > 1 ? y / mag : y;
        const px = +(cx + nx * 22).toFixed(1);
        const py = +(cy + ny * 22).toFixed(1);
        const puck = svg.querySelector('#' + stickId);
        const vec = svg.querySelector('#' + vecId);
        const txt = svg.querySelector('#' + readId);
        if (puck) puck.setAttribute('transform', 'translate(' + px + ',' + py + ')');
        if (vec) {
          vec.setAttribute('x2', String(px));
          vec.setAttribute('y2', String(py));
          vec.classList.toggle('active', mag > 0.12);
        }
        if (txt) {
          const deg = mag > 0.12 ? ' · ' + Math.round(((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360) + '°' : '';
          txt.textContent = prefix + ' ' + PAD_MAP.formatAxisPair(axSpec, aySpec) + ': ' +
            x.toFixed(2) + ', ' + y.toFixed(2) + deg;
        }
      };
      updateStick('padStickL', 'padVecL', 'padReadL', 160, 130, map.axes.lsX, map.axes.lsY, 'LS');
      updateStick('padStickR', 'padVecR', 'padReadR', 368, 202, map.axes.rsX, map.axes.rsY, 'RS');
    }

    this.updatePadRawPanels(gp);
  },

  updatePadRawPanels(gp) {
    const st = this._padTestState;
    const buttons = gp.buttons || [];
    const axes = gp.axes || [];
    const rest = st.restAxes[gp.index] || [];
    const restB = st.restButtons[gp.index] || [];

    const btnWrap = this.el.body.querySelector('#padRawBtns');
    if (btnWrap) {
      if (btnWrap.children.length !== buttons.length || btnWrap.querySelector('.pad-empty')) {
        let html = '';
        for (let i = 0; i < buttons.length; i++) {
          html += '<span class="pad-raw-btn" data-rb="' + i + '">B' + i + '<b>0.0</b></span>';
        }
        btnWrap.innerHTML = html || '<span class="pad-empty">No buttons reported</span>';
      }
      st.latestButtons = [];
      for (let i = 0; i < buttons.length; i++) {
        const b = buttons[i];
        const val = b ? (typeof b.value === 'number' ? b.value : (b.pressed ? 1 : 0)) : 0;
        const on = PAD_MAP.isButtonActive(b, restB[i], 0.14);
        st.latestButtons.push(on ? +val.toFixed(2) : 0);
        if (on) {
          st.lastBtn = 'B' + i + ' (' + val.toFixed(2) + ')';
          st.pressedSet.add(i);
        }
        const chip = btnWrap.children[i];
        if (chip) {
          chip.classList.toggle('active', on);
          chip.classList.toggle('seen', st.pressedSet.has(i));
          const bEl = chip.querySelector('b');
          if (bEl) bEl.textContent = (PAD_MAP.isMidRestButton(restB[i]) && val > 0.01 && val < 0.99)
            ? val.toFixed(2) : (val >= 0.99 ? '1' : val.toFixed(1));
        }
      }
      const last = this.el.body.querySelector('#padRawLast');
      if (last) last.textContent = st.lastBtn || 'NONE';
    }

    const axWrap = this.el.body.querySelector('#padRawAxes');
    if (axWrap) {
      if (axWrap.children.length !== axes.length || axWrap.querySelector('.pad-empty')) {
        let html = '';
        for (let i = 0; i < axes.length; i++) {
          html += '<div class="pad-axis-row" data-ra="' + i + '">' +
            '<span class="pad-ax-n">A' + i + '</span>' +
            '<span class="pad-axis-track"><span class="pad-axis-bar"></span></span>' +
            '<span class="pad-ax-v">0.00</span>' +
            '<span class="pad-ax-rng">[0..0]</span>' +
          '</div>';
        }
        axWrap.innerHTML = html || '<span class="pad-empty">No axes reported</span>';
      }
      const ac = this.el.body.querySelector('#padRawAxisCount');
      if (ac) ac.textContent = String(axes.length);
      st.latestAxes = [];
      for (let i = 0; i < axes.length; i++) {
        const v = U.clamp(axes[i] || 0, -1, 1);
        st.latestAxes.push(+v.toFixed(3));
        const moved = Math.abs(v - (rest[i] || 0)) > 0.12;
        const row = axWrap.children[i];
        if (!row) continue;
        row.classList.toggle('active', moved);
        const bar = row.querySelector('.pad-axis-bar');
        if (bar) {
          if (v >= 0) {
            bar.style.left = '50%';
            bar.style.width = (v * 50).toFixed(1) + '%';
          } else {
            const w = (-v * 50);
            bar.style.left = (50 - w).toFixed(1) + '%';
            bar.style.width = w.toFixed(1) + '%';
          }
        }
        const vEl = row.querySelector('.pad-ax-v');
        if (vEl) vEl.textContent = (v >= 0 ? ' ' : '') + v.toFixed(2);
        const rEl = row.querySelector('.pad-ax-rng');
        if (rEl) rEl.textContent = '[' + st.minAxes[i].toFixed(1) + '..' + st.maxAxes[i].toFixed(1) + ']';
      }
    }
  },

  async savePadMappingFile() {
    if (typeof PAD_MAP === 'undefined') return;
    const text = PAD_MAP.serializeFile(PAD_MAP.current);
    if (typeof window !== 'undefined' && window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: 'pad-mapping.js',
          types: [{ description: 'Controller mapping JS', accept: { 'text/javascript': ['.js'] } }],
        });
        const w = await handle.createWritable();
        await w.write(text);
        await w.close();
        this.toast('SAVED pad-mapping.js TO DISK');
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    try {
      const blob = new Blob([text], { type: 'text/javascript;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pad-mapping.js';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.toast('DOWNLOADED pad-mapping.js — REPLACE js/pad-mapping.js');
    } catch (e) {
      this.toast('SAVE FAILED — USE COPY REPORT');
    }
  },

  loadPadMappingFile() {
    if (typeof document === 'undefined' || typeof PAD_MAP === 'undefined') return;
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.js,.json,text/javascript,application/json';
    inp.addEventListener('change', () => {
      const file = inp.files && inp.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = PAD_MAP.parseFileText(String(reader.result || ''));
        if (!parsed) {
          this.toast('INVALID CONTROLLER MAPPING FILE');
          return;
        }
        PAD_MAP.save(parsed);
        this.syncPadSvgLabels();
        this.stepPadTest();
        this.toast('LOADED CONTROLLER MAPPING');
      };
      reader.readAsText(file);
    });
    inp.click();
  },

  resetPadMapping() {
    if (typeof PAD_MAP === 'undefined') return;
    PAD_MAP.resetToFile();
    this.syncPadSvgLabels();
    this.stepPadTest();
    this.toast('MAPPING RESET TO js/pad-mapping.js');
  },

  copyPadTestReport() {
    const st = this._padTestState;
    if (!st) return;
    const report = JSON.stringify({
      id: st.id || null,
      mapping: st.mapping || null,
      buttonsCount: st.latestButtons.length,
      axesCount: st.latestAxes.length,
      axes: st.latestAxes,
      minAxes: st.minAxes,
      maxAxes: st.maxAxes,
      pressedButtonsSeen: Array.from(st.pressedSet).sort((a, b) => a - b),
      restButtons: st.index !== null ? (st.restButtons[st.index] || null) : null,
      lastBtn: st.lastBtn,
      savedMapping: typeof PAD_MAP !== 'undefined' ? PAD_MAP.current : null,
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(report).then(
        () => this.toast('CONTROLLER REPORT COPIED'),
        () => this.toast(st.lastBtn ? ('LAST: ' + st.lastBtn) : 'NO CONTROLLER DATA')
      );
    } else {
      this.toast(st.lastBtn ? ('LAST: ' + st.lastBtn) : 'NO CONTROLLER DATA');
    }
  },
};
