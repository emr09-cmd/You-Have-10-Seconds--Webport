"""Extracts everything the web port needs from the original data.win:

  assets/atlas0.png        texture page (all sprites / backgrounds / fonts)
  assets/audio/*.wav|ogg   sounds (music is converted to .ogg with ffmpeg)
  js/gamedata.js           sprites, objects, rooms, fonts, sound table and the
                           original GML bytecode as JSON

Usage:  python tools/export.py            (data.win is expected two folders up,
                                           or set GM_DATA_WIN)
"""
import json, os, shutil, struct, subprocess

from gm import *          # parser primitives (chunks, u32, S, ...)
from gmdis import decode  # bytecode decoder

OUT = os.path.normpath(os.path.join(HERE, '..'))
ASSETS = os.path.join(OUT, 'assets')
AUDIO = os.path.join(ASSETS, 'audio')
os.makedirs(AUDIO, exist_ok=True)
os.makedirs(os.path.join(OUT, 'js'), exist_ok=True)


def plist(p):
    c = u32(p)
    return [u32(p + 4 + 4 * i) for i in range(c)]


def chunk_ptrs(name):
    return plist(chunks[name][0])


# ---- texture page items ------------------------------------------------------
tp = chunk_ptrs('TPAG')
TPI = {p: i for i, p in enumerate(tp)}
tpag = []
for p in tp:
    f = struct.unpack_from('<11H', D, p)
    tpag.append(dict(sx=f[0], sy=f[1], sw=f[2], sh=f[3], tx=f[4], ty=f[5], tw=f[6], th=f[7], bw=f[8], bh=f[9], tex=f[10]))

# ---- sprites -----------------------------------------------------------------
sprites = []
for p in chunk_ptrs('SPRT'):
    nm = S(u32(p))
    w, h, ml, mr, mb, mt, tr, sm, pre, bm, sep, ox, oy = [i32(p + 4 + 4 * i) for i in range(13)]
    n = u32(p + 56)
    frames = [TPI[u32(p + 60 + 4 * i)] for i in range(n)]
    sprites.append(dict(name=nm, w=w, h=h, l=ml, r=mr, b=mb, t=mt, bbm=bm, sep=sep, ox=ox, oy=oy, frames=frames))

# ---- backgrounds / fonts -----------------------------------------------------
bgs = [dict(name=S(u32(p)), tpag=TPI[u32(p + 16)]) for p in chunk_ptrs('BGND')]
fonts = []
for p in chunk_ptrs('FONT'):
    glyphs = []
    for g in plist(p + 40):
        glyphs.append(list(struct.unpack_from('<5Hhh', D, g)))
    fonts.append(dict(name=S(u32(p)), disp=S(u32(p + 4)), size=u32(p + 8), bold=u32(p + 12), italic=u32(p + 16),
                      rs=u16(p + 20), re=u32(p + 24), tpag=TPI[u32(p + 28)], sx=f32(p + 32), sy=f32(p + 36), glyphs=glyphs))

# ---- sounds ------------------------------------------------------------------
sounds = [dict(name=S(u32(p)), flags=u32(p + 4), type=S(u32(p + 8)), file=S(u32(p + 12)), vol=f32(p + 20))
          for p in chunk_ptrs('SOND')]

# ---- objects -----------------------------------------------------------------
objs = []
for p in chunk_ptrs('OBJT'):
    nm = S(u32(p))
    spr, vis, sol, dep, per, par, mask = [i32(p + 4 + 4 * i) for i in range(7)]
    nvert = i32(p + 64)
    evl = plist(p + 32 + 4 * 12 + nvert * 8)
    events = []
    for et, ep in enumerate(evl):
        for e in plist(ep):
            sub = u32(e)
            for a in plist(e + 4):
                events.append(dict(t=et, s=sub, code=i32(a + 32)))
    objs.append(dict(name=nm, spr=spr, vis=vis, sol=sol, dep=dep, per=per, par=par, mask=mask, ev=events))

# ---- rooms -------------------------------------------------------------------
rooms = []
for p in chunk_ptrs('ROOM'):
    w, h, spd, per, col, dbc = [u32(p + 8 + 4 * i) for i in range(6)]
    cc = i32(p + 8 + 4 * 6)
    backs = []
    for b in plist(u32(p + 40)):
        f = [i32(b + 4 * i) for i in range(10)]
        if f[0]:
            backs.append(dict(en=f[0], fg=f[1], bg=f[2], x=f[3], y=f[4], tx=f[5], ty=f[6], sx=f[7], sy=f[8], stretch=f[9]))
    views = []
    for v in plist(u32(p + 44))[:1]:
        f = [i32(v + 4 * i) for i in range(14)]
        views.append(dict(en=f[0], x=f[1], y=f[2], w=f[3], h=f[4], px=f[5], py=f[6], pw=f[7], ph=f[8], bx=f[9], by=f[10], hs=f[11], vs=f[12], obj=f[13]))
    insts = []
    for o in plist(u32(p + 48)):
        x, y, oid, iid, code = [i32(o + 4 * i) for i in range(5)]
        sx, sy = struct.unpack_from('<ff', D, o + 20)
        insts.append(dict(x=x, y=y, o=oid, id=iid, cc=code, sx=sx, sy=sy, col=u32(o + 28), rot=f32(o + 32)))
    rooms.append(dict(name=S(u32(p)), w=w, h=h, spd=spd, per=per, col=col, dbc=dbc, cc=cc,
                      backs=backs, views=views, insts=insts, tiles=[]))

# ---- bytecode ----------------------------------------------------------------
codes = []
for i, (nm, st, ln) in enumerate(CODES):
    ins = decode(i)
    idx = {d['a']: k for k, (d, sz) in enumerate(ins)}
    prog = []
    for d, sz in ins:
        e = {'o': d['op']}
        for key in ('t1', 't2', 'cmp', 'v', 'var', 'inst', 'vflag', 'argc', 'fn'):
            if key in d:
                e[{'t1': 'a', 't2': 'b'}.get(key, key)] = d[key]
        if 'off' in d:
            e['j'] = idx.get(d['a'] + d['off'], len(ins))
        if 'magic' in d:
            e['magic'] = 1
        prog.append(e)
    codes.append(dict(name=nm, p=prog))

# ---- texture atlas -----------------------------------------------------------
tb, _ = chunks['TXTR']
entry = u32(tb + 4)
png = D[u32(entry + 4):]
assert png[:8] == b'\x89PNG\r\n\x1a\n'
with open(os.path.join(ASSETS, 'atlas0.png'), 'wb') as fh:
    fh.write(png[:png.index(b'IEND') + 8])

# ---- audio ---------------------------------------------------------------------
FF = shutil.which('ffmpeg') or os.environ.get('FFMPEG')
ab, _ = chunks['AUDO']
k = 0
for s in sounds:
    if s['file'].endswith('.wav'):                      # embedded in data.win
        p = u32(ab + 4 + 4 * k); k += 1
        data = D[p + 4:p + 4 + u32(p)]
        if s['name'].startswith('mus_') and FF:         # music -> ogg (smaller, seamless loops)
            tmp = os.path.join(OUT, 'tools', '_tmp.wav')
            with open(tmp, 'wb') as fh: fh.write(data)
            subprocess.run([FF, '-y', '-loglevel', 'error', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '5',
                            os.path.join(AUDIO, s['name'] + '.ogg')], check=True)
            os.remove(tmp)
            s['ext'] = 'ogg'
        else:
            with open(os.path.join(AUDIO, s['name'] + '.wav'), 'wb') as fh: fh.write(data)
            s['ext'] = 'wav'
    else:                                               # external file next to data.win
        shutil.copy(os.path.join(os.path.dirname(DATA_WIN), s['file']), os.path.join(AUDIO, s['name'] + '.ogg'))
        s['ext'] = 'ogg'

# ---- gamedata.js -----------------------------------------------------------------
payload = dict(sprites=sprites, bgs=bgs, fonts=fonts, sounds=sounds, objs=objs, rooms=rooms, codes=codes, tpag=tpag)
with open(os.path.join(OUT, 'js', 'gamedata.js'), 'w') as fh:
    fh.write('/* Generated from data.win by tools/export.py - original game data (rooms, objects, sprites, bytecode). */\n')
    fh.write('window.GAMEDATA=' + json.dumps(payload, separators=(',', ':')) + ';\n')
print('exported', len(sprites), 'sprites', len(objs), 'objects', len(rooms), 'rooms', len(codes), 'scripts', len(sounds), 'sounds')
