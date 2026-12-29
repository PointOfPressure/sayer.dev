import subprocess,os
I=os.path.expanduser('~/dev/cg100-addins/cgos/assets/icon-sel.png')
raw=subprocess.run(['convert',I,'-alpha','off','-depth','8','rgb:-'],capture_output=True).stdout;W,H=92,64
px=lambda x,y:raw[(y*W+x)*3:(y*W+x)*3+3]
wh=[(x,y) for y in range(8,40) for x in range(10,82) if min(px(x,y))>200];org=[(x,y) for y in range(4,40) for x in range(10,86) if px(x,y)[0]>200 and px(x,y)[2]<90]
bb=lambda p:(min(a for a,_ in p),min(b for _,b in p),max(a for a,_ in p)+1,max(b for _,b in p)+1)
from collections import Counter
col=Counter(px(*p) for p in org).most_common(1)[0][0]
def arm(p,b):
    top=[x for x,y in p if y==b[1]+2];left=[y for x,y in p if x==b[0]+2];return max(top)-min(top)+1,max(left)-min(left)+1
wb=[p for p in wh if p[0]<60];B=bb(wb);O=bb(org);print('white',B,arm(wb,B),'orange',O,arm(org,O),'#%02x%02x%02x'%tuple(col))
def plus(b,t,c,h=0):
    cx,cy=(b[0]+b[2])/2,(b[1]+b[3])/2;w,hh=b[2]-b[0],b[3]-b[1];r=t*.26;g=h
    return ''.join('<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" rx="%.2f" fill="%s"/>'%(x-g,y-g,ww+2*g,h2+2*g,r+g,c) for x,y,ww,h2 in ((cx-t/2,b[1],t,hh),(b[0],cy-t/2,w,t)))
x0,y0,x1,y1=min(B[0],O[0]),min(B[1],O[1]),max(B[2],O[2]),max(B[3],O[3]);s=max(x1-x0,y1-y0)*1.36;vx,vy=(x0+x1)/2-s/2,(y0+y1)/2-s/2
c='#%02x%02x%02x'%tuple(col)
svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="%.2f %.2f %.2f %.2f"><rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" rx="%.2f" fill="#0b0b0d"/>%s%s%s</svg>'%(vx,vy,s,s,vx,vy,s,s,s*.23,plus(B,arm(wb,B)[0],'#fff'),plus(O,arm(org,O)[0],'#0b0b0d',1.1),plus(O,arm(org,O)[0],c))
open('./designs/a/links/app-cg100plus.svg','w').write(svg)
