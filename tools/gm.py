"""Minimal reader for GameMaker: Studio 1.x data.win (bytecode v15) files."""
import struct, sys, os
HERE = os.path.dirname(os.path.abspath(__file__))
DATA_WIN = os.environ.get('GM_DATA_WIN', os.path.join(HERE, '..', '..', 'data.win'))
D = open(DATA_WIN, 'rb').read()
def u32(p): return struct.unpack_from('<I',D,p)[0]
def i32(p): return struct.unpack_from('<i',D,p)[0]
def u16(p): return struct.unpack_from('<H',D,p)[0]
def f32(p): return struct.unpack_from('<f',D,p)[0]
def cstr(p):
    e=D.index(b'\0',p); return D[p:e].decode('utf8','replace')
chunks={}
p=8
while p<len(D):
    n=D[p:p+4].decode();l=u32(p+4);chunks[n]=(p+8,l);p+=8+l
def ptrlist(name):
    b,l=chunks[name]; c=u32(b); return [u32(b+4+4*i) for i in range(c)]

S=cstr
strg_b,_=chunks['STRG']
STR=[cstr(u32(strg_b+4+4*i)+4) for i in range(u32(strg_b))]
vb,vl=chunks['VARI']
VARS=[];VREF={}
q=vb+12
for i in range((vl-12)//20):
    nm=S(u32(q)); it=i32(q+4); vid=i32(q+8); occ=u32(q+12); first=u32(q+16)
    VARS.append((nm,it,vid))
    if occ>0:
        a=first
        for k in range(occ):
            w=u32(a+4)
            VREF[a+4]=(i,(w>>27)&0x1F)
            a+=4+ (w&0x07FFFFFF)
            a-=4  # delta is relative to operand address
    q+=20
fb,fl=chunks['FUNC']
nf=u32(fb);q=fb+4;FUNCS=[];FREF={}
for i in range(nf):
    nm=S(u32(q)); occ=u32(q+4); first=u32(q+8); FUNCS.append(nm)
    a=first
    for k in range(occ):
        w=u32(a+4); FREF[a+4]=i; a+=(w&0x07FFFFFF)
    q+=12
cb,cl=chunks['CODE']
CODES=[]
for i in range(u32(cb)):
    p=u32(cb+4+4*i)
    nm=S(u32(p)); ln=u32(p+4); off=i32(p+12); st=p+12+off
    CODES.append((nm,st,ln))
