/* Bootstrap, game loop, scaling, UI overlays and on-screen controls. */
(function (GM) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STEP = 1000 / 60;            // original room_speed = 60
  const canvas = $('game');
  const ui = (() => { try { return JSON.parse(localStorage.getItem('y10s.ui') || '{}'); } catch (e) { return {}; } })();
  const saveUi = () => { try { localStorage.setItem('y10s.ui', JSON.stringify(ui)); } catch (e) { /* ignore */ } };
  if (ui.vol === undefined) ui.vol = 1;
  if (ui.scale === undefined) ui.scale = 'fit';

  const state = { started: false, running: false, last: 0, acc: 0, requestedSize: 0 };

  // ------------------------------------------------------------- scaling
  function fit() {
    const stage = $('stage');
    const w = stage.clientWidth, h = stage.clientHeight;
    let size = Math.min(w, h);
    const base = canvas.width || 512;
    if (ui.scale === 'int' && size >= base) size = Math.floor(size / base) * base;
    else if (ui.scale === 'original') size = Math.min(size, state.requestedSize || base);
    size = Math.max(64, Math.floor(size));
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
  }
  window.addEventListener('resize', fit);
  document.addEventListener('fullscreenchange', () => {
    document.body.classList.toggle('fullscreen', !!document.fullscreenElement);
    setTimeout(fit, 50);
  });

  const scaleLabels = { fit: 'Scale: Fit', int: 'Scale: Pixel-perfect', original: 'Scale: Original' };
  function refreshButtons() {
    $('btn-scale').textContent = scaleLabels[ui.scale];
    $('btn-mute').textContent = (ui.muted ? '\uD83D\uDD07' : '\uD83D\uDD0A') + ' Sound';
    $('btn-mute').classList.toggle('on', !!ui.muted);
    $('vol').value = Math.round(ui.vol * 100);
    $('btn-touch').classList.toggle('on', !$('touch').classList.contains('hidden'));
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  }
  function toggleMute() { ui.muted = !ui.muted; GM.Audio.setMuted(ui.muted); saveUi(); refreshButtons(); }

  // ----------------------------------------------------------- game loop
  function frame(ts) {
    if (!state.running) return;
    requestAnimationFrame(frame);
    if (!state.last) state.last = ts;
    let dt = ts - state.last; state.last = ts;
    if (dt > 250) dt = STEP;
    state.acc += dt;
    let n = 0;
    while (state.acc >= STEP && n < 5) {
      GM.Engine.step();
      state.acc -= STEP; n++;
    }
    if (n === 5) state.acc = 0;
    if (n > 0 || !state.drawn) { GM.Engine.draw(); state.drawn = true; }
    if (canvas.width !== state.cw) { state.cw = canvas.width; fit(); }
  }
  function startLoop() {
    if (state.running) return;
    state.running = true; state.last = 0; state.acc = 0;
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    if (!state.started) return;
    if (document.hidden) { GM.Audio.pauseAll(true); GM.Input.releaseAll(); }
    else { GM.Audio.pauseAll(false); state.last = 0; }
  });

  // ---------------------------------------------------------------- start
  function begin() {
    if (state.started) return;
    state.started = true;
    GM.Input.onFirstInteraction = null;
    GM.Audio.unlock();
    $('start').classList.add('hidden');
    const sp = $('splash');
    sp.classList.remove('hidden');
    setTimeout(() => { sp.classList.add('hidden'); launch(); }, 2400);
  }

  function launch() {
    GM.Input.releaseAll();
    GM.Engine.reset();
    // Debug / QA helper: ?room=N jumps straight to a room after the normal start-up code ran.
    const m = /[?&]room=(\d+)/.exec(location.search);
    if (m) { GM.Engine.step(); GM.Engine.pendingRoom = parseInt(m[1], 10); }
    startLoop();
    canvas.focus();
  }

  function restart() {
    $('ended').classList.add('hidden');
    GM.Input.releaseAll();
    GM.Engine.reset();
    state.started = true;
    startLoop();
    canvas.focus();
  }

  // -------------------------------------------------------------- hooks
  GM.Engine.hooks.gameEnd = () => {
    setTimeout(() => { GM.Audio.stopAll(); $('ended').classList.remove('hidden'); $('restartbtn').focus(); }, 150);
  };
  GM.Engine.hooks.windowSize = (w) => {
    state.requestedSize = w;
    if (ui.scale === 'original') fit();
  };

  // -------------------------------------------------- on-screen controls
  function setupTouch() {
    const touch = $('touch');
    const held = new Map();
    const release = (pid) => {
      const k = held.get(pid);
      if (k) { GM.Input.keyUp(k.key); k.el.classList.remove('active'); held.delete(pid); }
    };
    touch.querySelectorAll('.tb').forEach((el) => {
      const key = parseInt(el.dataset.key, 10);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!state.started) begin();
        el.setPointerCapture(e.pointerId);
        held.set(e.pointerId, { key, el });
        el.classList.add('active');
        GM.Input.keyDown(key);
      });
      const up = (e) => { e.preventDefault(); release(e.pointerId); };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    const auto = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    if (auto || ui.touch) touch.classList.remove('hidden');
  }

  // ----------------------------------------------------------------- UI
  function setupUi() {
    $('btn-full').onclick = toggleFullscreen;
    $('btn-mute').onclick = toggleMute;
    $('vol').oninput = (e) => { ui.vol = e.target.value / 100; GM.Audio.setVolume(ui.vol); saveUi(); };
    $('btn-scale').onclick = () => {
      ui.scale = ui.scale === 'fit' ? 'int' : ui.scale === 'int' ? 'original' : 'fit';
      saveUi(); refreshButtons(); fit();
    };
    $('btn-touch').onclick = () => {
      const t = $('touch'); t.classList.toggle('hidden'); ui.touch = !t.classList.contains('hidden');
      saveUi(); refreshButtons(); canvas.focus();
    };
    $('btn-help').onclick = () => $('help').classList.remove('hidden');
    $('helpclose').onclick = () => { $('help').classList.add('hidden'); canvas.focus(); };
    $('btn-reset').onclick = () => {
      if (confirm('Erase all saved progress (unlocked areas, items, achievements)?')) {
        try { localStorage.removeItem('y10s.Game.ini'); } catch (e) { /* ignore */ }
        if (state.started) restart();
      }
    };
    $('startbtn').onclick = begin;
    $('restartbtn').onclick = restart;
    canvas.addEventListener('pointerdown', () => canvas.focus());
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT')) return;
      if (e.code === 'KeyF' && !e.ctrlKey && !e.metaKey && state.started) toggleFullscreen();
      else if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && state.started) toggleMute();
    });
    // buttons should not steal game keys (space/enter) after being clicked
    document.querySelectorAll('#toolbar button').forEach((b) => b.addEventListener('mouseup', () => b.blur()));
    refreshButtons();
  }

  // ---------------------------------------------------------------- boot
  async function boot() {
    const setProgress = (p, text) => { $('loadbar').style.width = Math.round(p * 100) + '%'; if (text) $('loadtext').textContent = text; };
    try {
      setupUi(); setupTouch();
      GM.Input.install();
      setProgress(0.05, 'Loading graphics\u2026');
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Could not load assets/atlas0.png')); img.src = 'assets/atlas0.png'; });
      setProgress(0.3, 'Preparing game data\u2026');
      GM.Graphics.init(canvas, window.GAMEDATA, img);
      GM.Engine.init(window.GAMEDATA);
      setProgress(0.4, 'Loading sounds\u2026');
      await GM.Audio.init(window.GAMEDATA.sounds, (d, n) => setProgress(0.4 + 0.6 * d / n));
      GM.Audio.setVolume(ui.vol); GM.Audio.setMuted(!!ui.muted);
      refreshButtons();
      fit();
      $('loading').classList.add('hidden');
      $('start').classList.remove('hidden');
      GM.Input.onFirstInteraction = () => { if (!state.started) begin(); };
      $('startbtn').focus();
      // Draw something behind the start overlay
      GM.Graphics.ctx.fillStyle = '#000'; GM.Graphics.ctx.fillRect(0, 0, canvas.width, canvas.height);
    } catch (err) {
      console.error(err);
      $('loadtext').textContent = 'Failed to load: ' + err.message;
      $('loadtext').style.color = '#ff7777';
    }
  }

  window.addEventListener('error', (e) => console.error('Uncaught', e.error || e.message));
  boot();
})(window.GM = window.GM || {});
