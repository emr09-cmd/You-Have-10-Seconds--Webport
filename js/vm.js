/* Interpreter for the original GameMaker: Studio (bytecode v15) programs + the builtin function library. */
(function (GM) {
  'use strict';

  // ---- opcode kinds -------------------------------------------------------
  const K = {
    PUSHC: 1, PUSHV: 2, POPV: 3, CONVB: 4, ADD: 5, SUB: 6, MUL: 7, DIV: 8, MOD: 9, NEG: 10, NOT: 11, CMP: 12,
    CALL: 13, POPZ: 14, B: 15, BT: 16, BF: 17, PUSHENV: 18, POPENV: 19, NOP: 20, AND: 21, OR: 22, XOR: 23,
    SHL: 24, SHR: 25, DUP: 26, RET: 27, EXIT: 28,
  };
  const CMPK = { '<': 1, '<=': 2, '==': 3, '!=': 4, '>=': 5, '>': 6 };
  const OPMAP = {
    add: K.ADD, sub: K.SUB, mul: K.MUL, div: K.DIV, mod: K.MOD, rem: K.MOD, neg: K.NEG, not: K.NOT, and: K.AND,
    or: K.OR, xor: K.XOR, shl: K.SHL, shr: K.SHR, cmp: K.CMP, popz: K.POPZ, b: K.B, bt: K.BT, bf: K.BF,
    pushenv: K.PUSHENV, popenv: K.POPENV, ret: K.RET, exit: K.EXIT, dup: K.DUP,
  };

  const FN = {};         // builtin functions: (ctx, ...args) => value
  const warned = new Set();

  function compileAll(codes) {
    for (const c of codes) {
      c.ins = c.p.map((e) => {
        const o = { k: 0, v: 0, j: e.j === undefined ? -1 : e.j, name: e.var, inst: e.inst, vflag: e.vflag, argc: e.argc, magic: !!e.magic };
        switch (e.o) {
          case 'push': case 'pushglb': case 'pushloc': case 'pushbltn':
            if (e.a === 'v') o.k = K.PUSHV; else { o.k = K.PUSHC; o.v = e.v; }
            break;
          case 'pushi': o.k = K.PUSHC; o.v = e.v; break;
          case 'pop': o.k = K.POPV; break;
          case 'conv': o.k = e.b === 'b' ? K.CONVB : K.NOP; break;
          case 'call': o.k = K.CALL; o.fn = FN[e.fn]; o.fname = e.fn; break;
          default: o.k = OPMAP[e.o]; if (e.o === 'cmp') o.v = CMPK[e.cmp];
        }
        if (!o.k) throw new Error('Unsupported opcode ' + e.o);
        return o;
      });
      delete c.p;
    }
  }

  // ---- variable access ------------------------------------------------------
  function readInst(inst, name, idx) {
    switch (name) {
      case 'alarm': return inst.alarm[idx | 0];
      case 'view_xview': return GM.Engine.views[idx | 0] ? GM.Engine.views[idx | 0].x : 0;
      case 'view_yview': return GM.Engine.views[idx | 0] ? GM.Engine.views[idx | 0].y : 0;
      case 'view_wview': return GM.Engine.views[idx | 0] ? GM.Engine.views[idx | 0].w : 0;
      case 'view_hview': return GM.Engine.views[idx | 0] ? GM.Engine.views[idx | 0].h : 0;
      case 'room_width': return GM.Engine.room.w;
      case 'room_height': return GM.Engine.room.h;
    }
    if (GM.Engine.BUILT.has(name)) return inst[name];
    const v = inst.vars[name];
    return v === undefined ? 0 : v;
  }

  function writeInst(inst, name, val, idx) {
    if (name === 'alarm') { inst.alarm[idx | 0] = val; return; }
    if (name === 'view_xview') { GM.Engine.views[idx | 0].x = val; return; }
    if (name === 'view_yview') { GM.Engine.views[idx | 0].y = val; return; }
    if (GM.Engine.BUILT.has(name)) { inst[name] = val; return; }
    inst.vars[name] = val;
  }

  function fmtNum(v) {
    if (typeof v === 'string') return v;
    if (Number.isInteger(v)) return String(v);
    let s = v.toFixed(2);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s;
  }

  // ---- the interpreter ------------------------------------------------------
  function run(code, self, other) {
    const E = GM.Engine;
    const ins = code.ins;
    const n = ins.length;
    const stack = [];
    const envs = [];
    const locals = Object.create(null);
    const ctx = { self, other };
    let pc = 0;
    let guard = 0;

    const target = (spec) => {
      // returns list of instances for a read/write target
      return E.resolve(spec, ctx);
    };

    while (pc < n) {
      if (++guard > 5000000) throw new Error('script ran too long: ' + code.name);
      const I = ins[pc];
      switch (I.k) {
        case K.PUSHC: stack.push(I.v); pc++; break;
        case K.PUSHV: {
          let spec = I.inst, idx = 0;
          if (I.vflag === 0) { idx = stack.pop(); spec = stack.pop(); }
          let val;
          if (spec === -1) val = readInst(ctx.self, I.name, idx);
          else if (spec === -5) { const g = E.globals[I.name]; val = g === undefined ? 0 : g; }
          else if (spec === -7) { const l = locals[I.name]; val = l === undefined ? 0 : l; }
          else if (spec === -2) val = ctx.other ? readInst(ctx.other, I.name, idx) : 0;
          else {
            const t = target(spec);
            val = t.length ? readInst(t[0], I.name, idx) : 0;
          }
          stack.push(val); pc++; break;
        }
        case K.POPV: {
          let spec = I.inst, idx = 0;
          if (I.vflag === 0) { idx = stack.pop(); spec = stack.pop(); }
          const val = stack.pop();
          if (spec === -1) writeInst(ctx.self, I.name, val, idx);
          else if (spec === -5) E.globals[I.name] = val;
          else if (spec === -7) locals[I.name] = val;
          else if (spec === -2) { if (ctx.other) writeInst(ctx.other, I.name, val, idx); }
          else for (const t of target(spec)) writeInst(t, I.name, val, idx);
          pc++; break;
        }
        case K.CONVB: { const v = stack.pop(); stack.push(v > 0.5 ? 1 : 0); pc++; break; }
        case K.NOP: pc++; break;
        case K.ADD: { const b = stack.pop(), a = stack.pop(); stack.push(a + b); pc++; break; }
        case K.SUB: { const b = stack.pop(), a = stack.pop(); stack.push(a - b); pc++; break; }
        case K.MUL: { const b = stack.pop(), a = stack.pop(); stack.push(a * b); pc++; break; }
        case K.DIV: { const b = stack.pop(), a = stack.pop(); stack.push(a / b); pc++; break; }
        case K.MOD: { const b = stack.pop(), a = stack.pop(); stack.push(a % b); pc++; break; }
        case K.AND: { const b = stack.pop(), a = stack.pop(); stack.push(a & b); pc++; break; }
        case K.OR: { const b = stack.pop(), a = stack.pop(); stack.push(a | b); pc++; break; }
        case K.XOR: { const b = stack.pop(), a = stack.pop(); stack.push(a ^ b); pc++; break; }
        case K.SHL: { const b = stack.pop(), a = stack.pop(); stack.push(a << b); pc++; break; }
        case K.SHR: { const b = stack.pop(), a = stack.pop(); stack.push(a >> b); pc++; break; }
        case K.NEG: stack.push(-stack.pop()); pc++; break;
        case K.NOT: stack.push(stack.pop() > 0.5 ? 0 : 1); pc++; break;
        case K.DUP: stack.push(stack[stack.length - 1]); pc++; break;
        case K.CMP: {
          const b = stack.pop(), a = stack.pop();
          let r;
          const num = typeof a === 'number' && typeof b === 'number';
          switch (I.v) {
            case 1: r = a < b; break;
            case 2: r = a <= b + (num ? 1e-6 : 0); break;
            case 3: r = num ? Math.abs(a - b) < 1e-6 : a === b; break;
            case 4: r = num ? Math.abs(a - b) >= 1e-6 : a !== b; break;
            case 5: r = a >= b - (num ? 1e-6 : 0); break;
            default: r = a > b;
          }
          stack.push(r ? 1 : 0); pc++; break;
        }
        case K.CALL: {
          const args = new Array(I.argc);
          for (let i = 0; i < I.argc; i++) args[i] = stack.pop();
          let r = 0;
          if (I.fn) {
            r = I.fn(ctx, ...args);
            if (r === undefined || r === null) r = 0;
            else if (r === true) r = 1; else if (r === false) r = 0;
          } else if (!warned.has(I.fname)) { warned.add(I.fname); console.warn('Unimplemented function', I.fname); }
          stack.push(r); pc++; break;
        }
        case K.POPZ: stack.pop(); pc++; break;
        case K.B: pc = I.j; break;
        case K.BT: pc = stack.pop() > 0.5 ? I.j : pc + 1; break;
        case K.BF: pc = stack.pop() > 0.5 ? pc + 1 : I.j; break;
        case K.PUSHENV: {
          const spec = stack.pop();
          const list = target(spec);
          if (!list.length) { pc = I.j + 1; break; }
          envs.push({ list, i: 0, self: ctx.self, other: ctx.other });
          ctx.other = ctx.self; ctx.self = list[0];
          pc++; break;
        }
        case K.POPENV: {
          const env = envs[envs.length - 1];
          if (!env) { pc++; break; }
          if (I.magic) { ctx.self = env.self; ctx.other = env.other; envs.pop(); pc++; break; }
          env.i++;
          while (env.i < env.list.length && env.list[env.i].dead) env.i++;
          if (env.i < env.list.length) { ctx.self = env.list[env.i]; ctx.other = env.self; pc = I.j; }
          else { ctx.self = env.self; ctx.other = env.other; envs.pop(); pc++; }
          break;
        }
        case K.RET: return stack.pop();
        case K.EXIT: return 0;
        default: throw new Error('bad opcode kind ' + I.k);
      }
    }
    return 0;
  }

  // ---- builtin function library ---------------------------------------------
  const E = () => GM.Engine;
  const G = () => GM.Graphics;
  const A = () => GM.Audio;
  const DIRMAP = [225, 270, 315, 180, -1, 0, 135, 90, 45];
  const ini = { data: {}, open: false };

  function loadIni() {
    try { ini.data = JSON.parse(localStorage.getItem('y10s.Game.ini') || '{}'); } catch (e) { ini.data = {}; }
  }
  function saveIni() {
    try { localStorage.setItem('y10s.Game.ini', JSON.stringify(ini.data)); } catch (e) { /* storage unavailable */ }
  }

  Object.assign(FN, {
    // --- drawing
    draw_set_font: (c, f) => { G().font = Math.floor(f); },
    draw_set_colour: (c, col) => { G().color = col & 0xFFFFFF; },
    draw_set_color: (c, col) => { G().color = col & 0xFFFFFF; },
    draw_set_alpha: (c, a) => { G().alpha = a; },
    draw_text: (c, x, y, s) => { G().drawText(x, y, typeof s === 'string' ? s : fmtNum(s)); },
    draw_sprite: (c, spr, sub, x, y) => { G().drawSprite(Math.floor(spr), sub, x, y, 1, 1, 0, 0xFFFFFF, 1); },
    draw_sprite_ext: (c, spr, sub, x, y, xs, ys, rot, col, a) => { G().drawSprite(Math.floor(spr), sub, x, y, xs, ys, rot, col & 0xFFFFFF, a); },
    font_add_sprite: (c, spr, first, prop, sep) => G().addSpriteFont(Math.floor(spr), Math.floor(first), prop > 0.5, sep),

    // --- audio
    audio_play_sound: (c, snd, prio, loop) => A().play(snd, loop > 0.5),
    audio_stop_sound: (c, snd) => { A().stop(snd); },
    audio_stop_all: () => { A().stopAll(); },
    action_sound: (c, snd, loop) => { A().play(snd, loop > 0.5); },
    action_end_sound: (c, snd) => { A().stop(snd); },

    // --- instances
    instance_create: (c, x, y, obj) => { const i = E().create(Math.floor(obj), x, y); return i ? i.id : -4; },
    instance_destroy: (c) => { E().destroy(c.self); },
    instance_exists: (c, obj) => {
      obj = Math.floor(obj);
      if (obj >= E().FIRST_ID) return E().byId(obj) ? 1 : 0;
      if (obj === -3) return E().insts.some((i) => !i.dead) ? 1 : 0;
      return E().instancesOf(obj).some((i) => !i.dead) ? 1 : 0;
    },
    place_meeting: (c, x, y, obj) => (E().placeMeeting(c.self, x, y, obj) ? 1 : 0),
    place_free: (c, x, y) => (E().placeFree(c.self, x, y) ? 1 : 0),

    // --- input
    keyboard_check: (c, k) => (GM.Input.down.has(Math.floor(k)) ? 1 : 0),
    keyboard_check_pressed: (c, k) => (GM.Input.pressed.has(Math.floor(k)) ? 1 : 0),
    keyboard_check_released: (c, k) => (GM.Input.released.has(Math.floor(k)) ? 1 : 0),
    keyboard_key_press: (c, k) => { GM.Input.keyDown(Math.floor(k)); },
    keyboard_key_release: (c, k) => { GM.Input.keyUp(Math.floor(k)); },
    gamepad_button_check: (c, d, b) => GM.Input.gpButton('down', b),
    gamepad_button_check_pressed: (c, d, b) => GM.Input.gpButton('pressed', b),
    gamepad_button_check_released: (c, d, b) => GM.Input.gpButton('released', b),
    gamepad_axis_value: (c, d, a) => GM.Input.gpAxis(a),

    // --- math
    random: (c, n) => Math.random() * n,
    random_range: (c, a, b) => a + Math.random() * (b - a),
    sign: (c, v) => (v > 0 ? 1 : v < 0 ? -1 : 0),
    choose: (c, ...a) => a[Math.floor(Math.random() * a.length)],
    string: (c, v) => fmtNum(v),

    // --- game / room
    room_goto: (c, r) => { E().pendingRoom = Math.floor(r); },
    room_restart: () => { E().pendingRoom = E().roomIndex; },
    game_end: () => { E().ended = true; E().hooks.gameEnd(); },
    window_set_size: (c, w, h) => { E().hooks.windowSize(w, h); },

    // --- ini file (stored in localStorage)
    ini_open: () => { loadIni(); ini.open = true; },
    ini_close: () => { saveIni(); ini.open = false; },
    ini_write_real: (c, sec, key, v) => { (ini.data[sec] = ini.data[sec] || {})[key] = v; },
    ini_read_real: (c, sec, key, def) => {
      const s = ini.data[sec];
      if (s && s[key] !== undefined) return Number(s[key]);
      return def;
    },

    // --- Drag & Drop actions
    action_set_relative: (c, r) => { E().relative = r > 0.5; },
    action_create_object: (c, obj, x, y) => {
      if (E().relative) { x += c.self.x; y += c.self.y; }
      E().create(Math.floor(obj), x, y);
    },
    action_change_object: (c, obj, perform) => { E().changeObject(c.self, Math.floor(obj), perform > 0.5); },
    action_kill_object: (c) => { E().destroy(c.self); },
    action_end_game: () => { E().ended = true; E().hooks.gameEnd(); },
    action_another_room: (c, r) => { E().pendingRoom = Math.floor(r); },
    action_set_alarm: (c, v, a) => {
      a = Math.floor(a);
      c.self.alarm[a] = E().relative ? c.self.alarm[a] + v : v;
    },
    action_set_gravity: (c, dir, g) => {
      const s = c.self;
      if (E().relative) { s.gravity_direction += dir; s.gravity += g; } else { s.gravity_direction = dir; s.gravity = g; }
    },
    action_move: (c, dirs, speed) => {
      const opts = [];
      for (let i = 0; i < 9 && i < dirs.length; i++) if (dirs[i] === '1') opts.push(i);
      if (!opts.length) return;
      const pick = DIRMAP[opts[Math.floor(Math.random() * opts.length)]];
      const s = c.self;
      if (pick < 0) { s.speed = 0; return; }
      const spd = E().relative ? s.speed + speed : speed;
      s._dir = pick; s._spd = spd; s._apply();
    },
  });

  GM.VM = { run, compileAll, FN, K, fmtNum };
})(window.GM = window.GM || {});
