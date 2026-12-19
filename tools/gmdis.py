"""Disassembler for GM bytecode v15.  Usage: python gmdis.py gml_Object_oPlayer_Step_0"""
from gm import *
import struct
OPN={7:'conv',8:'mul',9:'div',0xA:'rem',0xB:'mod',0xC:'add',0xD:'sub',0xE:'and',0xF:'or',0x10:'xor',0x11:'neg',0x12:'not',0x13:'shl',0x14:'shr',0x15:'cmp',0x45:'pop',0x84:'pushi',0x86:'dup',0x9C:'ret',0x9D:'exit',0x9E:'popz',0xB6:'b',0xB7:'bt',0xB8:'bf',0xBA:'pushenv',0xBB:'popenv',0xC0:'push',0xC1:'pushloc',0xC2:'pushglb',0xC3:'pushbltn',0xD9:'call',0xFF:'break'}
CMP={1:'<',2:'<=',3:'==',4:'!=',5:'>=',6:'>'}
TY={0:'d',1:'f',2:'i',3:'l',4:'b',5:'v',6:'s',15:'i16'}
def sx(v,b): 
    return v-(1<<b) if v&(1<<(b-1)) else v
def decode(ci):
    nm,st,ln=CODES[ci]
    out=[];a=st;end=st+ln
    while a<end:
        w=u32(a);op=(w>>24)&0xFF;t1=(w>>16)&0xF;t2=(w>>20)&0xF
        ins={'a':a-st,'op':OPN.get(op,hex(op)),'t1':TY.get(t1,t1),'t2':TY.get(t2,t2)}
        sz=4
        if op==0x15: ins['cmp']=CMP[(w>>8)&0xFF]
        elif op in (0xB6,0xB7,0xB8,0xBA,0xBB):
            o=w&0xFFFFFF
            if op==0xBB and o==0xF00000: ins['magic']=1
            else:
                o=w&0x7FFFFF
                if o&0x400000:o-=0x800000
                ins['off']=o*4  # relative bytes
        elif op==0x84: ins['v']=sx(w&0xFFFF,16)
        elif op==0x86: ins['ex']=w&0xFF; 
        elif op in (0xC0,0xC1,0xC2,0xC3,0x45):
            if op==0x45 or t1==5:
                ins['inst']=sx(w&0xFFFF,16)
            if op==0xC0 and t1==15: ins['v']=sx(w&0xFFFF,16)
            elif t1==5 or op==0x45 and False:
                pass
            if op==0x45 or t1==5:
                if op==0x45 and t1 not in (5,):
                    pass
        if op==0xC0 or op in(0xC1,0xC2,0xC3):
            if t1==0: ins['v']=struct.unpack_from('<d',D,a+4)[0];sz=12
            elif t1==1: ins['v']=struct.unpack_from('<f',D,a+4)[0];sz=8
            elif t1==2: ins['v']=i32(a+4);sz=8
            elif t1==3: ins['v']=struct.unpack_from('<q',D,a+4)[0];sz=12
            elif t1==4: ins['v']=bool(u32(a+4));sz=8
            elif t1==5:
                vi,fl=VREF[a+4];ins['var']=VARS[vi][0];ins['vflag']=fl;sz=8
            elif t1==6: ins['v']=STR[u32(a+4)];sz=8
            elif t1==15: pass
        elif op==0x45:
            vi,fl=VREF[a+4];ins['var']=VARS[vi][0];ins['vflag']=fl;sz=8
        elif op==0xD9:
            ins['argc']=w&0xFFFF; ins['fn']=FUNCS[FREF[a+4]];sz=8
        out.append((ins,sz));a+=sz
    return out
def text(ci):
    r=[]
    for ins,sz in decode(ci):
        r.append(' '.join(f'{k}={v!r}' if k!='op' else v for k,v in ins.items() if k!='a'). rjust(0))
    return '\n'.join(f"{ins['a']:5d}: "+' '.join(str(ins[k]) if k=='op' else f'{k}={ins[k]!r}' for k in ins if k!='a') for ins,sz in decode(ci))
if __name__=='__main__':
    import sys
    for n in sys.argv[1:]:
        ci=[i for i,c in enumerate(CODES) if c[0]==n][0]
        print('==',n);print(text(ci))
