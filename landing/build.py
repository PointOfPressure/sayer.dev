"""Builds the front page into ../src/standalone/home. Run `npm install` here and `node ../tools/get-assets.mjs` first."""
import os,re,subprocess,hashlib,glob
os.chdir(os.path.dirname(os.path.abspath(__file__)));O='../src/standalone/home';os.makedirs(O+'/list',exist_ok=True)
T='--target=safari15,chrome100,firefox100'
subprocess.run(['npx','esbuild','main.js','--bundle','--minify','--format=esm',T,'--outfile='+O+'/f3/main.js','--log-level=warning'],check=True)
subprocess.run(['npx','esbuild','lwworker.js','--bundle','--minify','--format=iife',T,'--outfile='+O+'/f3/lwworker.js','--log-level=warning'],check=True)
MOVE=dict(p.split('=') for p in 'livewire-io=livewire casio-unlocked=casio rooq=rooq wstudio=wstudio sunset-client=sunset metal-limit=metal tintmc=tint playsheltr=sheltr alevelmaths=maths alevelcs=cs'.split())
def moved(t):
    for k,v in MOVE.items(): t=re.sub(r'(?<![\w.-])'+re.escape(k)+r'\.pages\.dev',v+'.sayer.dev',t)
    return t
fix=lambda t:t.replace('/f3/','/home/f3/').replace('"/a/','"/home/a/').replace('url(/a/','url(/home/a/').replace('"/A"','"/home/list/"').replace("'/A'","'/home/list/'").replace('https://sayer.pages.dev/site/','/site/').replace('sayer.pages.dev/site','sayer.dev/site').replace('<meta name="robots" content="noindex">\n','')
h=fix(open('front.html').read());d="I'm a young open-source dev who believes software should be free for all"
h=h.replace('<title>Sayer</title>','<title>Sayer</title>\n<meta name="description" content="%s">\n<link rel="canonical" href="https://sayer.dev/">\n<meta property="og:title" content="Sayer">\n<meta property="og:description" content="%s">\n<meta property="og:url" content="https://sayer.dev/">\n<meta property="og:image" content="https://sayer.dev/home/og.jpg">\n<meta name="twitter:card" content="summary_large_image">'%(d,d))
open(O+'/index.html','w').write(moved(h))
for f in ('sunset-gui.js','sunset.css'): open(O+'/f3/'+f,'w').write(open(f).read())
for f in ('main.js','sunset-gui.js','sunset.css','lwworker.js'):
    p=O+'/f3/'+f;t=open(p).read();open(p,'w').write(fix(t).replace('https://sayer.pages.dev/','/'))
a=open('list.html').read();a=re.sub(r'(src|href)="(a|p)/',r'\1="/home/\2/',a).replace('url(a/','url(/home/a/').replace('https://sayer.pages.dev/site/','/site/').replace('<meta name="robots" content="noindex">','')
open(O+'/list/index.html','w').write(re.sub(r'<link rel="icon"[^>]*>','<link rel="icon" href="/home/f3/fav/icon.svg" type="image/svg+xml">',moved(a)))
# every script, style and model carries a version, so a browser never mixes an old one with a new page
V=hashlib.sha256(b''.join(open(p,'rb').read() for p in sorted(glob.glob(O+'/f3/*')) if p.endswith(('.js','.css','.gzb')))).hexdigest()[:10]
for p in (O+'/index.html',O+'/f3/main.js'):
    t=open(p).read();open(p,'w').write(re.sub(r'(/home/f3/[\w.-]+\.(?:js|css|gzb))(?=["\'`])',r'\1?v='+V,t))
print('built',V)
