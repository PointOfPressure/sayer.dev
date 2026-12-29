/* Christmas look for the plain homepage: fairy lights along the top and snow
   that drifts up on the tables and the page floor. Runs 1 Dec to 5 Jan
   (add ?snow=1 to see it any time, ?snow=0 to turn it off). */
(() => {
  const now = new Date(), q = new URLSearchParams(location.search).get("snow");
  const season = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 5);
  if (q === "0" || (!season && q !== "1")) return;

  const css = document.createElement("style");
  css.textContent =
    "body{padding-top:78px;padding-bottom:84px}" +
    "table{margin-top:52px}table.ar{margin-top:44px}" +
    "caption{padding-bottom:30px}" +
    "canvas.sn{pointer-events:none;position:absolute;z-index:2}" +
    "canvas.lights{pointer-events:none;position:absolute;left:0;top:0;z-index:2}" +
    "canvas.sky{pointer-events:none;position:fixed;inset:0;width:100%;height:100%;z-index:-1}";
  document.head.append(css);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  const BIN = 2, rnd = (a, b) => a + Math.random() * (b - a);
  const sky = document.createElement("canvas"), sx = sky.getContext("2d");
  sky.className = "sky"; sky.setAttribute("aria-hidden", "true");

  let W = 0, H = 0, D = 1, surfaces = [], flakes = [], powder = [], sprites = [], lastScroll = 0, gust = 0;

  /* ---------- surfaces: a base line per column plus a snow depth per column ---------- */
  function Surface(key, x, y, w, cap, o = {}) {
    const n = Math.max(2, Math.round(w / BIN));
    const s = { key, x, y, w, n, cap, stick: o.stick ?? 0.75, lip: o.lip || 0, base: o.base || null,
      h: new Float32Array(n), dirty: true, seed: Math.random() * 99, top: cap + 6, open: o.open !== false };
    const deep = o.base ? o.depth : 0;
    s.ch = s.top + deep + s.lip + (o.flush ? 0 : 4);
    s.c = document.createElement("canvas");
    s.c.className = "sn"; s.c.setAttribute("aria-hidden", "true");
    const d = Math.min(2, devicePixelRatio || 1);
    s.c.width = Math.ceil(w * d); s.c.height = Math.ceil(s.ch * d);
    s.c.style.cssText = "left:" + x + "px;top:" + (y - s.top) + "px;width:" + w + "px;height:" + s.ch + "px";
    s.g = s.c.getContext("2d"); s.g.scale(d, d);
    /* a first dusting, uneven and thin at both ends */
    for (let i = 0; i < n; i++) {
      if (!has(s, i)) continue;
      const e = s.open ? Math.sqrt(Math.min(1, (i + 0.5) * BIN / 22, (n - 0.5 - i) * BIN / 22)) : 1;
      const w1 = Math.sin(i * 0.021 + s.seed), w2 = Math.sin(i * 0.047 + s.seed * 2.3), w3 = Math.sin(i * 0.009 + s.seed * 4);
      s.h[i] = cap * (still ? 0.62 : 0.3) * e * (0.85 + 0.3 * w1 * w2 + 0.3 * w3);
      if (s.h[i] < 0) s.h[i] = 0;
    }
    return s;
  }
  const has = (s, i) => i >= 0 && i < s.n && (!s.base || s.base[i] < 1e6);
  const lineAt = (s, i) => s.y + (s.base ? s.base[i] : 0) - s.h[i];

  function build() {
    const old = new Map(surfaces.map(s => [s.key, s]));
    surfaces.forEach(s => s.c.remove());
    surfaces = [];
    const oy = scrollY, ox = scrollX, add = s => {
      const o = old.get(s.key);
      if (o) for (let i = 0; i < s.n; i++) if (has(s, i)) s.h[i] = Math.min(s.cap, o.h[Math.min(o.n - 1, Math.floor(i * o.n / s.n))]);
      surfaces.push(s); root.append(s.c);
    };
    const box = e => { const r = e.getBoundingClientRect(); return { x: r.left + ox, y: r.top + oy, w: r.width, h: r.height, b: r.bottom + oy }; };

    document.querySelectorAll("table").forEach((t, k) => {
      const r = box(t.rows[0]);
      add(Surface("t" + k, r.x - 3, r.y, r.w + 6, k ? 22 : 32, { stick: 0.9, lip: 5 }));
    });
    const ph = document.body.getBoundingClientRect().bottom + oy, floor = Math.max(ph, innerHeight);
    add(Surface("floor", 0, floor, root.clientWidth, 40, { stick: 1, flush: true, open: false }));
    surfaces.at(-1).floor = true;
    surfaces.forEach(paint);
  }

  /* add a small heap and let it slump until no step is too steep */
  function drop(s, px, vol) {
    let i = Math.floor((px - s.x) / BIN);
    if (!has(s, i)) return;
    vol *= Math.max(0.05, 1 - s.h[i] / s.cap);
    for (let k = -7; k <= 7; k++) {
      const j = i + k; if (!has(s, j)) continue;
      const end = s.open ? Math.min(1, (j + 0.5) * BIN / 22, (s.n - 0.5 - j) * BIN / 22) : 1;
      s.h[j] = Math.min(s.cap * Math.sqrt(end), s.h[j] + vol * Math.exp(-k * k / 14) / 6.6 / BIN);
    }
    slump(s, i - 18, i + 18);
    s.dirty = true;
  }
  function slump(s, a, b) {
    const MAX = 0.9;
    a = Math.max(0, a); b = Math.min(s.n - 1, b);
    for (let pass = 0; pass < 4; pass++) for (let i = a; i <= b; i++) {
      if (s.h[i] <= 0) continue;
      const me = lineAt(s, i);
      for (const j of [i - 1, i + 1]) {
        if (!has(s, j)) {
          if (s.open && s.h[i] > 9) { s.h[i] -= 0.4; if (Math.random() < 0.12) puff(s.x + i * BIN, me, (j - i) * rnd(5, 18), rnd(0, 15), 1); }
          continue;
        }
        const d = lineAt(s, j) - me - MAX;
        if (d > 0) { const m = Math.min(s.h[i], d / 2); s.h[i] -= m; s.h[j] = Math.min(s.cap, s.h[j] + m); }
      }
    }
  }

  function paint(s) {
    s.dirty = false;
    const g = s.g, n = s.n;
    g.clearRect(0, 0, s.w, s.ch);
    let i = 0;
    while (i < n) {
      while (i < n && (!has(s, i) || s.h[i] < 0.25)) i++;
      const a = i;
      while (i < n && has(s, i) && s.h[i] >= 0.25 && (i === a || !s.base || Math.abs(s.base[i] - s.base[i - 1]) < 5)) i++;
      const b = i - 1;
      if (b < a) break;
      const X = k => (k + 0.5) * BIN, B = k => s.top + (s.base ? s.base[k] : 0);
      const T = k => { let t = 0, c = 0; for (let j = Math.max(a, k - 6); j <= Math.min(b, k + 6); j++) { const q = 7 - Math.abs(j - k); t += s.h[j] * q; c += q; } return B(k) - t / c * (s.open ? Math.sqrt(Math.min(1, (k - a + 0.3) / 7, (b - k + 0.3) / 7)) : 1); };
      g.beginPath();
      g.moveTo(a * BIN, B(a) + 0.6);
      for (let k = a; k <= b; k++) g.lineTo(X(k), T(k));
      g.lineTo((b + 1) * BIN, B(b) + 0.6);
      for (let k = b; k >= a; k--) {
        const over = s.lip * (s.open ? Math.min(1, (k - a) / 7, (b - k) / 7) : 1) * Math.min(1, s.h[k] / (s.cap * 0.55)) * (0.5 + 0.5 * Math.sin(k * 0.06 + s.seed) * Math.sin(k * 0.023 + s.seed * 3));
        g.lineTo(X(k), B(k) + 0.6 + Math.max(0, over));
      }
      g.closePath();
      const gr = g.createLinearGradient(0, s.top - s.cap, 0, s.top + s.lip);
      gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.55, "#f7fbff"); gr.addColorStop(1, "#c3d7ee");
      g.fillStyle = gr; g.fill();
      /* a bright crest and a soft second drift inside give it some depth */
      g.save(); g.clip();
      g.beginPath(); g.moveTo(a * BIN, s.ch);
      for (let k = a; k <= b; k += 2) g.lineTo(X(k), B(k) - (B(k) - T(k)) * (0.42 + 0.2 * Math.sin(k * 0.031 + s.seed * 5)));
      g.lineTo((b + 1) * BIN, s.ch); g.closePath();
      g.fillStyle = "rgba(160,190,225,.2)"; g.fill();
      g.restore();
    }
  }

  /* ---------- flakes ---------- */
  const KIND = [
    /* r, softness, alpha, fall, settles, share */
    [0.8, 0.5, 0.5, 26, 0, 0.24], [1.1, 0.5, 0.7, 36, 0, 0.24], [1.5, 0.5, 0.9, 48, 1, 0.24],
    [2, 0.6, 0.95, 62, 1, 0.17], [2.8, 0.8, 1, 82, 1, 0.095], [4.4, 3.2, 0.45, 118, 1, 0.015]];
  function makeSprites() {
    sprites = KIND.map(([r, soft, al]) => {
      const c = document.createElement("canvas"), R = r + soft, z = Math.ceil((R + 1) * 2 * D); c.width = c.height = z;
      const g = c.getContext("2d"), m = z / 2, gr = g.createRadialGradient(m, m, Math.max(0, (r - soft) * D), m, m, R * D);
      gr.addColorStop(0, "rgba(255,255,255," + al + ")"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, z, z);
      return { c, r, s: z / D };
    });
  }
  function flake(f, y) {
    let q = Math.random(), k = 0;
    while (k < KIND.length - 1 && (q -= KIND[k][5]) > 0) k++;
    f.k = k; f.x = rnd(-60, W + 60); f.y = y; f.v = KIND[k][3] * rnd(0.85, 1.2);
    f.p = rnd(0, 7); f.sw = rnd(4, 12) * (0.6 + KIND[k][0] * 0.3); f.land = KIND[k][4];
    return f;
  }
  function puff(x, y, vx, vy, n) {
    for (let i = 0; i < n && powder.length < 260; i++)
      powder.push({ x: x + rnd(-3, 3), y: y + rnd(-2, 2), vx: vx * rnd(0.5, 1.3) + rnd(-14, 14), vy: vy * rnd(0.5, 1.3) + rnd(-26, 8), t: 0, k: Math.random() < 0.6 ? 1 : 2 });
  }

  /* brush snow away with the pointer */
  let mx = null, my = 0, mt = 0;
  addEventListener("pointermove", e => {
    const t = performance.now(), x = e.pageX, y = e.pageY;
    if (mx !== null && t - mt < 120) {
      const dt = Math.max(8, t - mt) / 1000, vx = (x - mx) / dt, vy = (y - my) / dt;
      if (Math.hypot(vx, vy) > 60) {
        const steps = Math.min(24, 1 + Math.floor(Math.hypot(x - mx, y - my) / 8));
        for (let k = 1; k <= steps; k++) sweep(mx + (x - mx) * k / steps, my + (y - my) * k / steps, vx, vy);
      }
    }
    mx = x; my = y; mt = t;
  }, { passive: true });
  function sweep(x, y, vx, vy) {
    const R = 11;
    for (const s of surfaces) {
      if (x < s.x - R || x > s.x + s.w + R || y < s.y - s.cap - R || y > s.y + (s.base ? s.ch : R)) continue;
      const c = Math.floor((x - s.x) / BIN); let gone = 0;
      for (let i = c - 5; i <= c + 5; i++) {
        if (!has(s, i) || s.h[i] <= 0) continue;
        const cut = Math.min(s.h[i], Math.max(0, y + R - lineAt(s, i)));
        if (cut > 0) { s.h[i] -= cut; gone += cut * BIN; }
      }
      if (gone > 1) {
        s.dirty = true; slump(s, c - 16, c + 16);
        puff(x, Math.min(y, s.y - 2), Math.max(-240, Math.min(240, vx * 0.22)), Math.max(-170, Math.min(40, vy * 0.16 - 40)), Math.min(7, 1 + Math.round(gone / 7)));
      }
    }
  }

  /* ---------- fairy lights ---------- */
  const lc = document.createElement("canvas"), lg = lc.getContext("2d"), LH = 74;
  lc.className = "lights"; lc.setAttribute("aria-hidden", "true");
  const HUES = [[255, 70, 58], [255, 190, 80], [60, 214, 110], [84, 164, 255]];
  let bulbs = [], glows = [], wire = null, LD = 1;
  function hang() {
    LD = Math.min(2, devicePixelRatio || 1);
    lc.width = Math.round(W * LD); lc.height = LH * LD; lc.style.width = W + "px"; lc.style.height = LH + "px";
    wire = new Path2D(); bulbs = [];
    const n = Math.max(2, Math.round(W / 300)), span = W / n, sag = Math.min(30, span * 0.13);
    let next = 14, run = 0, px = 0, py = -2, c = 0;
    wire.moveTo(0, -2);
    for (let x = 1; x <= W; x++) {
      const u = (x % span) / span, y = -2 + sag * 4 * u * (1 - u);
      wire.lineTo(x, y); run += Math.hypot(x - px, y - py); px = x; py = y;
      if (run >= next) { next += 30; bulbs.push({ x, y, c: c++ % HUES.length, p: rnd(0, 6.3), w: rnd(0.5, 1.1), t: rnd(-0.18, 0.18) }); }
    }
    glows = HUES.map(([r, g, b]) => {
      const e = document.createElement("canvas"); e.width = e.height = 56 * LD;
      const q = e.getContext("2d"); q.scale(LD, LD);
      const gr = q.createRadialGradient(28, 28, 1, 28, 28, 27), k = r + "," + g + "," + b;
      gr.addColorStop(0, "rgba(" + k + ",.6)"); gr.addColorStop(0.3, "rgba(" + k + ",.2)"); gr.addColorStop(1, "rgba(" + k + ",0)");
      q.fillStyle = gr; q.fillRect(0, 0, 56, 56); return e;
    });
    shine(0);
  }
  function shine(t) {
    lg.setTransform(LD, 0, 0, LD, 0, 0); lg.clearRect(0, 0, W, LH);
    lg.strokeStyle = "#2f4a38"; lg.lineWidth = 1.4; lg.stroke(wire);
    for (const b of bulbs) {
      const on = still ? 0.9 : 0.72 + 0.28 * Math.sin(t * b.w + b.p), [r, g, l] = HUES[b.c];
      lg.save(); lg.translate(b.x, b.y); lg.rotate(b.t + (still ? 0 : Math.sin(t * 0.9 + b.p) * 0.05 + gust * 0.002));
      lg.globalCompositeOperation = "lighter"; lg.globalAlpha = on; lg.drawImage(glows[b.c], -28, -18, 56, 56);
      lg.globalCompositeOperation = "source-over"; lg.globalAlpha = 1;
      lg.fillStyle = "#2f4a38"; lg.fillRect(-1.7, 0, 3.4, 4);
      const m = q => Math.round(q * (0.5 + 0.5 * on));
      lg.fillStyle = "rgb(" + m(r) + "," + m(g) + "," + m(l) + ")";
      lg.beginPath(); lg.moveTo(-2, 4); lg.bezierCurveTo(-4.6, 7, -3.4, 12, 0, 15); lg.bezierCurveTo(3.4, 12, 4.6, 7, 2, 4); lg.fill();
      lg.fillStyle = "rgba(255,255,255," + 0.75 * on + ")"; lg.beginPath(); lg.ellipse(-0.7, 7.8, 0.9, 2.1, 0.15, 0, 7); lg.fill();
      lg.restore();
    }
  }

  /* ---------- loop ---------- */
  let wind = 0, nextGust = 14, clock = 0, last = 0, ticks = 0;
  function land(f, ny, near) {
    /* page coordinates of the step from f.y to ny */
    const X = f.x + scrollX, a = f.y + scrollY, b = ny + scrollY;
    for (const s of near) {
      if (X < s.x || X >= s.x + s.w) continue;
      const i = Math.floor((X - s.x) / BIN);
      if (!has(s, i)) continue;
      const l = lineAt(s, i);
      if (a <= l && b > l && (s.floor || Math.random() < s.stick)) return s;
    }
    return null;
  }
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; clock += dt;
    const ds = scrollY - lastScroll; lastScroll = scrollY;
    if (clock > nextGust) { gust = (Math.random() < 0.5 ? -1 : 1) * rnd(60, 120); nextGust = clock + rnd(16, 34); }
    gust *= Math.pow(0.55, dt);
    wind = 13 * Math.sin(clock * 0.21) + 9 * Math.sin(clock * 0.53 + 2) + gust;
    const near = surfaces.filter(s => s.y - s.cap - 40 < scrollY + H && s.y + s.ch > scrollY - 40);

    if (scrollY < LH && (ticks++ & 1)) shine(clock);
    sx.clearRect(0, 0, W, H);
    for (const f of flakes) {
      f.y -= ds;
      if (f.y < -40) f.y += H + 50; else if (f.y > H + 40) f.y -= H + 50;
      const sp = sprites[f.k];
      f.x += (wind * (0.5 + sp.r * 0.22) + Math.sin(clock * 1.3 + f.p) * f.sw) * dt;
      const ny = f.y + f.v * dt, s = f.land ? land(f, ny, near) : null;
      if (s) { drop(s, f.x + scrollX, Math.min(56, 15 + sp.r * sp.r * 8)); flake(f, rnd(-40, -8)); continue; }
      f.y = ny;
      if (f.y > H + 12) flake(f, rnd(-30, -8));
      if (f.x < -70) f.x = W + 60; else if (f.x > W + 70) f.x = -60;
      sx.drawImage(sp.c, f.x - sp.s / 2, f.y - sp.s / 2, sp.s, sp.s);
    }

    /* a gust lifts loose snow off the deeper piles */
    if (Math.abs(gust) > 25) for (const s of near) {
      if (s.floor) continue;
      for (let k = 0; k < 2; k++) {
        const i = Math.floor(Math.random() * s.n);
        if (s.h[i] > s.cap * 0.3) {
          for (let j = i - 3; j <= i + 3; j++) if (has(s, j)) s.h[j] = Math.max(0, s.h[j] - 0.5);
          puff(s.x + i * BIN, lineAt(s, i), gust * 1.1, -18, 1); s.dirty = true;
        }
      }
    }

    for (let i = powder.length - 1; i >= 0; i--) {
      const p = powder[i]; p.t += dt;
      p.vx += (wind - p.vx) * 1.4 * dt; p.vy += (95 - p.vy) * 1.5 * dt;
      p.x += p.vx * dt; const y0 = p.y; p.y += p.vy * dt;
      const g = { x: p.x - scrollX, y: y0 - scrollY };
      const s = p.vy > 0 && p.t > 0.25 ? land(g, p.y - scrollY, near) : null;
      if (s) drop(s, p.x, 5);
      if (s || p.t > 5 || p.y - scrollY > H + 20) { powder[i] = powder[powder.length - 1]; powder.pop(); continue; }
      const sp = sprites[p.k];
      sx.globalAlpha = Math.min(1, (5 - p.t) / 1.5);
      sx.drawImage(sp.c, g.x - sp.s / 2, p.y - scrollY - sp.s / 2, sp.s, sp.s);
    }
    sx.globalAlpha = 1;
    for (const s of near) if (s.dirty) paint(s);
  }

  function size() {
    W = root.clientWidth; H = innerHeight; D = Math.min(1.5, devicePixelRatio || 1);
    sky.width = Math.round(W * D); sky.height = Math.round(H * D); sx.setTransform(D, 0, 0, D, 0, 0);
    makeSprites();
    const n = Math.round(Math.min(300, Math.max(120, W * H / 3800)));
    while (flakes.length < n) flakes.push(flake({}, rnd(-20, H)));
    flakes.length = n;
    hang();
  }

  async function start() {
    try { await document.fonts.ready; } catch {}
    if (document.readyState !== "complete") await new Promise(r => addEventListener("load", r, { once: true }));
    root.append(sky, lc);
    size(); build(); lastScroll = scrollY;
    let to = 0;
    const again = () => { clearTimeout(to); to = setTimeout(() => { if (root.clientWidth !== W || innerHeight !== H) size(); build(); }, 150); };
    addEventListener("resize", again);
    new ResizeObserver(again).observe(document.body);
    if (!still) requestAnimationFrame(frame);
  }
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", start); else start();
})();
