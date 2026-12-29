import sys,os,glob;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)));from mca import *;from PIL import Image
from multiprocessing import Pool
H=os.path.expanduser('~/dev/tint/');WS={'hero':H+'hero-gd/saves/Hires','show':H+'showcase-gd/saves/Show','hires':H+'hires-gd/saves/Hires'}
CL={'grass_block':1,'snow':2,'snow_block':2,'powder_snow':2,'water':3,'red_mushroom_block':4,'brown_mushroom_block':5,'sand':7,'stone':8,'gravel':8,'packed_ice':9,'ice':9,'moss_block':1,'podzol':1,'mycelium':10,'clay':8,'pink_petals':11,'pumpkin':11,'melon':11,'bee_nest':11}
FL={'poppy','dandelion','oxeye_daisy','cornflower','allium','azure_bluet','blue_orchid','lily_of_the_valley','red_tulip','pink_tulip','orange_tulip','white_tulip','peony','rose_bush','lilac','pink_petals','wildflowers'}
GR={'grass_block','dirt','stone','snow_block','powder_snow','packed_ice','podzol','coarse_dirt','gravel','mycelium','ice','andesite','granite','diorite','tuff','calcite','moss_block','clay','sand','sandstone','terracotta','pale_moss_block'}
def one(a):
    n,rx,rz=a;w=World(WS[n]+'/dimensions/minecraft/overworld/region');K=np.zeros((512,512),'uint8');G=np.full((512,512),-99,'int16')
    for cz in range(32):
        for cx in range(32):
            ch=w.chunk(rx*32+cx,rz*32+cz);w.c.clear()
            if not ch:continue
            k=np.zeros((16,16),'uint8');g=np.full((16,16),-99,'int16')
            for s in sorted(ch,reverse=True):
                p,i=ch[s];cls=np.array([0 if b[0] in('air','cave_air','light') else 6 if b[0].endswith('_leaves') else 12 if b[0]=='cherry_leaves' else CL.get(b[0],11 if b[0] in FL else 0) for b in p],'uint8');gr=np.array([b[0] in GR or b[0]=='water' for b in p])
                c=cls[i];q=gr[i]
                for y in range(15,-1,-1):
                    m=(k==0)&(c[y]>0);k[m]=c[y][m];m=(g==-99)&q[y];g[m]=s*16+y
                if (g>-99).all() and (k>0).all():break
            K[cz*16:cz*16+16,cx*16:cx*16+16]=k;G[cz*16:cz*16+16,cx*16:cx*16+16]=g
    return n,rx,rz,K,G
if __name__=='__main__':
    J=[]
    for n,d in WS.items():
        for f in glob.glob(d+'/dimensions/minecraft/overworld/region/*.mca'):
            if os.path.getsize(f)>90000:a=os.path.basename(f).split('.');J.append((n,int(a[1]),int(a[2])))
    print('regions',len(J));C=[]
    from collections import Counter
    with Pool(14) as P:
        for n,rx,rz,K,G in P.imap_unordered(one,J):
            R=20;yy,xx=np.mgrid[-R:R+1,-R:R+1];M=xx*xx+yy*yy<=R*R
            for z in range(R,512-R,6):
                for x in range(R,512-R,6):
                    k=K[z-R:z+R+1,x-R:x+R+1][M];g=G[z-R:z+R+1,x-R:x+R+1][M]
                    if (g==-99).any():continue
                    rg=np.percentile(g,96)-np.percentile(g,4);c=np.bincount(k,minlength=13)/len(k)
                    if rg>20 or c[1]<.15:continue
                    s=-abs(rg-9)*.09+min(c[4],.12)*22+min(c[5],.06)*8+min(c[3],.18)*7+min(c[11],.05)*14+min(c[6],.45)*3.2-max(0,c[6]-.5)*6+min(c[2],.25)*2.5+min(c[7],.08)*2
                    C.append((s,n,rx*512+x,rz*512+z,round(float(rg)),{a:round(float(v),2) for a,v in zip('void grass snow water redm brnm leaf sand stone ice myc flow cherry'.split(),c) if v>.004}))
    C.sort(key=lambda a:-a[0]);T=[]
    for c in C:
        if all(c[1]!=t[1] or abs(c[2]-t[2])+abs(c[3]-t[3])>40 for t in T):T.append(c)
        if len(T)==10:break
    for t in T:print(t)