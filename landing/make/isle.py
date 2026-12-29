import sys,os,json,math,gzip;sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)));from mca import *;from PIL import Image
from collections import Counter,deque
W=World(os.path.expanduser('~/dev/tint/'+sys.argv[5]+'/dimensions/minecraft/overworld/region'));T=os.path.expanduser('~/dev/tint/resources/assets/minecraft/textures/block/')
CX,CZ,R=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]);OUT=sys.argv[4]
AIR={'air','cave_air','void_air','light'};PLANT={'short_grass','fern','poppy','red_mushroom','brown_mushroom','dandelion','oxeye_daisy','lily_of_the_valley','cornflower','allium','azure_bluet','blue_orchid','closed_eyeblossom','dead_bush','sweet_berry_bush','red_tulip','pink_tulip','orange_tulip','white_tulip'}
TALL={'rose_bush','peony','lilac','tall_grass','large_fern','sunflower'};PLANT|=TALL
WATERY={'seagrass','tall_seagrass','kelp','kelp_plant','bubble_column'}
SKIP={'vine','leaf_litter','pale_moss_carpet','wildflowers','pale_hanging_moss','glow_lichen','pink_petals','moss_carpet','bush','firefly_bush','seagrass','tall_seagrass','kelp','kelp_plant','sugar_cane','bubble_column'}
leaf=lambda n:n.endswith('_leaves')
if len(sys.argv)>6:TOPCUT=int(sys.argv[6])
rng=np.random.RandomState(7);ang=rng.uniform(0,6.28,6)
def rim(x,z):
    a=math.atan2(z,x);return R*(1+.05*math.sin(3*a+ang[0])+.04*math.sin(5*a+ang[1])+.045*math.sin(9*a+ang[2])+.03*math.sin(17*a+ang[5]))
N=2*R+8;o=N//2;top=np.full((N,N),-999)
col={}
for i in range(N):
    for k in range(N):
        x,z=i-o,k-o
        if math.hypot(x,z)>rim(x,z):continue
        ch=W.chunk((CX+x)>>4,(CZ+z)>>4);L={}
        for s in ch:
            p,ix=ch[s];q=ix[:,(CZ+z)&15,(CX+x)&15]
            for y in range(16):
                b=p[q[y]]
                if b[0] in WATERY:b=('water',{})
                if b[0] not in AIR and b[0] not in SKIP:L[s*16+y]=b
        g=max(y for y,b in L.items() if b[0] in('grass_block','dirt','stone','snow_block','powder_snow','packed_ice','podzol','coarse_dirt','gravel','mycelium','ice','andesite','granite','diorite','tuff','calcite','pale_moss_block','moss_block','rooted_dirt','clay','sand','sandstone','water') )
        col[i,k]=(L,g);top[i,k]=g
edge=[v[1] for (i,k),v in col.items() if math.hypot(i-o,k-o)>R*.72];base=int(np.percentile(edge,12))-3
print('ground',min(v[1] for v in col.values()),max(v[1] for v in col.values()),'base',base)
B={}
for (i,k),(L,g) in col.items():
    r=math.hypot(i-o,k-o)/rim(i-o,k-o);n=math.sin(i*1.3+ang[3])*math.sin(k*1.1+ang[4])+.6*math.sin(i*.6+k*.7);d=(1-r**1.5)*R*.92+n*1.7-6
    lo=min(int(base-d),g-3)
    for y,b in L.items():
        if y>=lo:B[i,y,k]=b
    for y in range(lo,g):             # caves inside are filled: only the outside shows
        if (i,y,k) not in B:B[i,y,k]=('stone',{})
# trunks and tops cut off by the rim: leaves with no log near go
logs=[p for p,b in B.items() if b[0].endswith(('_log','_wood','_stem')) or b[0]=='mushroom_stem']
print('blocks',len(B),Counter(b[0] for b in B.values()).most_common(24))
ls=np.array(logs)
for p in [p for p,b in B.items() if leaf(b[0]) or b[0] in('red_mushroom_block','brown_mushroom_block')]:
    if not len(ls) or np.abs(ls-np.array(p)).sum(1).min()>7:del B[p]
for p in [p for p,b in B.items() if b[0]=='snow' and (p[0],p[1]-1,p[2]) not in B]:del B[p]
def solid(p):
    b=B.get(p);return b is not None and b[0] not in PLANT and b[0]!='snow' and not leaf(b[0])
def occ(p):
    b=B.get(p);return b is not None and b[0] not in PLANT and b[0]!='snow'
ys=[p[1] for p in B];y0,y1=min(ys),max(ys);print('height',y0,y1)
# air reachable from outside
seen=set();q=deque([(-1,y1+1,-1)]);seen.add(q[0])
while q:
    x,y,z=q.popleft()
    for dx,dy,dz in((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1)):
        n=(x+dx,y+dy,z+dz)
        if n in seen or not(-1<=n[0]<=N and y0-1<=n[1]<=y1+1 and -1<=n[2]<=N) or solid(n):continue
        seen.add(n);q.append(n)
# atlas, tints baked in
G,F,SF=(.50,.76,.32),(.47,.78,.28),(.42,.66,.42);tiles=[];idx={}
def img(n):
    im=Image.open(T+n+'.png').convert('RGBA').crop((0,0,16,16));return np.array(im).astype(float)
def tint(a,t):
    a=a.copy();a[...,:3]*=np.array(t)*1.12;return a
def tile(key,f):
    if key not in idx:idx[key]=len(tiles);tiles.append(np.clip(f(),0,255).astype('uint8'))
    return idx[key]
def over(a,b):
    m=b[...,3:]/255;c=a.copy();c[...,:3]=a[...,:3]*(1-m)+b[...,:3]*m;return c
grey=lambda a:np.ptp(a[a[...,3]>0][:,:3].mean(0))<14
def tex(b,d):
    n,p=b
    if n=='water':
        def f():
            a=img('water_still');l=a[...,:3].mean(2,keepdims=True);l=l/l.mean();o=a.copy();o[...,:3]=np.array([52,112,206])*(.62+.38*l);o[...,3]=255;return o
        return tile('water',f)
    if n in TALL:
        k=n+('_top' if p.get('half')=='upper' else '_bottom');k='sunflower_front' if k=='sunflower_top' else k;return tile(k,lambda:tint(img(k),G) if grey(img(k)) else img(k))
    if n=='grass_block':
        if d==2:return tile('gt',lambda:tint(img('grass_block_top'),G) if grey(img('grass_block_top')) else img('grass_block_top'))
        if d==3:return tile('dirt',lambda:img('dirt'))
        if str(p.get('snowy'))=='true':return tile('gsn',lambda:img('grass_block_snow'))
        return tile('gs',lambda:over(img('grass_block_side'),tint(img('grass_block_side_overlay'),G) if grey(img('grass_block_side_overlay')) else img('grass_block_side_overlay')))
    if leaf(n):
        def f():
            a=img(n);return tint(a,SF if 'spruce' in n else F) if grey(a) and 'pale' not in n else a
        return tile(n,f)
    if n in('short_grass','fern'):return tile(n,lambda:tint(img(n),G) if grey(img(n)) else img(n))
    if n.endswith('_log') or n.endswith('_wood'):
        ax=p.get('axis','y');en={'y':(2,3),'x':(0,1),'z':(4,5)}[ax];m=n.replace('_wood','_log');return tile(m+'_top',lambda:img(m+'_top')) if d in en and n.endswith('_log') else tile(m,lambda:img(m))
    if n=='snow':return tile('snow',lambda:img('snow'))
    if n=='snow_block':return tile('snow',lambda:img('snow'))
    if n in('red_mushroom_block','brown_mushroom_block','mushroom_stem'):
        s=['east','west','up','down','south','north'][d];on=str(p.get(s,'true'))!='false';k=n if on else 'mushroom_block_inside';return tile(k,lambda:img(k))
    for k in ((n+'_top',n) if d==2 else (n+'_bottom',n) if d==3 else (n+'_side',n)):
        if os.path.exists(T+k+'.png'):return tile(k,lambda:img(k))
    print('no texture',n);return tile('stone',lambda:img('stone'))
DIR=((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,1),(0,0,-1));SUN=np.array([-.52,.70,-.49]);SUN/=np.linalg.norm(SUN)
def lit(c):
    p=np.array(c,float);s=1.
    for _ in range(110):
        p=p+SUN*.45;b=B.get((int(math.floor(p[0])),int(math.floor(p[1])),int(math.floor(p[2]))))
        if b is None or b[0] in PLANT or b[0]=='snow':
            if p[1]>y1+1:break
            continue
        if leaf(b[0]):
            s*=.8
            if s<.12:break
        else:return 0.
    return s
# corners as the page builds them: u,v in 0..1 per side
AX={0:((0,0,-1),(0,1,0)),1:((0,0,1),(0,1,0)),2:((1,0,0),(0,0,-1)),3:((1,0,0),(0,0,1)),4:((1,0,0),(0,1,0)),5:((-1,0,0),(0,1,0))}
out=[]
for (x,y,z),b in B.items():
    n=b[0]
    if n in PLANT:
        if (x,y,z) not in seen or not(solid((x,y-1,z)) or (n in TALL and b[1].get('half')=='upper' and B.get((x,y-1,z),('',))[0]==n)):continue
        l=lit((x+.5,y+.5,z+.5));t=tex(b,4)
        for d in(6,7,8,9):out.append((x,y-y0,z,d,t,255,int(l*255),16))
        continue
    h=16
    if n=='snow':h=max(2,int(b[1].get('layers',1))*2)
    if n=='water' and B.get((x,y+1,z),('',))[0]!='water':h=14
    for d,(dx,dy,dz) in enumerate(DIR):
        a=(x+dx,y+dy,z+dz)
        if n=='snow':
            if d==3 or (d!=2 and occ(a)):continue
            if d!=2 and B.get(a,('',))[0]=='snow':continue
        else:
            if occ(a) and not(leaf(B[a][0]) and not leaf(n)):continue
            if leaf(n) and a in B and leaf(B[a][0]):continue
            if a not in seen:continue
        if d==2 and B.get(a,('',))[0]=='snow':continue
        U,V=AX[d];ao=0
        for c,(cu,cv) in enumerate(((-1,-1),(1,-1),(-1,1),(1,1))):
            s1=occ(tuple(a[i]+U[i]*cu for i in range(3)));s2=occ(tuple(a[i]+V[i]*cv for i in range(3)));s3=occ(tuple(a[i]+U[i]*cu+V[i]*cv for i in range(3)));k=0 if s1 and s2 else 3-(s1+s2+s3);ao|=k<<(2*c)
        nl=float(np.dot(DIR[d],SUN));l=lit((x+.5+dx*.52,y+.5+dy*.52,z+.5+dz*.52)) if nl>0 else 0.
        bb=b if not(n=='grass_block' and B.get((x,y+1,z),('',))[0] in('snow','snow_block','powder_snow')) else ('grass_block',{'snowy':'true'})
        out.append((x,y-y0,z,d,tex(bb,d),ao,int(max(0,nl)*l*255),h))
assert max(v[1] for v in out)<256 and len(tiles)<=64,len(tiles)
A=np.array(out,dtype='uint8');A=A[np.lexsort((A[:,3],A[:,4]))]
tl=[]
for (k,i) in idx.items():
    t=tiles[i].copy();m=t[...,3]>127
    if not m.all():
        a=t[m][:,:3].mean(0)
        if leaf(k):t[~m]=(*(a*.42).astype('uint8'),255)      # leaves are filled in dark, so nothing shows through them
        else:t[~m]=(*a.astype('uint8'),0);t[m,3]=255
    tl.append(t[::-1])                                      # first row at the bottom, as the page's v runs
g=sum(v[1] for v in col.values())/len(col)-y0
b=np.array([len(A),len(tl),N,y1-y0+1],'<u2').tobytes()+A.T.tobytes()+np.stack(tl).tobytes()
open(OUT+'/isle.gzb','wb').write(gzip.compress(b,9,mtime=0));print('faces',len(A),'tiles',len(tl),'size',N,y1-y0+1,'mean ground',g,'bytes',os.path.getsize(OUT+'/isle.gzb'))
