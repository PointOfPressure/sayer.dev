/* Monte Carlo Hold'em equity for the Poker Odds page. Hands are ranked by
   pokersolver (MIT, goldfire/pokersolver); this file only deals.
   in:  { mine: [2 cards], board: [0-5], opp1: [0 or 2], opps, samples }
   out: { n, win, tie, lose, eq, mineDist[9], oppDist[9], done } every ~120 ms */
import { Hand } from "/assets/js/vendor/pokersolver/pokersolver.mjs";

const RANKS = "23456789TJQKA", SUITS = "shdc";

self.onmessage = e => {
  const { mine, board, opp1, opps, samples } = e.data;
  const known = new Set([...mine, ...board, ...opp1]);
  const deck = [];
  for (const r of RANKS) { for (const s of SUITS) { if (!known.has(r + s)) { deck.push(r + s); } } }
  const needBoard = 5 - board.length;
  const need = needBoard + (opps - (opp1.length ? 1 : 0)) * 2;
  const st = { n: 0, win: 0, tie: 0, lose: 0, eq: 0, mineDist: new Array(9).fill(0), oppDist: new Array(9).fill(0) };
  let last = performance.now();
  const D = deck.length;
  while (st.n < samples) {
    /* a partial shuffle: only the cards this deal needs are drawn */
    for (let i = 0; i < need; i++) { const j = i + ((Math.random() * (D - i)) | 0); const t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
    let k = 0;
    const b = board.slice();
    for (let i = 0; i < needBoard; i++) { b.push(deck[k++]); }
    const me = Hand.solve(mine.concat(b));
    const them = [];
    for (let o = 0; o < opps; o++) {
      const h = o === 0 && opp1.length ? opp1 : [deck[k++], deck[k++]];
      them.push(Hand.solve(h.concat(b)));
    }
    const best = Hand.winners(them);
    const top = Hand.winners([me].concat(best));
    st.mineDist[me.rank - 1]++;
    st.oppDist[best[0].rank - 1]++;
    if (top.indexOf(me) < 0) { st.lose++; }
    else if (top.length === 1) { st.win++; st.eq++; }
    else {
      /* the pot is split with every opponent holding an equal best hand */
      st.tie++; st.eq += 1 / top.length;
    }
    st.n++;
    if ((st.n & 255) === 0) {
      const now = performance.now();
      if (now - last > 120) { last = now; self.postMessage(Object.assign({ done: false }, st)); }
    }
  }
  self.postMessage(Object.assign({ done: true }, st));
};
