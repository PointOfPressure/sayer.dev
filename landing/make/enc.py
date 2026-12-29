import os,glob,gzip,struct
import numpy as np
from PIL import Image
fs=sorted(glob.glob(os.path.expanduser('~/dev/casio-unlocked/render/scr/track/*.png')))
A=np.stack([np.asarray(Image.open(f).convert('RGB')) for f in fs]).astype(np.uint32)
key=(A[...,0]<<16)|(A[...,1]<<8)|A[...,2]
u,cnt=np.unique(key,return_counts=True);print('frames',len(fs),'colours',len(u))
if len(u)>256:
    # most common colours first, the rest go to the nearest of a median cut
    uniq=np.stack([(u>>16)&255,(u>>8)&255,u&255],1).astype(np.uint8)
    rep=np.repeat(uniq,np.minimum(np.maximum(1,(np.sqrt(cnt)/6).astype(int)),4000),axis=0)
    q=Image.fromarray(rep[None]).quantize(256,Image.Quantize.MEDIANCUT);pal=np.array(q.getpalette()[:768],np.int32).reshape(-1,3)
    top=np.argsort(-cnt)[:96];pal[:96]=uniq[top]
    d=((uniq[:,None].astype(np.int32)-pal[None])**2).sum(2);m=d.argmin(1);print('worst',int(np.sqrt(d.min(1).max())),'mean err',float((np.sqrt(d.min(1))*cnt).sum()/cnt.sum()))
else: pal=np.zeros((256,3),np.int32);pal[:len(u)]=np.stack([(u>>16)&255,(u>>8)&255,u&255],1);m=np.arange(len(u))
I=m[np.searchsorted(u,key)].astype(np.uint8)
n,h,w=I.shape;out=bytearray(struct.pack('<HHH',n,w,h)+pal.astype(np.uint8).tobytes());prev=None
for f in I:
    rows=[]
    for y in range(h):
        c=np.arange(w) if prev is None else np.nonzero(f[y]!=prev[y])[0]
        if len(c): x0,x1=int(c[0]),int(c[-1])+1;rows.append(struct.pack('<BHH',y,x0,x1-x0)+f[y,x0:x1].tobytes())
    out+=struct.pack('<H',len(rows))+b''.join(rows);prev=f
g=gzip.compress(bytes(out),9);open('./pub/screen.gzb','wb').write(g);print('raw',len(out),'gz',len(g))
