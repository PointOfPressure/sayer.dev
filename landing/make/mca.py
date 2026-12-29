import zlib,struct,os,glob,gzip,io
import numpy as np
def nbt(b):
    p=[0]
    def u(f,n):
        v=struct.unpack_from('>'+f,b,p[0])[0];p[0]+=n;return v
    def s():
        n=u('H',2);v=b[p[0]:p[0]+n].decode('utf8','replace');p[0]+=n;return v
    def pay(t):
        if t==1:return u('b',1)
        if t==2:return u('h',2)
        if t==3:return u('i',4)
        if t==4:return u('q',8)
        if t==5:return u('f',4)
        if t==6:return u('d',8)
        if t in(7,11,12):
            n=u('i',4);d,z={7:('>i1',1),11:('>i4',4),12:('>u8',8)}[t];v=np.frombuffer(b,d,n,p[0]);p[0]+=n*z;return v
        if t==8:return s()
        if t==9:
            k=u('b',1);n=u('i',4);return [pay(k) for _ in range(n)]
        if t==10:
            o={}
            while 1:
                k=u('b',1)
                if k==0:return o
                n=s();o[n]=pay(k)
    t=u('b',1);s();return pay(t)
class World:
    def __init__(w,d): w.d=d;w.f={};w.c={}
    def st(w,x):
        if isinstance(x,dict) and '' in x:x=x['']
        if isinstance(x,str):return (x.split(':')[-1],{})
        n=x.get('Name') or x.get('name') or x.get('id');
        if n is None:raise Exception('palette entry '+repr(x)[:200])
        return (n.split(':')[-1],x.get('Properties') or x.get('properties') or {})
    def chunk(w,cx,cz):
        if (cx,cz) in w.c:return w.c[cx,cz]
        r=(cx>>5,cz>>5)
        if r not in w.f:
            q=w.d+'/r.%d.%d.mca'%r;w.f[r]=open(q,'rb').read() if os.path.exists(q) else b''
        b=w.f[r];o=None
        if len(b)>=8192:
            i=((cx&31)+(cz&31)*32)*4;e=struct.unpack_from('>I',b,i)[0]
            if e:
                a=(e>>8)*4096;n,k=struct.unpack_from('>IB',b,a);z=b[a+5:a+4+n]
                try:o=nbt(zlib.decompress(z) if k==2 else gzip.decompress(z) if k==1 else z)
                except Exception as x:o=None
        if o is not None and o.get('Status','').split(':')[-1] not in('full',''):o=None
        if o is not None:
            S={}
            for s in o.get('sections',[]):
                bs=s.get('block_states')
                if not bs:continue
                pal=[w.st(x) for x in bs['palette']]
                if len(pal)==1:idx=np.zeros(4096,int)
                else:
                    bits=max(4,(len(pal)-1).bit_length());per=64//bits;L=bs['data'].astype(np.uint64);sh=np.arange(per,dtype=np.uint64)*np.uint64(bits);idx=((L[:,None]>>sh)&np.uint64((1<<bits)-1)).reshape(-1)[:4096].astype(int)
                S[s['Y']]=(pal,idx.reshape(16,16,16))
            o=S
        w.c[cx,cz]=o;return o
    def get(w,x,y,z):
        c=w.chunk(x>>4,z>>4)
        if not c or (y>>4) not in c:return ('air',{})
        p,i=c[y>>4];return p[i[y&15,z&15,x&15]]
