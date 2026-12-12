'use strict';
/* ==========================================================================
   gamepad.js — USB game controllers, via the Gamepad API.

   Keyboard and mouse are the default. A pad that is already attached when the
   page boots takes over immediately. A pad that appears later has to be woken
   with one button press, and that press is spent on the handshake so it can
   never fire a shot or confirm a menu item by accident.

   On the deck the left stick drives the marine and the right stick rotates the
   aim; RT fires/swings and LT shoves. The menus use the d-pad or left stick, A
   to confirm and B to back out. The right stick is matched to the pad's axes
   automatically. Raw-HID pads that do not advertise the standard mapping are
   laid out on the fly: right stick on axes 3/4 (or later pairs), D-pad on 0–3
   or a hat at 9/10, and face buttons on 12–15 in Y/X/B/A order (bottom A = 15).
   While the pad is in charge the guns get a much wider, full-strength aim
   assist — see Player.assistAim / Player.assistMelta.
   ========================================================================== */

const PAD = {

  /* Standard-mapping indices, for reference:
     0 A · 1 B · 2 X · 3 Y · 4 LB · 5 RB · 6 LT · 7 RT
     8 Back · 9 Start · 10 L3 · 11 R3 · 12 up · 13 down · 14 left · 15 right */

  mode: 'kb',            // 'kb' | 'pad'
  connected: false,
  known: false,          // a pad has been seen at least once
  pending: false,        // turned up after boot: spend one press on the handshake
  id: '',

  deadzone: 0.22,        // left stick
  aimDeadzone: 0.30,     // right stick: past this the trigger is held
  menuDeadzone: 0.55,    // left stick on a menu, so drift never moves focus
  trigger: 0.35,         // analog trigger threshold

  game: null,
  gp: null,
  firstPoll: true,
  prevButtons: null,
  aimAngle: 0,
  layout: null,          // detected axis layout for non-standard pads
  _layoutKey: '',
  _axisRest: null,       // axis values at layout time
  _axisMin: null,        // observed range, used to find the right stick
  _axisMax: null,
  _triggerAxes: null,    // axes parked at -1 (analog triggers)
  calibration: null,     // one-time right-stick calibration overlay
  _calEl: null,
  _calChecked: '',
  _calDismissed: '',
  _calFrame: 0,
  _dt: 1 / 60,
  _menuDir: '',
  _menuTimer: 0,

  /* Gameplay snapshot, rebuilt every poll. Game.update reads this verbatim
     while mode === 'pad'. */
  input: {
    moveX: 0, moveY: 0,
    aimAngle: 0, aimMag: 0,
    attack: false, shove: false,
    dash: false, interact: false, reload: false, slowmo: false,
    switchTo: null,
  },

  init(game) {
    this.game = game;
    this.firstPoll = true;
    this.known = false;
    this.pending = false;
    if (typeof window === 'undefined') return;

    window.addEventListener('gamepadconnected', (e) => {
      if (this.known) return;
      this.known = true;
      this.id = e.gamepad.id;
      this.pending = this.mode !== 'pad';
    });

    /* Right-stick calibration panel is parked for now. Right-stick detection
       still runs automatically; F8 recalibration will return with the panel.
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F8') {
        e.preventDefault();
        this.recalibrate();
      }
    });
    */

    window.addEventListener('gamepaddisconnected', () => {
      this.known = false;
      this.pending = false;
      this.connected = false;
      this.gp = null;
      this.prevButtons = null;
      this.layout = null;
      this._layoutKey = '';
      this._axisRest = null;
      this._axisMin = null;
      this._axisMax = null;
      this._triggerAxes = null;
      this._calChecked = '';
      if (this.calibration) {
        this.removeCalibrationUI();
        this.calibration = null;
      }
      this.clearInput();
      if (this.mode === 'pad') this.setMode('kb');
    });
  },

  /* ---------------------------------------------------------------- mode */

  setMode(mode, silent) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.pending = false;
    this.clearInput();
    if (this.game && this.game.player) this.aimAngle = this.game.player.aim;

    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('pad-mode', mode === 'pad');
    }
    if (!silent && typeof UI !== 'undefined' && UI.toast) {
      UI.toast(mode === 'pad' ? 'USB CONTROLLER ONLINE · TWIN-STICK' : 'KEYBOARD + MOUSE');
    }
    if (typeof UI !== 'undefined' && UI.onInputMode) UI.onInputMode();
  },

  /** Any real keyboard or mouse use hands control straight back. */
  noteKeyboard() {
    if (this.mode === 'pad') this.setMode('kb');
  },

  /* ------------------------------------------------- right-stick calibration */

  padKey(gp) {
    return (gp && gp.id) ? gp.id : 'pad-' + ((gp && gp.index) || 0);
  },

  loadSavedRight(key) {
    try {
      const raw = localStorage.getItem('astartes-hulk-pad-right-v1:' + key);
      const p = raw ? JSON.parse(raw) : null;
      if (Array.isArray(p) && p.length === 2 && p[0] >= 2 && p[1] > p[0]) {
        return [p[0], p[1]];
      }
    } catch (e) { /* ignore */ }
    return null;
  },

  saveRight(key, pair) {
    try {
      localStorage.setItem('astartes-hulk-pad-right-v1:' + key, JSON.stringify(pair));
    } catch (e) { /* ignore */ }
  },

  shouldCalibrate(gp) {
    if (typeof window !== 'undefined' && window.__SMOKE__) return false;
    const key = this.padKey(gp);
    if (this._calChecked === key || this._calDismissed === key) return false;
    this._calChecked = key;
    const axes = gp.axes || [];
    if (axes.length < 4) return false;
    return !this.loadSavedRight(key);
  },

  startRightStickCalibration(gp) {
    if (typeof document === 'undefined') return;
    const axes = gp.axes || [];
    this.calibration = {
      key: this.padKey(gp),
      started: Date.now(),
      min: axes.slice(),
      max: axes.slice(),
      best: null,
      detectedAt: 0,
    };
    this._calFrame = 0;
    this.buildCalibrationUI(gp);
  },

  buildCalibrationUI(gp) {
    if (this._calEl || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.id = 'padCal';
    el.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(4,7,5,.94);' +
      'display:flex;align-items:center;justify-content:center;padding:24px;' +
      'font-family:ui-monospace,Menlo,Consolas,monospace;color:#d9ffcf;';
    el.innerHTML =
      '<div style="max-width:540px;width:100%;border:2px solid #a33b26;background:#0b100c;' +
      'padding:26px 30px 22px;box-shadow:0 0 0 1px #1c2a1d,0 18px 60px #000;">' +
      '<div style="font-size:11px;letter-spacing:.28em;color:#ff6b4a;">CONTROLLER CALIBRATION</div>' +
      '<h2 style="margin:8px 0 6px;font-size:24px;letter-spacing:.04em;">MOVE THE RIGHT STICK</h2>' +
      '<p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#9dbb9b;">' +
      'Push it through a full circle. This finds the right stick even when the pad uses unusual axis numbers.</p>' +
      '<div id="padCalAxes" style="min-height:104px;font-size:12px;line-height:1.9;color:#cfe8ca;"></div>' +
      '<div id="padCalHint" style="margin-top:14px;font-size:12px;letter-spacing:.08em;color:#ffb08a;">' +
      'WAITING FOR STICK MOVEMENT…</div>' +
      '<div style="margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:16px;">' +
      '<span style="font-size:10px;letter-spacing:.18em;color:#5e725e;">' +
      'A CONFIRM · B SKIP · SAVED FOR THIS PAD</span>' +
      '<button id="padCalSkip" style="background:#1a231b;color:#9dbb9b;border:1px solid #3b4b3d;' +
      'padding:7px 12px;font:inherit;font-size:10px;letter-spacing:.16em;cursor:pointer;">SKIP</button>' +
      '</div></div>';
    document.body.appendChild(el);
    this._calEl = el;
    const skip = el.querySelector('#padCalSkip');
    if (skip) skip.addEventListener('click', () => this.cancelCalibration());
  },

  updateCalibrationUI(gp, c) {
    if (!this._calEl) return;
    const axes = gp.axes || [];
    const hat = this.layout && this.layout.hat;
    const box = this._calEl.querySelector('#padCalAxes');
    const hint = this._calEl.querySelector('#padCalHint');
    let rows = '', shown = 0;
    for (let i = 2; i < axes.length && shown < 8; i++) {
      if (hat && (i === hat[0] || i === hat[1])) continue;
      if (this._triggerAxes && this._triggerAxes[i]) continue;
      const v = axes[i] || 0;
      const range = c.max[i] - c.min[i];
      if (Math.abs(v) < 0.06 && range < 0.06) continue;
      const fill = Math.round(Math.min(1, Math.abs(v)) * 100);
      rows += '<div style="display:flex;align-items:center;gap:10px;">' +
        '<span style="width:54px;color:#789478;">AXIS ' + i + '</span>' +
        '<span style="flex:1;height:5px;background:#1b261c;overflow:hidden;">' +
        '<span style="display:block;width:' + fill + '%;height:100%;background:#d8553a;"></span></span>' +
        '<span style="width:54px;text-align:right;color:#d9ffcf;">' + v.toFixed(2) + '</span></div>';
      shown++;
    }
    box.innerHTML = rows || '<div style="color:#5e725e;">waiting for movement…</div>';
    if (c.best) {
      hint.textContent = 'RIGHT STICK FOUND · AXES ' + c.best[0] + ' / ' + c.best[1];
      hint.style.color = '#8dff6a';
    } else if (Date.now() - c.started > 9000) {
      hint.textContent = 'NO AXIS MOVEMENT — CHECK THE PAD CONNECTION';
      hint.style.color = '#ff7b5e';
    } else {
      hint.textContent = 'WAITING FOR STICK MOVEMENT…';
      hint.style.color = '#ffb08a';
    }
  },

  calibrationPoll(gp, buttons, edges) {
    const c = this.calibration;
    if (!c) return;
    this.clearInput(true);
    const axes = gp.axes || [];
    const hat = this.layout && this.layout.hat;
    for (let i = 2; i < axes.length; i++) {
      if (hat && (i === hat[0] || i === hat[1])) continue;
      if (this._triggerAxes && this._triggerAxes[i]) continue;
      const v = axes[i] || 0;
      if (v < c.min[i]) c.min[i] = v;
      if (v > c.max[i]) c.max[i] = v;
    }

    let best = null, bestM = 0;
    for (const p of this.axisPairs(axes.length)) {
      if (p[1] >= c.min.length) continue;
      if (hat && (p.includes(hat[0]) || p.includes(hat[1]))) continue;
      if (this._triggerAxes[p[0]] || this._triggerAxes[p[1]]) continue;
      const m = Math.min(c.max[p[0]] - c.min[p[0]], c.max[p[1]] - c.min[p[1]]);
      if (m > bestM) { bestM = m; best = p; }
    }
    if (best && bestM > 0.55) {
      if (!c.best || c.best[0] !== best[0] || c.best[1] !== best[1]) {
        c.best = best;
        c.detectedAt = Date.now();
      }
    } else {
      c.best = null;
      c.detectedAt = 0;
    }

    this._calFrame++;
    if (this._calFrame % 5 === 0) this.updateCalibrationUI(gp, c);

    if (c.best && Date.now() - c.detectedAt > 900) {
      this.finishCalibration(c.best);
      return;
    }

    const face = (this.layout && this.layout.face) || { confirm: 0, back: 1 };
    if (edges[face.confirm] || edges[face.back]) {
      if (c.best) this.finishCalibration(c.best);
      else this.cancelCalibration();
    }
  },

  finishCalibration(pair) {
    const c = this.calibration;
    if (!c) return;
    this.saveRight(c.key, pair);
    if (this.layout) {
      this.layout.right = pair.slice();
      this._axisMin = c.min.slice();
      this._axisMax = c.max.slice();
    }
    this.removeCalibrationUI();
    this.calibration = null;
    this.clearInput();
    if (typeof UI !== 'undefined' && UI.toast) {
      UI.toast('RIGHT STICK CALIBRATED · AXES ' + pair[0] + '/' + pair[1]);
    }
  },

  cancelCalibration() {
    if (!this.calibration) return;
    this._calDismissed = this.calibration.key;
    this.removeCalibrationUI();
    this.calibration = null;
    this.clearInput();
    if (typeof UI !== 'undefined' && UI.toast) UI.toast('CONTROLLER CALIBRATION SKIPPED');
  },

  /** F8: forget the saved right-stick pair and re-run calibration. */
  recalibrate() {
    if (this.calibration) return;
    const gp = this.gp;
    if (!gp) {
      if (typeof UI !== 'undefined' && UI.toast) UI.toast('NO CONTROLLER CONNECTED');
      return;
    }
    const key = this.padKey(gp);
    try { localStorage.removeItem('astartes-hulk-pad-right-v1:' + key); } catch (e) { /* ignore */ }
    this._calChecked = '';
    this._calDismissed = '';
    const menu = this.game && (this.game.state === 'menu' || this.game.state === 'paused');
    if (menu) {
      this.startRightStickCalibration(gp);
    } else if (typeof UI !== 'undefined' && UI.toast) {
      UI.toast('PAUSE OR RETURN TO TITLE, THEN PRESS F8');
    }
  },

  removeCalibrationUI() {
    if (this._calEl && this._calEl.parentNode) this._calEl.parentNode.removeChild(this._calEl);
    this._calEl = null;
  },

  /* ---------------------------------------------------------------- poll */

  poll(game, dt) {
    this._dt = dt || 1 / 60;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;

    let list;
    try { list = navigator.getGamepads(); } catch (e) { return; }
    let gp = null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].connected) { gp = list[i]; break; }
    }
    const wasConnected = this.connected;
    this.connected = !!gp;
    this.gp = gp;

    if (!gp) {
      this.firstPoll = false;
      if (wasConnected && this.mode === 'pad') this.setMode('kb');
      this.prevButtons = null;
      this.layout = null;
      this._layoutKey = '';
      this._axisRest = null;
      this._axisMin = null;
      this._axisMax = null;
      this._triggerAxes = null;
      this.clearInput();
      return;
    }

    this.refreshLayout(gp);
    const buttons = this.readButtons(gp);

    /* A pad present on the very first poll is already "there at the start":
       take it silently, without spending a press. */
    if (this.firstPoll) {
      this.firstPoll = false;
      this.known = true;
      this.id = gp.id;
      this.prevButtons = buttons;
      this.setMode('pad', true);
      return;
    }

    if (!this.known) {
      this.known = true;
      this.id = gp.id;
      this.pending = this.mode !== 'pad';
    }

    if (this.mode === 'kb') {
      // Only a button (or trigger) wakes the pad. Stick drift never does.
      if (!buttons.some(Boolean)) {
        this.prevButtons = buttons;
        this.clearInput();
        return;
      }
      const handshake = this.pending;
      this.pending = false;
      this.setMode('pad');
      if (handshake) {           // the connecting press is not an action
        this.prevButtons = buttons;
        return;
      }
      // A known pad after a mouse interlude: let the same press act.
    }

    if (!this.prevButtons) this.prevButtons = new Array(buttons.length).fill(false);
    const edges = new Array(buttons.length);
    for (let i = 0; i < buttons.length; i++) edges[i] = buttons[i] && !this.prevButtons[i];
    this.prevButtons = buttons;

    if (this.calibration) {
      this.calibrationPoll(gp, buttons, edges);
      return;
    }
    /* Calibration panel is parked for now. Right-stick detection continues
       automatically in refreshLayout() / rightStick().
    if (this.mode === 'pad' && game.state === 'menu' && this.shouldCalibrate(gp)) {
      this.startRightStickCalibration(gp);
      this.calibrationPoll(gp, buttons, edges);
      return;
    }
    */

    const uiOpen = typeof UI !== 'undefined' && UI.isOpen && UI.isOpen();
    if (uiOpen || game.state === 'menu' || game.state === 'paused') this.menu(game, edges, buttons);
    else this.play(game, buttons, edges);
  },

  readButtons(gp) {
    const out = [];
    const n = gp.buttons ? gp.buttons.length : 0;
    for (let i = 0; i < n; i++) {
      const b = gp.buttons[i];
      out[i] = !!(b && (b.pressed || b.value > this.trigger));
    }
    return out;
  },

  /**
   * Work out where the right stick, D-pad and face buttons live. Standard
   * mapping is authoritative. Generic USB pads often keep the raw HID layout
   * instead: left stick 0/1, triggers on 2/5, right stick on 3/4, D-pad on
   * 0–3 or a hat at 9/10, and face buttons at 12–15 in Y/X/B/A order — so the
   * bottom A is button 15, not button 0. Detect that once, at rest.
   */
  refreshLayout(gp) {
    const key = (gp.index || 0) + '|' + (gp.id || '');
    if (this._layoutKey === key && this.layout) return;
    this._layoutKey = key;

    const axes = gp.axes || [];
    const nButtons = gp.buttons ? gp.buttons.length : 0;
    const axis = (i) => i < axes.length ? (axes[i] || 0) : 0;
    const centered = (i) => i < axes.length && Math.abs(axis(i)) < 0.55;
    const trigger = (i) => i < axes.length && axis(i) < -0.85;

    // A true standard mapping exposes exactly four stick axes; triggers are
    // buttons. Pads that claim "standard" but still expose trigger axes are
    // lying and need the raw-HID button/D-pad layout.
    const standard = gp.mapping === 'standard' && axes.length <= 4;

    let right = [2, 3];
    let hat = null;
    // Raw HID layouts put the triggers on 2/5 and the right stick on 3/4.
    // Excluding axes resting at -1 keeps a held right stick from breaking
    // detection, and keeps a trigger from being read as an aim axis. Raw pads
    // with a face-button cluster at 12–15 overwhelmingly use 3/4, so prefer it
    // when both pairs look centred; the peak tracker still corrects a rare 2/3
    // pad after its stick moves.
    const pairs = [[2, 3], [3, 4], [4, 5], [5, 6], [6, 7]]
      .filter((p) => p[1] < axes.length && !trigger(p[0]) && !trigger(p[1]));
    const still = pairs.find((p) => centered(p[0]) && centered(p[1]));
    const raw34 = !standard && pairs.find((p) => p[0] === 3 && p[1] === 4 &&
      centered(p[0]) && centered(p[1]));
    if (raw34) right = raw34;
    else if (still) right = still;
    else if (pairs.length) right = pairs[0];

    const saved = this.loadSavedRight(this.padKey(gp));
    if (saved && saved[1] < axes.length) right = saved;

    for (const pair of [[9, 10], [6, 7], [7, 8]]) {
      if (right.includes(pair[0]) || right.includes(pair[1])) continue;
      if (trigger(pair[0]) || trigger(pair[1])) continue;
      if (centered(pair[0]) && centered(pair[1])) { hat = pair; break; }
    }

    let dpad, face;
    if (standard) {
      dpad = { type: 'buttons', up: 12, down: 13, left: 14, right: 15 };
      face = { confirm: 0, back: 1, interact: 2, switch: 3 };
    } else if (nButtons >= 16) {
      // Raw HID pads: directions on 0–3, face on 12–15. D-pad hat axes (if
      // any) are read in addition, because some pads expose both.
      dpad = { type: 'buttons', up: 0, down: 1, left: 2, right: 3 };
      face = { confirm: 15, back: 14, interact: 13, switch: 12 };
    } else {
      dpad = { type: 'buttons', up: 12, down: 13, left: 14, right: 15 };
      face = { confirm: 0, back: 1, interact: 2, switch: 3 };
    }
    const trigs = [];
    for (let i = 0; i < axes.length; i++) if (trigger(i)) trigs.push(i);
    let triggerL = null, triggerR = null;
    if (trigs.length >= 2) {
      triggerL = trigs[0];
      triggerR = trigs[trigs.length - 1];
    } else if (trigs.length === 1) {
      if (trigs[0] >= 4) triggerR = trigs[0];
      else triggerL = trigs[0];
    }

    this.layout = { right, hat, dpad, face, triggerL, triggerR };
    this._axisRest = axes.slice();
    this._axisMin = axes.slice();
    this._axisMax = axes.slice();
    this._triggerAxes = new Array(axes.length).fill(false);
    for (let i = 0; i < axes.length; i++) this._triggerAxes[i] = trigger(i);
  },

  /** Every possible pair of non-left-stick axes, including non-consecutive
      ones. Some raw pads put the triggers between the right-stick axes. */
  axisPairs(n) {
    const out = [];
    for (let i = 2; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) out.push([i, j]);
    }
    return out;
  },

  /** Track the observed range of each axis. A real stick sweeps both of its
      axes, so range identifies it without assuming an axis order. */
  trackAxes(gp) {
    const axes = gp.axes || [];
    if (!this._axisMin || !this._axisMax || this._axisMin.length !== axes.length) return;
    for (let i = 0; i < axes.length; i++) {
      if (this._triggerAxes && this._triggerAxes[i]) continue;
      const v = axes[i] || 0;
      if (v < this._axisMin[i]) this._axisMin[i] = v;
      if (v > this._axisMax[i]) this._axisMax[i] = v;
    }
  },

  rightStick(gp) {
    this.trackAxes(gp);
    const hat = this.layout && this.layout.hat;
    if (this.layout && this._axisMin && this._axisMin.length === (gp.axes || []).length) {
      // Once both axes of a candidate pair have swept a meaningful range,
      // that pair is the right stick — even if detection initially picked a
      // pair that shares an axis, or the pad ordered its axes oddly.
      let live = null, liveMin = 0;
      for (const alt of this.axisPairs(this._axisMin.length)) {
        if (hat && (alt.includes(hat[0]) || alt.includes(hat[1]))) continue;
        if (this._triggerAxes[alt[0]] || this._triggerAxes[alt[1]]) continue;
        const m = Math.min(
          this._axisMax[alt[0]] - this._axisMin[alt[0]],
          this._axisMax[alt[1]] - this._axisMin[alt[1]]
        );
        if (m > 0.45 && m > liveMin) { live = alt; liveMin = m; }
      }
      if (live && (live[0] !== this.layout.right[0] || live[1] !== this.layout.right[1])) {
        this.layout.right = live;
      }
    }
    const pair = (this.layout && this.layout.right) || [2, 3];
    let v = this.stick(gp, pair[0], pair[1]);
    if (v.m === 0) {
      // Before both axes have swept, follow whichever pair is moving most.
      const axes = gp.axes || [];
      let best = null, bestScore = 0;
      for (const alt of this.axisPairs(axes.length)) {
        if (alt[0] === pair[0] && alt[1] === pair[1]) continue;
        if (hat && (alt.includes(hat[0]) || alt.includes(hat[1]))) continue;
        if (this._triggerAxes[alt[0]] || this._triggerAxes[alt[1]]) continue;
        const a = this.stick(gp, alt[0], alt[1]);
        if (a.m < this.aimDeadzone) continue;
        const both = Math.min(Math.abs(axes[alt[0]] || 0), Math.abs(axes[alt[1]] || 0));
        const score = a.m + both * 2;
        if (score > bestScore) {
          bestScore = score;
          best = alt;
        }
      }
      if (best) {
        this.layout.right = best;
        return this.stick(gp, best[0], best[1]);
      }
    }
    return v;
  },

  /** D-pad from buttons and/or a hat. Some raw pads expose both, and some
      expose unused centred axes, so combine whatever actually moved. */
  dpad(gp, buttons) {
    let dx = 0, dy = 0;
    const d = this.layout && this.layout.dpad;
    if (d && d.type === 'buttons') {
      if (buttons[d.up]) dy -= 1;
      if (buttons[d.down]) dy += 1;
      if (buttons[d.left]) dx -= 1;
      if (buttons[d.right]) dx += 1;
    }
    const hat = this.layout && this.layout.hat;
    if (hat) {
      const x = (gp.axes && gp.axes[hat[0]]) || 0;
      const y = (gp.axes && gp.axes[hat[1]]) || 0;
      if (Math.abs(x) > 0.55) dx += x > 0 ? 1 : -1;
      if (Math.abs(y) > 0.55) dy += y > 0 ? 1 : -1;
    }
    return {
      dx: Math.max(-1, Math.min(1, dx)),
      dy: Math.max(-1, Math.min(1, dy)),
    };
  },

  /** Radial deadzone with the remaining travel rescaled to 0..1. */
  stick(gp, ix, iy) {
    const x = (gp.axes && gp.axes[ix]) || 0;
    const y = (gp.axes && gp.axes[iy]) || 0;
    const m = Math.hypot(x, y);
    if (m < this.deadzone) return { x: 0, y: 0, m: 0 };
    const k = Math.min(1, (m - this.deadzone) / (1 - this.deadzone)) / m;
    return { x: x * k, y: y * k, m };
  },

  /** Analog trigger on an axis (raw pads often park triggers at -1). */
  triggerDown(gp, idx) {
    if (idx == null || !gp || !gp.axes) return false;
    const v = gp.axes[idx] || 0;
    const rest = this._axisRest ? (this._axisRest[idx] || 0) : 0;
    if (rest < -0.85) return (v + 1) / 2 > 0.5;
    return v > 0.5;
  },

  /* ------------------------------------------------------------ gameplay */

  play(game, buttons, edges) {
    const inp = this.input;
    const L = this.stick(this.gp, 0, 1);
    const R = this.rightStick(this.gp);

    inp.moveX = L.x;
    inp.moveY = L.y;

    if (R.m > 0.15) {
      this.aimAngle = Math.atan2(R.y, R.x);
      inp.aimMag = R.m;
    } else {
      inp.aimMag = 0;
    }
    inp.aimAngle = this.aimAngle;

    const face = (this.layout && this.layout.face) ||
      { confirm: 0, back: 1, interact: 2, switch: 3 };

    // The right stick only aims. Fire/swing is the right trigger, and the
    // left trigger shoves, just like the keyboard mouse buttons.
    const layout = this.layout || {};
    inp.attack = !!buttons[7] || this.triggerDown(this.gp, layout.triggerR);
    inp.shove = !!buttons[6] || this.triggerDown(this.gp, layout.triggerL);

    inp.dash = !!edges[face.confirm];
    inp.interact = !!edges[face.interact];
    // R3 reloads; B spends a slow-mo charge. B is only "back" in menus.
    inp.reload = !!edges[11];
    inp.slowmo = !!edges[face.back];
    inp.switchTo = null;
    if (edges[face.switch] || edges[5]) inp.switchTo = this.cycle(game, 1);
    else if (edges[4]) inp.switchTo = this.cycle(game, -1);

    if (edges[9]) game.togglePause();
  },

  cycle(game, dir) {
    const p = game.player;
    if (!p) return null;
    const order = ['sword', 'bolter', 'melta'].filter((w) => p.owned[w]);
    if (order.length < 2) return null;
    const i = order.indexOf(p.weapon);
    return order[(i + dir + order.length) % order.length];
  },

  /* ---------------------------------------------------------------- menu */

  menu(game, edges, buttons) {
    this.clearInput(true);           // menus never drive the marine

    let dx = 0, dy = 0;
    const dp = this.dpad(this.gp, buttons);
    dx = dp.dx; dy = dp.dy;
    if (!dx && !dy) {
      const L = this.stick(this.gp, 0, 1);
      if (Math.abs(L.x) > this.menuDeadzone || Math.abs(L.y) > this.menuDeadzone) {
        if (Math.abs(L.x) >= Math.abs(L.y)) dx = L.x > 0 ? 1 : -1;
        else dy = L.y > 0 ? 1 : -1;
      }
    }

    if (dx || dy) {
      const dir = dx + ',' + dy;
      if (dir !== this._menuDir) {
        this._menuDir = dir;
        this._menuTimer = 0.34;
        if (UI && UI.padMove) UI.padMove(dx, dy);
      } else {
        this._menuTimer -= this._dt;
        if (this._menuTimer <= 0) {
          this._menuTimer = 0.10;
          if (UI && UI.padMove) UI.padMove(dx, dy);
        }
      }
    } else {
      this._menuDir = '';
      this._menuTimer = 0;
    }

    const face = (this.layout && this.layout.face) ||
      { confirm: 0, back: 1, interact: 2, switch: 3 };
    if (edges[face.confirm]) { if (UI && UI.padConfirm) UI.padConfirm(); }
    else if (edges[face.back]) { if (UI && UI.padBack) UI.padBack(); }
    else if (edges[9]) {
      if (game.state === 'paused') game.resume();
      else if (UI && UI.primary) UI.primary();
    }
  },

  /* --------------------------------------------------------------- reset */

  clearInput(keepMenu) {
    const i = this.input;
    i.moveX = 0; i.moveY = 0;
    i.aimMag = 0;
    i.attack = false; i.shove = false;
    i.dash = false; i.interact = false; i.reload = false; i.slowmo = false;
    i.switchTo = null;
    if (!keepMenu) {
      this._menuDir = '';
      this._menuTimer = 0;
    }
  },
};
