/* The computer for the Go page: flat Monte Carlo with all-moves-as-first
   (RAVE) statistics at the root, on a board of its own built for speed. It
   plays random games to the end from each candidate move and picks the one
   that wins most often. Beginner strength on 9x9, weaker on bigger boards.
   The page's rules are @sabaki/go-board; this file only searches.

   in:  { id, kind: "move" | "own", n, cells (row-major, 1 black, -1 white),
          toPlay (1 | -1), ko (index or -1), komi, ms, lastPass, moveNo }
   out: { id, move: index | -1 (pass) | -2 (resign), win, own: Float32Array } */
"use strict";

let N = 9, S = 11, L = 121;
let c, head, nxt, libs, size, emp, empAt, ko = -1, nEmp = 0;
let DIRS = [1, -1, 11, -11], DIAG = [12, 10, -10, -12];

function alloc(n) {
  N = n; S = n + 2; L = S * S;
  DIRS = [1, -1, S, -S]; DIAG = [S + 1, S - 1, -S + 1, -S - 1];
  const mk = () => ({ c: new Uint8Array(L), head: new Int16Array(L), nxt: new Int16Array(L), libs: new Int16Array(L), size: new Int16Array(L), emp: new Int16Array(L), empAt: new Int16Array(L), ko: -1, nEmp: 0 });
  return mk();
}
function use(b) { c = b.c; head = b.head; nxt = b.nxt; libs = b.libs; size = b.size; emp = b.emp; empAt = b.empAt; ko = b.ko; nEmp = b.nEmp; }
function keep(b) { b.ko = ko; b.nEmp = nEmp; }
function copy(dst, src) {
  dst.c.set(src.c); dst.head.set(src.head); dst.nxt.set(src.nxt); dst.libs.set(src.libs); dst.size.set(src.size);
  dst.emp.set(src.emp); dst.empAt.set(src.empAt); dst.ko = src.ko; dst.nEmp = src.nEmp;
}

function addEmpty(p) { empAt[p] = nEmp; emp[nEmp++] = p; }
function delEmpty(p) { const i = empAt[p], last = emp[--nEmp]; emp[i] = last; empAt[last] = i; }

/* 1 black, 2 white, 3 the edge */
function setup(cells, n) {
  const b = alloc(n); use(b);
  c.fill(3);
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { c[(y + 1) * S + x + 1] = 0; } }
  nEmp = 0;
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { addEmpty((y + 1) * S + x + 1); } }
  keep(b);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) { const p = (Math.floor(i / N) + 1) * S + (i % N) + 1; place(p, cells[i] > 0 ? 1 : 2); }
  }
  keep(b);
  return b;
}

function adj(h, p) { let k = 0; for (let d = 0; d < 4; d++) { const q = p + DIRS[d]; if (c[q] && c[q] < 3 && head[q] === h) { k++; } } return k; }

function legal(p, col) {
  if (c[p] !== 0 || p === ko) { return false; }
  for (let d = 0; d < 4; d++) {
    const q = p + DIRS[d], cq = c[q];
    if (cq === 0) { return true; }
    if (cq === 3) { continue; }
    const h = head[q], left = libs[h] - adj(h, p);
    if (cq === col) { if (left > 0) { return true; } }
    else if (left === 0) { return true; }
  }
  return false;
}

function merge(a, b) {
  if (size[a] < size[b]) { const t = a; a = b; b = t; }
  let s = b;
  do { head[s] = a; s = nxt[s]; } while (s !== b);
  const t = nxt[a]; nxt[a] = nxt[b]; nxt[b] = t;
  libs[a] += libs[b]; size[a] += size[b];
}

function capture(h) {
  let s = h, n = 0;
  do { c[s] = 0; addEmpty(s); n++; s = nxt[s]; } while (s !== h);
  s = h;
  do {
    for (let d = 0; d < 4; d++) { const q = s + DIRS[d]; if (c[q] === 1 || c[q] === 2) { libs[head[q]]++; } }
    s = nxt[s];
  } while (s !== h);
  return n;
}

/* assumes legal; returns the number of stones taken */
const nc = new Uint8Array(4);
function place(p, col) {
  const opp = 3 - col;
  for (let d = 0; d < 4; d++) { nc[d] = c[p + DIRS[d]]; }
  c[p] = col; head[p] = p; nxt[p] = p; size[p] = 1; libs[p] = 0; delEmpty(p);
  let took = 0, takenAt = -1;
  for (let d = 0; d < 4; d++) {
    const q = p + DIRS[d];
    if (nc[d] === 0) { libs[head[p]]++; }
    else if (nc[d] === col) { const h = head[q]; libs[h]--; if (h !== head[p]) { merge(head[p], h); } }
    else if (nc[d] === opp && c[q] === opp) {
      const h = head[q]; libs[h]--;
      if (libs[h] === 0) { const n = capture(h); took += n; takenAt = q; }
    }
  }
  const me = head[p];
  ko = (took === 1 && size[me] === 1 && libs[me] === 1) ? takenAt : -1;
  return took;
}

function eye(p, col) {
  for (let d = 0; d < 4; d++) { const v = c[p + DIRS[d]]; if (v !== col && v !== 3) { return false; } }
  let bad = 0, edge = 0;
  for (let d = 0; d < 4; d++) { const v = c[p + DIAG[d]]; if (v === 3) { edge = 1; } else if (v === 3 - col) { bad++; } }
  return bad + edge < 2;
}

/* a random point that is legal and not one of the mover's own eyes */
function pick(col) {
  let n = nEmp;
  while (n > 0) {
    const i = (Math.random() * n) | 0, p = emp[i];
    if (legal(p, col) && !eye(p, col)) { return p; }
    /* move the rejected point out of the window */
    n--; const t = emp[n]; emp[n] = p; emp[i] = t; empAt[p] = n; empAt[t] = i;
  }
  return -1;
}

function score(komi) {
  let s = 0;
  for (let y = 1; y <= N; y++) {
    for (let x = 1; x <= N; x++) {
      const p = y * S + x, v = c[p];
      if (v === 1) { s++; } else if (v === 2) { s--; }
      else {
        let b = 0, w = 0;
        for (let d = 0; d < 4; d++) { const q = c[p + DIRS[d]]; if (q === 1) { b = 1; } else if (q === 2) { w = 1; } }
        if (b && !w) { s++; } else if (w && !b) { s--; }
      }
    }
  }
  return s - komi;
}
function owner(p) {
  const v = c[p];
  if (v === 1) { return 1; } if (v === 2) { return -1; }
  let b = 0, w = 0;
  for (let d = 0; d < 4; d++) { const q = c[p + DIRS[d]]; if (q === 1) { b = 1; } else if (q === 2) { w = 1; } }
  return b && !w ? 1 : w && !b ? -1 : 0;
}

/* plays to the end; fills `seen` with the first colour to play each point */
function playout(col, seen) {
  let passes = 0, moves = 0;
  const cap = N * N * 3;
  while (passes < 2 && moves < cap) {
    const p = pick(col);
    if (p < 0) { passes++; ko = -1; }
    else { passes = 0; if (seen && !seen[p]) { seen[p] = col; } place(p, col); }
    col = 3 - col; moves++;
  }
}

function search(msg) {
  const root = setup(msg.cells, msg.n);
  root.ko = msg.ko >= 0 ? (Math.floor(msg.ko / N) + 1) * S + (msg.ko % N) + 1 : -1;
  const me = msg.toPlay > 0 ? 1 : 2, sgn = me === 1 ? 1 : -1;
  const work = alloc(msg.n);
  use(root);
  const cand = [];
  for (let y = 1; y <= N; y++) { for (let x = 1; x <= N; x++) { const p = y * S + x; if (legal(p, me) && !eye(p, me)) { cand.push(p); } } }
  const own = new Float32Array(N * N);
  if (!cand.length) { return { move: -1, win: 0.5, own }; }
  const K = cand.length, w = new Float64Array(K), n = new Float64Array(K), aw = new Float64Array(K), an = new Float64Array(K);
  const idx = new Int16Array(L).fill(-1);
  cand.forEach((p, i) => { idx[p] = i; });
  const seen = new Uint8Array(L);
  const end = performance.now() + msg.ms;
  let total = 0;
  const RK = 300;
  while (total < 200000) {
    if ((total & 31) === 0 && performance.now() > end && total >= K) { break; }
    /* choose a root move by UCB on the blended value */
    let best = 0, bv = -1, lt = Math.log(total + 1);
    for (let i = 0; i < K; i++) {
      if (n[i] === 0) { bv = Infinity; best = i; break; }
      const beta = Math.sqrt(RK / (3 * n[i] + RK)), mc = w[i] / n[i], am = an[i] ? aw[i] / an[i] : mc;
      const v = (1 - beta) * mc + beta * am + 0.35 * Math.sqrt(lt / n[i]);
      if (v > bv) { bv = v; best = i; }
    }
    copy(work, root); use(work);
    seen.fill(0);
    const p = cand[best];
    seen[p] = me;
    place(p, me);
    playout(3 - me, seen);
    const r = score(msg.komi) * sgn > 0 ? 1 : 0;
    n[best]++; w[best] += r;
    for (let i = 0; i < K; i++) { if (seen[cand[i]] === me) { an[i]++; aw[i] += r; } }
    for (let y = 1; y <= N; y++) { for (let x = 1; x <= N; x++) { own[(y - 1) * N + x - 1] += owner(y * S + x); } }
    total++;
  }
  for (let i = 0; i < own.length; i++) { own[i] /= total; }
  /* the most visited move is the one it believes in */
  let bi = 0;
  for (let i = 1; i < K; i++) { if (n[i] > n[bi]) { bi = i; } }
  const win = w[bi] / n[bi];
  const bp = cand[bi], bx = bp % S - 1, by = Math.floor(bp / S) - 1, o = own[by * N + bx] * sgn;
  let move = by * N + bx;
  /* a move inside ground that is already settled either way gains nothing */
  if (Math.abs(o) > 0.92 && msg.moveNo > N * N * 0.4) { move = -1; }
  if (win < 0.03 && msg.moveNo > N * N * 0.5) { move = -2; }
  return { move, win, own, playouts: total };
}

/* who owns each point, from playouts that start here */
function ownership(msg) {
  const root = setup(msg.cells, msg.n), work = alloc(msg.n);
  const me = msg.toPlay > 0 ? 1 : 2, own = new Float32Array(N * N);
  const end = performance.now() + msg.ms;
  let total = 0;
  while (total < 4000 && (performance.now() < end || total < 50)) {
    copy(work, root); use(work); ko = -1;
    playout(total & 1 ? me : 3 - me, null);
    for (let y = 1; y <= N; y++) { for (let x = 1; x <= N; x++) { own[(y - 1) * N + x - 1] += owner(y * S + x); } }
    total++;
  }
  for (let i = 0; i < own.length; i++) { own[i] /= total; }
  return { own, playouts: total };
}

self.onmessage = e => {
  const m = e.data;
  const out = m.kind === "own" ? ownership(m) : search(m);
  out.id = m.id;
  self.postMessage(out);
};
