/* Audio: WebAudio when served over http(s) (low latency, seamless loops),
   HTMLAudioElement fallback when opened straight from disk (file://). */
(function (GM) {
  'use strict';

  const Audio_ = {
    sounds: [],        // metadata from GAMEDATA.sounds
    ctx: null,
    master: null,
    buffers: [],       // decoded AudioBuffers (WebAudio mode)
    mode: 'webaudio',
    voices: [],        // {sound, node/el, id}
    nextId: 1,
    volume: 1,
    muted: false,
    ready: false,

    url(i) {
      const s = this.sounds[i];
      return `assets/audio/${s.name}.${s.ext}`;
    },

    async init(sounds, onProgress) {
      this.sounds = sounds;
      this.mode = (location.protocol === 'file:' || !(window.AudioContext || window.webkitAudioContext)) ? 'element' : 'webaudio';
      if (this.mode === 'webaudio') {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.buffers = new Array(sounds.length).fill(null);
        let done = 0;
        await Promise.all(sounds.map(async (s, i) => {
          try {
            const r = await fetch(this.url(i));
            const ab = await r.arrayBuffer();
            this.buffers[i] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
          } catch (e) { console.warn('audio load failed', s.name, e); }
          done++; if (onProgress) onProgress(done, sounds.length);
        }));
      } else {
        if (onProgress) onProgress(sounds.length, sounds.length);
      }
      this.ready = true;
    },

    /** Must be called from a user gesture so the browser lets us make sound. */
    unlock() {
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
    },

    setVolume(v) {
      this.volume = v; this._applyVolume();
    },
    setMuted(m) {
      this.muted = m; this._applyVolume();
    },
    _applyVolume() {
      const g = this.muted ? 0 : this.volume;
      if (this.master) this.master.gain.value = g;
      for (const v of this.voices) if (v.el) v.el.volume = Math.min(1, g * this.sounds[v.sound].vol);
    },

    play(idx, loop) {
      idx = Math.floor(idx);
      const s = this.sounds[idx];
      if (!s) return -1;
      const id = this.nextId++;
      const voice = { sound: idx, id };
      if (this.mode === 'webaudio') {
        const buf = this.buffers[idx];
        if (!buf) return -1;
        const src = this.ctx.createBufferSource();
        src.buffer = buf; src.loop = !!loop;
        const gain = this.ctx.createGain();
        gain.gain.value = s.vol;
        src.connect(gain); gain.connect(this.master);
        src.onended = () => { this.voices = this.voices.filter((v) => v !== voice); };
        voice.node = src;
        src.start();
      } else {
        const el = new window.Audio(this.url(idx));
        el.loop = !!loop;
        el.volume = Math.min(1, (this.muted ? 0 : this.volume) * s.vol);
        el.onended = () => { this.voices = this.voices.filter((v) => v !== voice); };
        voice.el = el;
        const p = el.play(); if (p && p.catch) p.catch(() => {});
      }
      this.voices.push(voice);
      return id;
    },

    _kill(v) {
      try {
        if (v.node) { v.node.onended = null; v.node.stop(); }
        if (v.el) { v.el.onended = null; v.el.pause(); }
      } catch (e) { /* ignore */ }
    },
    stop(idx) {
      idx = Math.floor(idx);
      this.voices = this.voices.filter((v) => { if (v.sound === idx) { this._kill(v); return false; } return true; });
    },
    stopAll() {
      for (const v of this.voices) this._kill(v);
      this.voices = [];
    },
    pauseAll(p) {
      if (this.ctx) { if (p) this.ctx.suspend(); else this.ctx.resume(); }
      for (const v of this.voices) if (v.el) { if (p) v.el.pause(); else v.el.play().catch(() => {}); }
    },
  };

  GM.Audio = Audio_;
})(window.GM = window.GM || {});
