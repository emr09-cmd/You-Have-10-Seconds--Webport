/* Keyboard + gamepad input, with GameMaker semantics (check / pressed / released). */
(function (GM) {
  'use strict';

  const BLOCKED = new Set([8, 9, 13, 17, 27, 32, 37, 38, 39, 40, 18, 112, 113, 114, 115, 117, 118, 119, 120, 121, 123]);
  const BROWSER_KEYS = new Set([116, 122]); // F5 / F11 stay usable

  const Input = {
    down: new Set(),
    pressed: new Set(),
    released: new Set(),
    _pendingPressed: new Set(),
    _pendingReleased: new Set(),
    anyDown: false,
    pad: { down: {}, pressed: {}, released: {}, axes: [0, 0, 0, 0], prev: {} },
    enabled: true,
    onFirstInteraction: null,

    keyDown(k) {
      if (!this.down.has(k)) { this.down.add(k); this._pendingPressed.add(k); }
    },
    keyUp(k) {
      if (this.down.has(k)) { this.down.delete(k); this._pendingReleased.add(k); }
    },
    /** Called once at the start of every game step. */
    beginStep() {
      this.pressed = this._pendingPressed;
      this.released = this._pendingReleased;
      this._pendingPressed = new Set();
      this._pendingReleased = new Set();
      this._pollPad();
    },
    releaseAll() {
      for (const k of [...this.down]) this.keyUp(k);
    },
    _pollPad() {
      const pad = this.pad;
      pad.pressed = {}; pad.released = {};
      const gps = navigator.getGamepads ? navigator.getGamepads() : [];
      let gp = null;
      for (const g of gps) { if (g && g.connected) { gp = g; break; } }
      const cur = {};
      if (gp) {
        gp.buttons.forEach((b, i) => { cur[i] = b.pressed; });
        pad.axes = gp.axes.slice(0, 4);
        // Treat the d-pad of non-"standard" pads via the first axes if needed
      } else pad.axes = [0, 0, 0, 0];
      for (const i in cur) {
        if (cur[i] && !pad.prev[i]) pad.pressed[i] = true;
        if (!cur[i] && pad.prev[i]) pad.released[i] = true;
      }
      pad.down = cur; pad.prev = cur;
    },
  };

  // GameMaker gamepad constants -> standard-mapping button index
  const GP_MAP = {
    32769: 0, 32770: 1, 32771: 2, 32772: 3, 32773: 4, 32774: 5, 32775: 6, 32776: 7,
    32777: 8, 32778: 9, 32779: 10, 32780: 11, 32781: 12, 32782: 13, 32783: 14, 32784: 15,
  };
  Input.gpButton = function (kind, b) {
    const i = GP_MAP[b]; if (i === undefined) return 0;
    const src = kind === 'down' ? this.pad.down : kind === 'pressed' ? this.pad.pressed : this.pad.released;
    return src[i] ? 1 : 0;
  };
  Input.gpAxis = function (a) {
    const idx = { 32785: 0, 32786: 1, 32787: 2, 32788: 3 }[a];
    if (idx === undefined) return 0;
    const v = this.pad.axes[idx] || 0;
    return Math.abs(v) < 0.1 ? 0 : v;
  };

  Input.install = function (target) {
    window.addEventListener('keydown', (e) => {
      if (!Input.enabled) return;
      if (Input.onFirstInteraction) Input.onFirstInteraction();
      if (e.ctrlKey && !BROWSER_KEYS.has(e.keyCode) && e.keyCode !== 17) {
        // Allow browser shortcuts (Ctrl+R, Ctrl+W ...) – but still register Ctrl alone below.
        return;
      }
      if (BLOCKED.has(e.keyCode)) e.preventDefault();
      if (!e.repeat) Input.keyDown(e.keyCode);
    }, { passive: false });
    window.addEventListener('keyup', (e) => {
      if (!Input.enabled) return;
      if (BLOCKED.has(e.keyCode)) e.preventDefault();
      Input.keyUp(e.keyCode);
    }, { passive: false });
    window.addEventListener('blur', () => Input.releaseAll());
  };

  GM.Input = Input;
})(window.GM = window.GM || {});
