import sys,subprocess,os
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
f=TTFont('./designs/a/fonts/inter-latin.woff2');print([ (a.axisTag,a.minValue,a.maxValue) for a in f['fvar'].axes] if 'fvar' in f else 'static')
if 'fvar' in f: f=instantiateVariableFont(f,{a.axisTag:(a.maxValue if a.axisTag=='wght' else a.maxValue if a.axisTag=='opsz' else a.defaultValue) for a in f['fvar'].axes})
gs=f.getGlyphSet();g=gs[f.getBestCmap()[ord('S')]];b=BoundsPen(gs);g.draw(b);x0,y0,x1,y1=b.bounds
O='./pub/fav';os.makedirs(O,exist_ok=True)
def svg(h,bg,fg,r):
    s=h/(y1-y0);w=(x1-x0)*s*1.04;sx=s*1.04;p=SVGPathPen(gs,ntos=lambda v:('%.2f'%v).rstrip('0').rstrip('.'));g.draw(TransformPen(p,(sx,0,0,-s,32-(x0+x1)/2*sx,32+(y0+y1)/2*s)))
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="%s" fill="%s"/><path d="%s" fill="%s" stroke="%s" stroke-width="1.6"/></svg>'%(r,bg,p.getCommands(),fg,fg)
open(O+'/icon.svg','w').write(svg(47,'#fff','#000',15));open(O+'/dark.svg','w').write(svg(47,'#000','#fff',15));open(O+'/touch.svg','w').write(svg(38,'#fff','#000',0))
