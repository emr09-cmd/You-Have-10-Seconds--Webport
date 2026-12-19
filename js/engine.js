/* GameMaker-style runtime: instances, events, rooms, collisions, drawing.
   The original game logic is the *original compiled GML bytecode* executed by vm.js,
   so the behaviour (physics, timing, level scripting) is the real game's. */
(function (GM) {
  'use strict';

  const BUILT = new Set([
    'x', 'y', 'xprevious', 'yprevious', 'hspeed', 'vspeed', 'speed', 'direction', 'gravity', 'gravity_direction',
    'friction', 'image_index', 'image_speed', 'image_xscale', 'image_yscale', 'image_angle', 'image_alpha',
    'image_blend', 'sprite_index', 'mask_index', 'visible', 'solid', 'depth', 'persistent', 'image_single', 'id',
    'object_index', 'image_number',
  ]);
  const DEG = Math.PI / 180;
  const FIRST_ID = 100000;

  class Inst {
    constructor(id, obj) {
      this.id = id; this.obj = obj; this.dead = false;
      this.x = 0; this.y = 0; this.xprevious = 0; this.yprevious = 0;
      this._h = 0; this._v = 0; this._dir = 0; this._spd = 0;
      this.gravity = 0; this.gravity_direction = 270; this.friction = 0;
      this.image_index = 0; this.image_speed = 1;
      this.image_xscale = 1; this.image_yscale = 1; this.image_angle = 0;
      this.image_alpha = 1; this.image_blend = 0xFFFFFF;
      this.sprite_index = -1; this.mask_index = -1;
      this.visible = 1; this.solid = 0; this.depth = 0; this.persistent = 0;
      this.alarm = new Array(12).fill(-1);
      this.vars = Object.create(null);
    }
    get object_index() { return this.obj; }
    get hspeed() { return this._h; }
    set hspeed(v) { this._h = v; this._sync(); }
    get vspeed() { return this._v; }
    set vspeed(v) { this._v = v; this._sync(); }
    get speed() { return this._spd; }
    set speed(v) { this._spd = v; this._apply(); }
    get direction() { return this._dir; }
    set direction(d) { this._dir = ((d % 360) + 360) % 360; this._apply(); }
    get image_single() { return this.image_speed === 0 ? this.image_index : -1; }
    set image_single(v) { if (v >= 0) { this.image_index = v; this.image_speed = 0; } else this.image_speed = 1; }
    get image_number() { const s = GM.Engine.data.sprites[this.sprite_index]; return s ? s.frames.length : 0; }
    _sync() {
      const h = this._h, v = this._v;
      this._spd = Math.hypot(h, v);
      if (h !== 0 || v !== 0) this._dir = (Math.atan2(-v, h) / DEG + 360) % 360;
    }
    _apply() {
      const r = this._dir * DEG;
      let h = this._spd * Math.cos(r), v = -this._spd * Math.sin(r);
      if (Math.abs(h) < 1e-9) h = 0;
      if (Math.abs(v) < 1e-9) v = 0;
      this._h = h; this._v = v;
    }
  }

  const E = {
    data: null,
    objs: [], sprites: [], rooms: [], codes: [],
    globals: Object.create(null),
    insts: [], byObj: [], childrenOf: [],
    nextId: FIRST_ID,
    roomIndex: -1, room: null, pendingRoom: null,
    views: [{ x: 0, y: 0, w: 256, h: 256, pw: 512, ph: 512, obj: -1 }],
    bgState: [],
    relative: false,
    frame: 0,
    ended: false,
    hooks: { gameEnd() {}, windowSize() {}, roomChanged() {}, error() {} },
    dummy: null,
    errorCount: 0,

    // --------------------------------------------------------------- setup
    init(data) {
      this.data = data;
      this.sprites = data.sprites;
      this.rooms = data.rooms;
      GM.VM.compileAll(data.codes);
      this.codes = data.codes;
      this.objs = data.objs;
      const n = this.objs.length;
      this.byObj = Array.from({ length: n }, () => []);
      // event tables
      for (const o of this.objs) {
        o.evMap = new Map();
        o.col = []; o.keyEv = [[], [], []]; // 5 = keyboard, 9 = press, 10 = release
        for (const e of o.ev) {
          const k = e.t * 1000 + e.s;
          if (e.code < 0) continue;
          if (!o.evMap.has(k)) o.evMap.set(k, []);
          o.evMap.get(k).push(e.code);
        }
        for (const [k, codes] of o.evMap) {
          const t = Math.floor(k / 1000), s = k % 1000;
          if (t === 4) o.col.push({ other: s, codes });
          else if (t === 5) o.keyEv[0].push({ key: s, codes });
          else if (t === 9) o.keyEv[1].push({ key: s, codes });
          else if (t === 10) o.keyEv[2].push({ key: s, codes });
        }
        o.col.sort((a, b) => a.other - b.other);   // GM runs collision events in ascending object order
        o.hasDraw = o.evMap.has(8000);
        o.hasStep = o.evMap.has(3000);
        o.hasBegin = o.evMap.has(3001);
        o.hasEnd = o.evMap.has(3002);
        o.hasAlarm = false;
        for (let i = 0; i < 12; i++) if (o.evMap.has(2000 + i)) o.hasAlarm = true;
      }
      // parent -> descendants table
      this.childrenOf = Array.from({ length: n }, (_, i) => [i]);
      for (let i = 0; i < n; i++) {
        let p = this.objs[i].par;
        let guard = 0;
        while (p >= 0 && p < n && guard++ < 50) { this.childrenOf[p].push(i); p = this.objs[p].par; }
      }
      // highest placed instance id
      let maxId = FIRST_ID;
      for (const r of this.rooms) for (const i of r.insts) if (i.id > maxId) maxId = i.id;
      this.nextId = maxId + 1;
      this.dummy = new Inst(-1, -1);
    },

    reset() {
      this.insts = []; this.byObj.forEach((a) => { a.length = 0; });
      this.globals = Object.create(null);
      this.roomIndex = -1; this.pendingRoom = null; this.relative = false; this.ended = false; this.frame = 0;
      GM.Graphics.spriteFonts = [];
      GM.Audio.stopAll();
      this.gotoRoom(0);
    },

    // ---------------------------------------------------------- instances
    instancesOf(obj) {
      const kids = this.childrenOf[obj];
      if (!kids) return [];
      if (kids.length === 1) return this.byObj[obj];
      const out = [];
      for (const k of kids) for (const i of this.byObj[k]) out.push(i);
      return out;
    },

    byId(id) {
      for (const i of this.insts) if (i.id === id && !i.dead) return i;
      return null;
    },

    /** Resolve an instance specifier (object index, instance id, self/other/all/noone) to a list. */
    resolve(spec, ctx) {
      spec = Math.floor(spec);
      if (spec === -1) return [ctx.self];
      if (spec === -2) return ctx.other ? [ctx.other] : [];
      if (spec === -3) return this.insts.filter((i) => !i.dead);
      if (spec < 0) return [];
      if (spec >= FIRST_ID) { const i = this.byId(spec); return i ? [i] : []; }
      return this.instancesOf(spec).slice();
    },

    create(obj, x, y, id, init) {
      const o = this.objs[obj];
      if (!o) return null;
      const inst = new Inst(id === undefined ? this.nextId++ : id, obj);
      inst.x = inst.xprevious = x; inst.y = inst.yprevious = y;
      inst.sprite_index = o.spr; inst.mask_index = o.mask;
      inst.visible = o.vis ? 1 : 0; inst.solid = o.sol ? 1 : 0; inst.depth = o.dep; inst.persistent = o.per ? 1 : 0;
      if (init) {
        inst.image_xscale = init.sx; inst.image_yscale = init.sy;
        inst.image_blend = init.col & 0xFFFFFF; inst.image_angle = init.rot;
      }
      this.insts.push(inst);
      this.byObj[obj].push(inst);
      this.runEvent(inst, 0, 0, null);
      return inst;
    },

    destroy(inst) {
      if (inst.dead || inst.obj < 0) return;
      this.runEvent(inst, 1, 0, null);
      inst.dead = true;
      const arr = this.byObj[inst.obj];
      const i = arr.indexOf(inst);
      if (i >= 0) arr.splice(i, 1);
    },

    changeObject(inst, obj, perform) {
      const o = this.objs[obj];
      if (!o || inst.dead) return;
      if (perform) this.runEvent(inst, 1, 0, null);
      const arr = this.byObj[inst.obj]; const i = arr.indexOf(inst); if (i >= 0) arr.splice(i, 1);
      inst.obj = obj; this.byObj[obj].push(inst);
      if (o.spr >= 0) inst.sprite_index = o.spr;
      inst.mask_index = o.mask; inst.visible = o.vis ? 1 : 0; inst.solid = o.sol ? 1 : 0; inst.depth = o.dep;
      if (perform) this.runEvent(inst, 0, 0, null);
    },

    runEvent(inst, t, s, other) {
      const o = this.objs[inst.obj];
      if (!o) return;
      const codes = o.evMap.get(t * 1000 + s);
      if (!codes) return;
      for (const c of codes) {
        this.exec(c, inst, other);
        if (inst.dead && t !== 1) break;
      }
    },

    exec(code, self, other) {
      try {
        GM.VM.run(this.codes[code], self, other);
      } catch (err) {
        this.errorCount++;
        if (this.errorCount < 20) console.error('GML error in', this.codes[code].name, err);
        this.hooks.error(err, this.codes[code].name);
      }
    },

    // --------------------------------------------------------- collisions
    bbox(inst, x, y) {
      let spr = inst.mask_index >= 0 ? inst.mask_index : inst.sprite_index;
      const s = this.sprites[spr];
      if (!s) return null;
      const xs = inst.image_xscale, ys = inst.image_yscale;
      let l = (s.l - s.ox) * xs, r = (s.r + 1 - s.ox) * xs;
      let t = (s.t - s.oy) * ys, b = (s.b + 1 - s.oy) * ys;
      if (l > r) { const q = l; l = r; r = q; }
      if (t > b) { const q = t; t = b; b = q; }
      return [Math.round(x + l), Math.round(y + t), Math.round(x + r), Math.round(y + b)];
    },

    overlap(a, b) {
      const ba = this.bbox(a, a.x, a.y), bb = this.bbox(b, b.x, b.y);
      if (!ba || !bb) return false;
      return ba[0] < bb[2] && bb[0] < ba[2] && ba[1] < bb[3] && bb[1] < ba[3];
    },

    placeMeeting(self, x, y, obj) {
      const me = this.bbox(self, x, y);
      if (!me) return false;
      let list;
      obj = Math.floor(obj);
      if (obj === -3) list = this.insts;
      else if (obj === -1) list = [self];
      else if (obj >= FIRST_ID) { const i = this.byId(obj); list = i ? [i] : []; }
      else if (obj >= 0) list = this.instancesOf(obj);
      else return false;
      for (const o of list) {
        if (o === self || o.dead) continue;
        const bb = this.bbox(o, o.x, o.y);
        if (bb && me[0] < bb[2] && bb[0] < me[2] && me[1] < bb[3] && bb[1] < me[3]) return true;
      }
      return false;
    },

    placeFree(self, x, y) {
      const me = this.bbox(self, x, y);
      if (!me) return true;
      for (const o of this.insts) {
        if (o === self || o.dead || !(o.solid > 0.5)) continue;
        const bb = this.bbox(o, o.x, o.y);
        if (bb && me[0] < bb[2] && bb[0] < me[2] && me[1] < bb[3] && bb[1] < me[3]) return false;
      }
      return true;
    },

    // --------------------------------------------------------------- rooms
    gotoRoom(idx) {
      idx = Math.floor(idx);
      const room = this.rooms[idx];
      if (!room) { console.warn('room_goto: no such room', idx); return; }
      // keep only persistent instances
      const keep = [];
      for (const i of this.insts) if (!i.dead && i.persistent > 0.5) keep.push(i);
      this.insts = keep;
      this.byObj.forEach((a) => { a.length = 0; });
      for (const i of keep) this.byObj[i.obj].push(i);

      this.roomIndex = idx; this.room = room;
      const v = room.views[0];
      this.views = [{ x: v.x, y: v.y, w: v.w, h: v.h, pw: v.pw, ph: v.ph, obj: v.obj, bx: v.bx, by: v.by, en: v.en }];
      if (!v.en) this.views[0] = { x: 0, y: 0, w: room.w, h: room.h, pw: room.w, ph: room.h, obj: -1, bx: 0, by: 0, en: 0 };
      this.bgState = room.backs.map((b) => ({ x: b.x, y: b.y }));
      GM.Graphics.resize(this.views[0].pw, this.views[0].ph);

      const existing = new Set(keep.map((i) => i.id));
      for (const p of room.insts) {
        if (existing.has(p.id)) continue;
        const inst = this.create(p.o, p.x, p.y, p.id, p);
        if (inst && p.cc >= 0) this.exec(p.cc, inst, null);
      }
      if (room.cc >= 0) { this.dummy.x = 0; this.dummy.y = 0; this.exec(room.cc, this.dummy, null); }
      this.updateViews();
      this.hooks.roomChanged(idx, room);
    },

    updateViews() {
      const v = this.views[0];
      if (v.obj >= 0) {
        const list = this.instancesOf(v.obj);
        const f = list.find((i) => !i.dead);
        if (f) {
          const bx = Math.min(v.bx, v.w / 2), by = Math.min(v.by, v.h / 2);
          if (f.x - bx < v.x) v.x = f.x - bx;
          if (f.x + bx > v.x + v.w) v.x = f.x + bx - v.w;
          if (f.y - by < v.y) v.y = f.y - by;
          if (f.y + by > v.y + v.h) v.y = f.y + by - v.h;
        }
      }
      v.x = Math.max(0, Math.min(v.x, this.room.w - v.w));
      v.y = Math.max(0, Math.min(v.y, this.room.h - v.h));
    },

    // ---------------------------------------------------------------- step
    step() {
      if (this.ended) return;
      const GMI = GM.Input;
      GMI.beginStep();
      this.frame++;
      let list = this.insts.slice();

      for (const i of list) { i.xprevious = i.x; i.yprevious = i.y; }

      // Begin step
      for (const i of list) if (!i.dead && this.objs[i.obj].hasBegin) this.runEvent(i, 3, 1, null);

      // Alarms
      for (const i of list) {
        if (i.dead) continue;
        const al = i.alarm;
        for (let a = 0; a < 12; a++) {
          if (al[a] > 0) {
            al[a]--;
            if (al[a] === 0) { al[a] = -1; this.runEvent(i, 2, a, null); if (i.dead) break; }
          }
        }
      }

      // Keyboard events
      this._keyEvents(list, 0, (k) => GMI.down.has(k));
      this._keyEvents(list, 1, (k) => GMI.pressed.has(k));
      this._keyEvents(list, 2, (k) => GMI.released.has(k));

      // Step
      for (const i of list) if (!i.dead && this.objs[i.obj].hasStep) this.runEvent(i, 3, 0, null);

      // Movement (gravity, speed)
      for (const i of this.insts) {
        if (i.dead) continue;
        if (i.gravity !== 0) {
          const r = i.gravity_direction * DEG;
          i._h += i.gravity * Math.cos(r);
          i._v -= i.gravity * Math.sin(r);
          if (Math.abs(i._h) < 1e-9) i._h = 0;
          if (Math.abs(i._v) < 1e-9) i._v = 0;
          i._sync();
        }
        if (i._h !== 0 || i._v !== 0) { i.x += i._h; i.y += i._v; }
      }

      // Collision events
      const snap = this.insts.slice();
      for (const i of snap) {
        if (i.dead) continue;
        const o = this.objs[i.obj];
        if (!o.col.length) continue;
        for (const c of o.col) {
          if (i.dead) break;
          const others = this.instancesOf(c.other);
          if (!others.length) continue;
          for (const other of others.slice()) {
            if (i.dead) break;
            if (other.dead || other === i) continue;
            if (this.overlap(i, other)) {
              for (const code of c.codes) { this.exec(code, i, other); if (i.dead) break; }
            }
          }
        }
      }

      // Outside room event
      for (const i of this.insts.slice()) {
        if (i.dead || !this.objs[i.obj].evMap.has(7000)) continue;
        const b = this.bbox(i, i.x, i.y);
        const rw = this.room.w, rh = this.room.h;
        const out = b ? (b[2] <= 0 || b[0] >= rw || b[3] <= 0 || b[1] >= rh) : (i.x < 0 || i.x >= rw || i.y < 0 || i.y >= rh);
        if (out) this.runEvent(i, 7, 0, null);
      }

      // End step
      for (const i of this.insts.slice()) if (!i.dead && this.objs[i.obj].hasEnd) this.runEvent(i, 3, 2, null);

      // Animation
      for (const i of this.insts) {
        if (i.dead || i.image_speed === 0) continue;
        const s = this.sprites[i.sprite_index];
        if (!s) continue;
        const n = s.frames.length;
        i.image_index += i.image_speed;
        if (i.image_index >= n) {
          i.image_index -= n * Math.floor(i.image_index / n);
          this.runEvent(i, 7, 7, null);
        } else if (i.image_index < 0) i.image_index += n;
      }

      // Backgrounds scroll
      this.room.backs.forEach((b, k) => { this.bgState[k].x += b.sx; this.bgState[k].y += b.sy; });

      // cleanup
      if (this.insts.some((i) => i.dead)) this.insts = this.insts.filter((i) => !i.dead);

      this.updateViews();

      if (this.pendingRoom !== null) {
        const r = this.pendingRoom; this.pendingRoom = null;
        this.gotoRoom(r);
      }
    },

    _keyEvents(list, type, test) {
      for (const i of list) {
        if (i.dead) continue;
        const evs = this.objs[i.obj].keyEv[type];
        if (!evs.length) continue;
        for (const e of evs) {
          if (i.dead) break;
          let hit;
          if (e.key === 1) hit = type === 0 ? GM.Input.down.size > 0 : (type === 1 ? GM.Input.pressed.size > 0 : GM.Input.released.size > 0);
          else if (e.key === 0) hit = type === 0 ? GM.Input.down.size === 0 : false;
          else hit = test(e.key);
          if (hit) for (const code of e.codes) { this.exec(code, i, null); if (i.dead) break; }
        }
      }
    },

    // ---------------------------------------------------------------- draw
    draw() {
      const G = GM.Graphics, ctx = G.ctx;
      const v = this.views[0];
      const sx = v.pw / v.w, sy = v.ph / v.h;
      const vx = Math.round(v.x), vy = Math.round(v.y);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = G.css(this.room.col);
      ctx.fillRect(0, 0, G.canvas.width, G.canvas.height);
      ctx.setTransform(sx, 0, 0, sy, -vx * sx, -vy * sy);
      G.color = 0xFFFFFF; G.font = 1; G.alpha = 1;

      const backs = this.room.backs;
      backs.forEach((b, k) => {
        if (b.fg || b.bg < 0) return;
        const st = this.bgState[k];
        G.drawBackground(b.bg, st.x, st.y, b.tx, b.ty, vx, vy, v.w, v.h, this.room.w, this.room.h);
      });

      const list = this.insts.filter((i) => !i.dead && i.visible > 0.5);
      list.sort((a, b) => b.depth - a.depth);
      for (const i of list) {
        if (i.dead) continue;
        const o = this.objs[i.obj];
        if (o.hasDraw) {
          this.runEvent(i, 8, 0, null);
        } else if (i.sprite_index >= 0) {
          G.drawSprite(i.sprite_index, i.image_index, i.x, i.y, i.image_xscale, i.image_yscale, i.image_angle, i.image_blend, i.image_alpha);
        }
      }

      backs.forEach((b, k) => {
        if (!b.fg || b.bg < 0) return;
        const st = this.bgState[k];
        G.drawBackground(b.bg, st.x, st.y, b.tx, b.ty, vx, vy, v.w, v.h, this.room.w, this.room.h);
      });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
  };

  E.BUILT = BUILT;
  E.Inst = Inst;
  E.FIRST_ID = FIRST_ID;
  GM.Engine = E;
})(window.GM = window.GM || {});
