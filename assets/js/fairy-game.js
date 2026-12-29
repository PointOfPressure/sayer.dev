/* Shogi and Xiangqi: one board, two games.

   The rules are ffish.js (assets/js/vendor/fairy/ffish.js) and the computer
   is Fairy-Stockfish (assets/js/vendor/fairy/stockfish.js), both by Fabian
   Fichter and the Fairy-Stockfish authors, GPL-3.0, source at
   github.com/fairy-stockfish. Everything here is the board, the pieces and
   the clicks. The engine is built with threads, so these two pages are sent
   with the cross-origin isolation headers (src/static/_headers); without
   them the computer cannot start and the page offers two players instead.

   window.FairyGame.start({ variant: "shogi" | "xiangqi", ... }) */
import FFish from "/assets/js/vendor/fairy/ffish.js";

const V = "/assets/js/vendor/fairy/";
const $ = id => document.getElementById(id);

/* the characters, and a letter for whoever reads letters more easily; the
   first of each pair is the first player's, the second the other side's */
const GLYPH = {
  xiangqi: {
    k: ["帥", "將", "K"], a: ["仕", "士", "A"], b: ["相", "象", "E"], n: ["傌", "馬", "H"],
    r: ["俥", "車", "R"], c: ["炮", "砲", "C"], p: ["兵", "卒", "P"]
  },
  shogi: {
    k: ["王", "玉", "K"], r: ["飛", "飛", "R"], b: ["角", "角", "B"], g: ["金", "金", "G"], s: ["銀", "銀", "S"],
    n: ["桂", "桂", "N"], l: ["香", "香", "L"], p: ["歩", "歩", "P"],
    "+r": ["龍", "龍", "+R"], "+b": ["馬", "馬", "+B"], "+s": ["全", "全", "+S"], "+n": ["圭", "圭", "+N"], "+l": ["杏", "杏", "+L"], "+p": ["と", "と", "+P"]
  }
};
const NAMES = {
  xiangqi: { k: "general", a: "advisor", b: "elephant", n: "horse", r: "chariot", c: "cannon", p: "soldier" },
  shogi: { k: "king", r: "rook", b: "bishop", g: "gold", s: "silver", n: "knight", l: "lance", p: "pawn" }
};
const HAND_ORDER = ["r", "b", "g", "s", "n", "l", "p"];
const LEVELS = { easy: { skill: 0, ms: 150 }, medium: { skill: 8, ms: 500 }, hard: { skill: 20, ms: 1600 } };

export async function start(o) {
  const variant = o.variant, xq = variant === "xiangqi";
  const FILES = 9, RANKS = xq ? 10 : 9;
  const canvas = $("board"), ctx = canvas.getContext("2d");
  const statusEl = $("status"), movesEl = $("moves");
  const store = {
    get(k, d) { try { const v = localStorage.getItem("sayer:" + variant + ":" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("sayer:" + variant + ":" + k, JSON.stringify(v)); } catch (e) {} }
  };

  statusEl.textContent = "Loading the rules";
  const ff = await FFish({ locateFile: f => V + f });
  let board = new ff.Board(variant);
  /* each game written down the way its own players write it */
  const NOTE = xq ? ff.Notation.XIANGQI_WXF : ff.Notation.SHOGI_HODGES_NUMBER;
  const san = uci => { try { return board.sanMove(uci, NOTE); } catch (e) { return uci; } };

  let level = store.get("level", "medium"), side = store.get("side", "first"), letters = store.get("letters", false);
  let twoPlayers = false, sel = null, targets = [], last = null, history = [], thinking = false, promo = null;

  /* ---------- the engine ---------- */
  let engine = null, engineReady = null, onBest = null;
  function startEngine() {
    if (engineReady) { return engineReady; }
    engineReady = new Promise((resolve, reject) => {
      if (!window.crossOriginIsolated || typeof SharedArrayBuffer === "undefined") { reject(new Error("isolation")); return; }
      const sc = document.createElement("script");
      sc.src = V + "stockfish.js";
      sc.onload = async () => {
        try {
          engine = await window.Stockfish({ locateFile: f => V + f, mainScriptUrlOrBlob: V + "stockfish.js" });
          engine.addMessageListener(line => {
            if (line === "uciok") { engine.postMessage("setoption name UCI_Variant value " + variant); engine.postMessage("isready"); }
            else if (line === "readyok") { resolve(engine); }
            else if (line.startsWith("bestmove") && onBest) { const f = onBest; onBest = null; f(line.split(/\s+/)[1]); }
          });
          engine.postMessage("uci");
        } catch (e) { reject(e); }
      };
      sc.onerror = reject;
      document.head.appendChild(sc);
    });
    return engineReady;
  }

  /* ---------- the position, from the FEN ---------- */
  function squares() {
    const fen = board.fen(), rows = fen.split(" ")[0].replace(/\[.*\]/, "").split("/"), out = {};
    rows.forEach((row, r) => {
      let f = 0;
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        if (/\d/.test(ch)) { let n = ch; while (/\d/.test(row[i + 1] || "")) { n += row[++i]; } f += +n; continue; }
        let piece = ch, promoted = false;
        if (ch === "+") { promoted = true; piece = row[++i]; }
        if (ch === "~") { continue; }
        const white = piece === piece.toUpperCase();
        out[name(f, RANKS - 1 - r)] = { t: (promoted ? "+" : "") + piece.toLowerCase(), white };
        f++;
      }
    });
    return out;
  }
  const name = (f, r) => String.fromCharCode(97 + f) + (r + 1);
  const parseSq = s => ({ f: s.charCodeAt(0) - 97, r: +s.slice(1) - 1 });
  function hand(white) {
    if (xq) { return {}; }
    const s = board.pocket(white), h = {};
    for (const ch of s) { const t = ch.toLowerCase(); h[t] = (h[t] || 0) + 1; }
    return h;
  }
  const legal = () => board.legalMoves().split(" ").filter(Boolean);
  const humanWhite = () => side === "first";
  const humansTurn = () => twoPlayers || board.turn() === humanWhite();

  /* ---------- geometry ---------- */
  let W = 0, H = 0, cell = 0, ox = 0, oy = 0, handH = 0, DPR = 1;
  const flipped = () => !twoPlayers && !humanWhite();
  function layout() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    handH = xq ? 0 : 1.15;
    const cols = xq ? FILES : FILES, rows = xq ? RANKS : RANKS + handH * 2;
    cell = Math.floor(Math.min((W - 24) / cols, (H - 24) / rows));
    ox = (W - cell * cols) / 2;
    oy = (H - cell * rows) / 2 + handH * cell;
    draw();
  }
  /* screen point of a square's centre (xiangqi: of the intersection) */
  function at(f, r) {
    const ff = flipped() ? FILES - 1 - f : f, rr = flipped() ? r : RANKS - 1 - r;
    return [ox + (ff + 0.5) * cell, oy + (rr + 0.5) * cell];
  }
  function squareAt(x, y) {
    const ff = Math.floor((x - ox) / cell), rr = Math.floor((y - oy) / cell);
    if (ff < 0 || ff >= FILES || rr < 0 || rr >= RANKS) { return null; }
    const f = flipped() ? FILES - 1 - ff : ff, r = flipped() ? rr : RANKS - 1 - rr;
    return name(f, r);
  }
  /* the hands sit above and below the board: the bottom one is the player's */
  function handSlots(white) {
    const bottom = white !== flipped(), h = hand(white), out = [];
    const y = bottom ? oy + RANKS * cell + handH * cell * 0.55 : oy - handH * cell * 0.55;
    let i = 0;
    for (const t of HAND_ORDER) { if (h[t]) { out.push({ t, n: h[t], white, x: ox + (i + 0.5) * cell * 1.15, y }); i++; } }
    return out;
  }

  /* ---------- drawing ---------- */
  const font = () => getComputedStyle(document.body).fontFamily;
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const bw = FILES * cell, bh = RANKS * cell;
    ctx.fillStyle = "#d8b47c";
    ctx.beginPath(); ctx.roundRect(ox - 8, oy - 8, bw + 16, bh + 16, 10); ctx.fill();
    ctx.strokeStyle = "#4a3418"; ctx.lineWidth = 1.2;
    if (xq) {
      /* lines through the centres, a river across the middle, two palaces */
      for (let f = 0; f < FILES; f++) {
        const [x, y0] = at(f, 0), [, y4] = at(f, 4), [, y5] = at(f, 5), [, y9] = at(f, 9);
        ctx.beginPath();
        if (f === 0 || f === FILES - 1) { ctx.moveTo(x, y0); ctx.lineTo(x, y9); }
        else { ctx.moveTo(x, y0); ctx.lineTo(x, y4); ctx.moveTo(x, y5); ctx.lineTo(x, y9); }
        ctx.stroke();
      }
      for (let r = 0; r < RANKS; r++) { const [x0, y] = at(0, r), [x8] = at(8, r); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x8, y); ctx.stroke(); }
      [[0, 2], [7, 9]].forEach(([a, b]) => {
        const p1 = at(3, a), p2 = at(5, b), p3 = at(5, a), p4 = at(3, b);
        ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.moveTo(p3[0], p3[1]); ctx.lineTo(p4[0], p4[1]); ctx.stroke();
      });
      const [, ry1] = at(0, 4), [, ry2] = at(0, 5);
      ctx.fillStyle = "#4a3418"; ctx.font = "600 " + Math.round(cell * 0.42) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(letters ? "river" : "楚 河", ox + bw * 0.27, (ry1 + ry2) / 2);
      ctx.fillText(letters ? "river" : "漢 界", ox + bw * 0.73, (ry1 + ry2) / 2);
    } else {
      for (let i = 0; i <= FILES; i++) { ctx.beginPath(); ctx.moveTo(ox + i * cell, oy); ctx.lineTo(ox + i * cell, oy + bh); ctx.stroke(); }
      for (let i = 0; i <= RANKS; i++) { ctx.beginPath(); ctx.moveTo(ox, oy + i * cell); ctx.lineTo(ox + bw, oy + i * cell); ctx.stroke(); }
      ctx.fillStyle = "#4a3418";
      [[3, 3], [6, 3], [3, 6], [6, 6]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(ox + a * cell, oy + b * cell, 3, 0, Math.PI * 2); ctx.fill(); });
    }
    /* the last move, the selection and where it can go */
    const mark = (sq, col) => {
      if (!sq || sq.includes("@")) { return; }
      const p = parseSq(sq), [x, y] = at(p.f, p.r);
      ctx.fillStyle = col;
      if (xq) { ctx.beginPath(); ctx.arc(x, y, cell * 0.47, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillRect(x - cell / 2 + 1, y - cell / 2 + 1, cell - 2, cell - 2); }
    };
    if (last) { mark(last.from, "rgba(255,214,10,.35)"); mark(last.to, "rgba(255,214,10,.45)"); }
    if (sel && sel.sq) { mark(sel.sq, "rgba(48,140,255,.35)"); }
    const pos = squares();
    for (const sq in pos) { const p = parseSq(sq), [x, y] = at(p.f, p.r); piece(pos[sq].t, pos[sq].white, x, y, cell); }
    if (board.isCheck()) {
      for (const sq in pos) {
        if (pos[sq].t === "k" && pos[sq].white === board.turn()) {
          const p = parseSq(sq), [x, y] = at(p.f, p.r);
          ctx.strokeStyle = "#ff3b30"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, cell * 0.46, 0, Math.PI * 2); ctx.stroke();
        }
      }
    }
    for (const t of targets) {
      const dest = t.includes("@") ? t.split("@")[1] : t.match(/^[a-i]\d+([a-i]\d+)/)[1];
      const p = parseSq(dest), [x, y] = at(p.f, p.r);
      ctx.fillStyle = "rgba(20,120,255,.55)";
      ctx.beginPath(); ctx.arc(x, y, pos[dest] ? cell * 0.46 : cell * 0.14, 0, Math.PI * 2);
      if (pos[dest]) { ctx.lineWidth = 3; ctx.strokeStyle = "rgba(20,120,255,.7)"; ctx.stroke(); } else { ctx.fill(); }
    }
    if (!xq) {
      [true, false].forEach(w => handSlots(w).forEach(s => {
        piece(s.t, s.white, s.x, s.y, cell * 0.92);
        if (sel && sel.drop === s.t && s.white === board.turn()) {
          ctx.strokeStyle = "rgba(48,140,255,.9)"; ctx.lineWidth = 2.5; ctx.strokeRect(s.x - cell * 0.5, s.y - cell * 0.5, cell, cell);
        }
        if (s.n > 1) {
          ctx.fillStyle = "#f5f5f7"; ctx.font = "700 " + Math.round(cell * 0.3) + "px " + font(); ctx.textAlign = "left"; ctx.textBaseline = "middle";
          ctx.fillText("×" + s.n, s.x + cell * 0.32, s.y + cell * 0.3);
        }
      }));
    }
  }
  function piece(t, white, x, y, size) {
    const g = GLYPH[variant][t] || [t, t, t.toUpperCase()];
    const up = white !== flipped();
    ctx.save(); ctx.translate(x, y);
    if (xq) {
      const r = size * 0.43;
      ctx.fillStyle = "#f3e2bf"; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = white ? "#b3261e" : "#1c1c1c"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r * 0.84, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = white ? "#b3261e" : "#1c1c1c";
      ctx.font = "700 " + Math.round(r * (letters ? 1 : 1.08)) + "px " + (letters ? font() : "serif");
    } else {
      if (!up) { ctx.rotate(Math.PI); }
      const w = size * 0.8, h = size * 0.88;
      ctx.fillStyle = "#f0d9a8"; ctx.strokeStyle = "#7a5a2a"; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2); ctx.lineTo(w * 0.4, -h * 0.32); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.lineTo(-w * 0.4, -h * 0.32); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = t[0] === "+" ? "#b3261e" : "#1c1c1c";
      ctx.font = "700 " + Math.round(size * (letters ? 0.36 : 0.46)) + "px " + (letters ? font() : "serif");
    }
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(letters ? g[2] : white ? g[0] : g[1], 0, xq ? 1 : size * 0.06);
    ctx.restore();
  }

  /* ---------- moving ---------- */
  function setStatus() {
    if (board.isGameOver()) {
      const res = board.result();
      const winner = res === "1-0" ? true : res === "0-1" ? false : null;
      statusEl.textContent = winner === null ? "A draw." : twoPlayers ? (winner ? o.firstName : o.secondName) + " wins." : winner === humanWhite() ? "You win." : "The computer wins.";
      return;
    }
    if (thinking) { statusEl.textContent = "The computer is thinking"; return; }
    const who = board.turn() ? o.firstName : o.secondName;
    statusEl.textContent = (twoPlayers ? who + " to move" : humansTurn() ? "Your move" : "The computer's move") + (board.isCheck() ? ", in check" : "") + ".";
  }
  function listMoves() {
    movesEl.textContent = "";
    for (let i = 0; i < history.length; i += 2) {
      const li = document.createElement("li");
      li.textContent = history[i].san + (history[i + 1] ? "   " + history[i + 1].san : "");
      movesEl.appendChild(li);
    }
    movesEl.scrollTop = movesEl.scrollHeight;
  }
  function save() { store.set("game", { moves: history.map(h => h.uci), side, two: twoPlayers }); }

  function play(uci) {
    const written = san(uci);
    if (!board.push(uci)) { return false; }
    history.push({ uci, san: written });
    const m = uci.match(/^([a-i]\d+)([a-i]\d+)/);
    last = m ? { from: m[1], to: m[2] } : { to: uci.split("@")[1] };
    sel = null; targets = [];
    save(); listMoves(); setStatus(); draw();
    if (!board.isGameOver() && !humansTurn()) { think(); }
    return true;
  }

  async function think() {
    if (twoPlayers) { return; }
    thinking = true; setStatus();
    let e;
    try { e = await startEngine(); }
    catch (err) { thinking = false; noEngine(); return; }
    const lv = LEVELS[level];
    e.postMessage("setoption name Skill Level value " + lv.skill);
    e.postMessage("position startpos moves " + history.map(h => h.uci).join(" "));
    const want = history.length;
    onBest = mv => {
      thinking = false;
      if (want !== history.length || !mv || mv === "(none)") { setStatus(); return; }
      play(mv);
    };
    e.postMessage("go movetime " + lv.ms);
  }
  function noEngine() {
    twoPlayers = true;
    $("twoBtn").classList.add("on");
    statusEl.textContent = "The computer cannot run in this window, so it is two players on one board.";
  }

  function choose(mvs, sq) {
    /* shogi: a move that may promote or not asks which */
    if (mvs.length > 1) {
      promo = mvs;
      const pick = $("promo");
      pick.hidden = false;
      return;
    }
    play(mvs[0]);
  }
  $("promoYes").addEventListener("click", () => { $("promo").hidden = true; const m = promo.find(x => x.endsWith("+")); promo = null; if (m) { play(m); } });
  $("promoNo").addEventListener("click", () => { $("promo").hidden = true; const m = promo.find(x => !x.endsWith("+")); promo = null; if (m) { play(m); } });

  canvas.addEventListener("click", e => {
    if (thinking || board.isGameOver() || !humansTurn() || promo) { return; }
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const moves = legal();
    /* a piece in hand */
    if (!xq) {
      const slot = handSlots(board.turn()).find(s => Math.abs(s.x - x) < cell * 0.5 && Math.abs(s.y - y) < cell * 0.5);
      if (slot) {
        sel = { drop: slot.t };
        targets = moves.filter(m => m.toLowerCase().startsWith(slot.t + "@"));
        draw(); return;
      }
    }
    const sq = squareAt(x, y);
    if (!sq) { sel = null; targets = []; draw(); return; }
    if (sel) {
      const hits = targets.filter(m => (m.includes("@") ? m.split("@")[1] : m.match(/^[a-i]\d+([a-i]\d+)/)[1]) === sq);
      if (hits.length) { choose(hits, sq); return; }
    }
    const pos = squares();
    if (pos[sq] && pos[sq].white === board.turn()) {
      sel = { sq };
      targets = moves.filter(m => !m.includes("@") && m.match(/^([a-i]\d+)/)[1] === sq);
    } else { sel = null; targets = []; }
    draw();
  });

  /* ---------- controls ---------- */
  function newGame(keepSide) {
    board.delete(); board = new ff.Board(variant);
    history = []; last = null; sel = null; targets = []; thinking = false; onBest = null;
    if (engine) { engine.postMessage("stop"); engine.postMessage("ucinewgame"); }
    save(); listMoves(); setStatus(); draw();
    if (!humansTurn()) { think(); }
  }
  function replay(moves) {
    board.delete(); board = new ff.Board(variant); history = [];
    for (const m of moves) {
      const written = san(m);
      if (!board.push(m)) { break; }
      history.push({ uci: m, san: written });
    }
    const lm = history.length ? history[history.length - 1].uci.match(/^([a-i]\d+)([a-i]\d+)/) : null;
    last = lm ? { from: lm[1], to: lm[2] } : null;
  }
  $("newBtn").addEventListener("click", () => newGame());
  $("undoBtn").addEventListener("click", () => {
    if (thinking || !history.length) { return; }
    const back = twoPlayers ? 1 : (humansTurn() ? 2 : 1);
    replay(history.slice(0, Math.max(0, history.length - back)).map(h => h.uci));
    sel = null; targets = []; save(); listMoves(); setStatus(); draw();
    if (!humansTurn() && !board.isGameOver()) { think(); }
  });
  document.querySelectorAll("[data-level]").forEach(b => {
    b.classList.toggle("on", b.dataset.level === level);
    b.addEventListener("click", () => { level = b.dataset.level; store.set("level", level); document.querySelectorAll("[data-level]").forEach(x => x.classList.toggle("on", x === b)); });
  });
  document.querySelectorAll("[data-side]").forEach(b => {
    b.classList.toggle("on", b.dataset.side === side);
    b.addEventListener("click", () => {
      side = b.dataset.side; store.set("side", side);
      document.querySelectorAll("[data-side]").forEach(x => x.classList.toggle("on", x === b));
      newGame();
    });
  });
  $("twoBtn").addEventListener("click", function () {
    twoPlayers = !twoPlayers; this.classList.toggle("on", twoPlayers); save(); setStatus(); draw();
    if (!twoPlayers && !humansTurn() && !board.isGameOver()) { think(); }
  });
  $("lettersBtn").classList.toggle("on", letters);
  $("lettersBtn").addEventListener("click", function () { letters = !letters; store.set("letters", letters); this.classList.toggle("on", letters); draw(); });

  new ResizeObserver(layout).observe(canvas);
  const saved = store.get("game", null);
  if (saved && saved.moves) { twoPlayers = !!saved.two; $("twoBtn").classList.toggle("on", twoPlayers); replay(saved.moves); }
  listMoves(); setStatus(); layout();
  if (!humansTurn() && !board.isGameOver()) { think(); }
  /* start the engine early so the first reply is not slow */
  if (!twoPlayers) { startEngine().catch(() => { if (!twoPlayers) { noEngine(); } }); }

  window.__fairyDebug = { board: () => board, legal, play, squares, history: () => history.map(h => h.uci), state: () => ({ thinking, twoPlayers, level, side }) };
}
