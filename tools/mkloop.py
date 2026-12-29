# mkloop.py: bake the recorded beds into seamless loops for the noise machine.
# Each file is the loop with one second of its own end before it and one second
# of its own start after it, so the page can loop between 1 s and 1 s + L and
# any decoder priming that shifts the start by a few ms still lands inside
# a stretch that is periodic.
import subprocess, numpy as np, json, sys, os
SR, M, X, TARGET = 32000, 1.0, 6.0, -26.0
FS = os.path.expanduser("~/.cache/nmrec/"); BL = os.path.expanduser("~/.cache/blanket/")
OUT = sys.argv[1]
SET = [  # name, file, start, length (None = the file is already a loop)
  ("rain",   BL+"rain.ogg", 0, None),
  ("window", FS+"235827_4263095-hq.mp3", 31, 80),
  ("roof",   FS+"466241_1481531-hq.mp3", 186, 120),
  ("river",  FS+"376202_5410147-hq.mp3", 20, 120),
  ("stream", BL+"stream.ogg", 0, None),
  ("waves",  BL+"waves.ogg", 0, None),
  ("fire",   FS+"fire501417.mp3", 18, 90),
  ("wind",   FS+"wind165526.mp3", 2, 90),
  ("night",  BL+"summer-night.ogg", 0, None),
]
def load(f):
    raw = subprocess.run(["ffmpeg","-v","error","-i",f,"-ac","2","-ar",str(SR),"-f","f32le","-"],capture_output=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1,2).astype(np.float64)
def lufs(y):
    p = subprocess.run(["ffmpeg","-v","info","-f","f32le","-ar",str(SR),"-ac","2","-i","-","-af","ebur128","-f","null","-"],
                       input=y.astype(np.float32).tobytes(), capture_output=True).stderr.decode()
    return float(p.rsplit("I:",1)[1].split("LUFS")[0])
info = {}
for name, f, s, L in SET:
    a = load(f)
    if L is None:
        loop = a
        seam = np.abs(loop[0]-loop[-1]).max() / (np.abs(np.diff(loop,axis=0)).mean()+1e-9)
    else:
        n, x = int(L*SR), int(X*SR); seg = a[int(s*SR):int(s*SR)+n+x]
        t = np.linspace(0, np.pi/2, x)[:,None]
        loop = seg[:n].copy()
        loop[:x] = seg[:x]*np.sin(t) + seg[n:n+x]*np.cos(t)   # equal power: the two are uncorrelated
        seam = 0
    g = 10**(((TARGET - 2 if name == "fire" else TARGET) - lufs(loop))/20); loop *= g
    # a soft knee from -6 dBFS: a crackle that would wake somebody is rounded off, not clipped
    k = 0.5; mag = np.abs(loop); over = mag > k
    loop[over] = np.sign(loop[over]) * (k + (1-k)*np.tanh((mag[over]-k)/(1-k)))
    m = int(M*SR)
    padded = np.concatenate([loop[-m:], loop, loop[:m]])
    pk = np.abs(padded).max()
    subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ar",str(SR),"-ac","2","-i","-","-c:a","aac","-b:a","96k",OUT+name+".m4a"],
                   input=padded.astype(np.float32).tobytes(), check=True)
    info[name] = round(len(loop)/SR, 4)
    print(f"{name:7s} {len(loop)/SR:7.2f}s gain {20*np.log10(g):+.1f} dB peak {20*np.log10(pk):.1f} dBFS seam-jump x{seam:.1f} {os.path.getsize(OUT+name+'.m4a')//1024} KB")
print(json.dumps(info))
