/* The sorting engine behind /sorting/.

   Nothing here draws. It runs an algorithm once, writes down every single
   thing the algorithm did, and hands back a tape the page can play forwards,
   backwards, or scrub to any point in. Drawing is then a pure function of
   where the playhead is, which is what makes stepping back free and what
   keeps the animation honest: the picture is never a guess at what the sort
   might be doing, it is what the sort actually did.

   THE TAPE
   One operation is one 32 bit word: four bits of opcode, then two fourteen
   bit fields. Fourteen bits caps an array at 16383 elements, which is far
   past the point a bar is a pixel wide, and it means a run of ten million
   operations costs forty megabytes rather than the two hundred an array of
   objects would. No operation carries a value: every move is expressed as a
   move between two places (or through the one held register), so the tape is
   all indices.

   THE COMPARATOR
   Every algorithm reaches the array through the recorder, and every key it
   ever looks at comes back through `key()`. On the page `key` is identity, so
   a value is its own key. The test harness passes `v >>> 12` and packs a
   serial number into the low bits, which is what makes stability a thing that
   can be measured rather than asserted: an unstable sort visibly reorders
   equal keys. That is the only reason the indirection is here.

   WHAT IS COUNTED
   Comparisons, swaps, element writes (a swap is two), key reads outside a
   comparison, and the auxiliary cells live at that moment, peak kept. A sort
   that says it is in place reports zero extra cells and means it. */
var SORTLAB_HOST = typeof self !== "undefined" ? self : window;
SORTLAB_HOST.SortLab = (function () {
  "use strict";

  /* ---------- the sixteen operations ----------
     Exactly sixteen, because four bits is what is left after two index
     fields. Adding a seventeenth means giving up an element of array size. */
  var CMP = 0,      /* compare main[x] with main[y]                     */
      CMPH = 1,     /* compare main[x] with the held register           */
      CMPA = 2,     /* compare main[x] with aux[y]                      */
      CMPAA = 3,    /* compare aux[x] with aux[y]                       */
      SWAP = 4,     /* exchange main[x] and main[y]                     */
      MOVE = 5,     /* main[x] = main[y]                                */
      HOLD = 6,     /* y=0 held = main[x], y=1 held = aux[x],           */
                    /* y=2 exchange held and main[x], one element write  */
      DROP = 7,     /* y=0 main[x] = held, y=1 aux[x] = held             */
      TOAUX = 8,    /* aux[x] = main[y]                                 */
      FRAUX = 9,    /* main[x] = aux[y]                                 */
      DONE = 10,    /* position x is (y) settled for good               */
      MARK = 11,    /* named pointer x now sits at index y              */
      PHASE = 12,   /* named phase x now reads y                        */
      BUCKET = 13,  /* display bin x now holds y items                  */
      NET = 14,     /* a comparator fired between wires x and y         */
      READ = 15;    /* a key read that was not a comparison             */

  var NONE = 16383;             /* "no index" in a fourteen bit field */
  /* and therefore the largest array this format can describe. It was written
     down in the comment at the top of the file and nowhere else, so when the
     size control was later raised to twenty thousand every index above this
     wrapped round and the tape quietly described a different sort from the
     one that ran: the recorder's own array came out sorted, and replaying
     the tape did not. Nothing may take a caller's word for the length now. */
  var MAX_N = 16382;
  var NB = 64;                  /* display bins in the bucket strip */
  var MAX_OPS = 14000000;       /* the tape stops growing here, 56 MB */

  /* named pointers an algorithm can publish for the overlay */
  var M_PIVOT = 0, M_LO = 1, M_HI = 2, M_MID = 3, M_HEAP = 4, M_P2 = 5,
      M_SORTED = 6, M_CUR = 7, NMARK = 8;

  /* named phases, all small integers */
  var P_RUN = 0, P_GAP = 1, P_DIGIT = 2, P_BUCKETS = 3, P_MODE = 4,
      P_LAYER = 5, P_PASS = 6, P_DEPTH = 7, P_MEM = 8, P_HAND = 9, NPHASE = 10;

  function log2(x) { return Math.log(x) / Math.LN2; }
  /* the same engine runs on the page and inside a worker, where there is no
     window at all, so nothing in here may reach for one */
  var CLOCK = (typeof performance !== "undefined" && performance.now) ? performance : Date;

  /* ---------- the recorder ----------
     One of these per run. It owns the array, so an algorithm never touches
     an element except through a method here, which is what guarantees the
     tape is complete. `record: false` gives the same object with the tape
     switched off, which is how the clean timing pass is measured. */
  function Rec(values, opt) {
    opt = opt || {};
    var n = values.length;
    if (n > MAX_N) {
      throw new Error("sortlab: " + n + " elements, and one operation is four bytes with " +
                      "fourteen bits an index, so " + MAX_N + " is the most it can describe");
    }
    this.n = n;
    this.a = new Int32Array(values);
    this.keyfn = opt.key || null;
    this.on = opt.record !== false;
    this.buf = this.on ? new Uint32Array(Math.max(4096, Math.min(MAX_OPS, opt.cap || 65536))) : null;
    this.len = 0;
    /* Custom code gets a hard ceiling on operations, because a sort that
       never terminates would otherwise fill memory before the watchdog in
       the page noticed the worker had stopped answering. */
    this.limit = opt.limit || 0;
    this.over = false;
    this.aux = null;
    this.auxLen = 0;
    this.held = 0;
    this.cCmp = 0; this.cSwaps = 0; this.cWrites = 0; this.cReads = 0;
    this.mem = 0; this.peak = 0;
    this.bk = 1; this.nb = 1;
    this.bcount = new Int32Array(NB);
    this.seed = ((opt.seed || 1) >>> 0) || 1;
  }

  /* the same generator the distributions use, so a seed reproduces a run
     right down to which pivot a random pivot quicksort picked */
  Rec.prototype.rnd = function () {
    this.seed = (this.seed + 0x6d2b79f5) >>> 0;
    var t = Math.imul(this.seed ^ (this.seed >>> 15), this.seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  Rec.prototype.k = function (v) { return this.keyfn ? this.keyfn(v) : v; };

  Rec.prototype.p = function (c, x, y) {
    if (!this.on) {
      this.len++;
      if (this.limit && this.len > this.limit) { throw new Error("step limit reached"); }
      return;
    }
    if (this.limit && this.len >= this.limit) { throw new Error("step limit reached"); }
    if (this.len === this.buf.length) {
      var want = this.buf.length * 2;
      if (want > MAX_OPS) { want = MAX_OPS; }
      if (want <= this.len) { this.on = false; this.over = true; return; }
      var b = new Uint32Array(want);
      b.set(this.buf);
      this.buf = b;
    }
    this.buf[this.len++] = ((c << 28) | (x << 14) | y) >>> 0;
  };

  /* ---- comparisons ---- */
  Rec.prototype.cmpAt = function (i, j) {
    this.cCmp++; this.p(CMP, i, j);
    var a = this.k(this.a[i]), b = this.k(this.a[j]);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  Rec.prototype.cmpHeld = function (i) {
    this.cCmp++; this.p(CMPH, i, 0);
    var a = this.k(this.a[i]), b = this.k(this.held);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  Rec.prototype.cmpAux = function (i, k) {
    this.cCmp++; this.p(CMPA, i, k);
    var a = this.k(this.a[i]), b = this.k(this.aux[k]);
    return a < b ? -1 : a > b ? 1 : 0;
  };
  Rec.prototype.cmpAA = function (k, l) {
    this.cCmp++; this.p(CMPAA, k, l);
    var a = this.k(this.aux[k]), b = this.k(this.aux[l]);
    return a < b ? -1 : a > b ? 1 : 0;
  };

  /* ---- movement ---- */
  Rec.prototype.swap = function (i, j) {
    this.cSwaps++; this.cWrites += 2; this.p(SWAP, i, j);
    var t = this.a[i]; this.a[i] = this.a[j]; this.a[j] = t;
  };
  Rec.prototype.move = function (d, s) {
    this.cWrites++; this.p(MOVE, d, s); this.a[d] = this.a[s];
  };
  Rec.prototype.hold = function (i) { this.p(HOLD, i, 0); this.held = this.a[i]; return this.held; };
  Rec.prototype.drop = function (i) { this.cWrites++; this.p(DROP, i, 0); this.a[i] = this.held; };
  Rec.prototype.holdAux = function (k) { this.p(HOLD, k, 1); this.held = this.aux[k]; return this.held; };
  Rec.prototype.dropAux = function (k) { this.cWrites++; this.p(DROP, k, 1); this.aux[k] = this.held; };
  /* exchange the held register with a slot, one element write. Cycle sort
     is built out of exactly this move and its whole claim is the write
     count, so doing it as two writes through a scratch cell would be a lie. */
  Rec.prototype.exch = function (i) {
    this.cWrites++; this.p(HOLD, i, 2);
    var t = this.a[i]; this.a[i] = this.held; this.held = t;
    return this.held;
  };
  Rec.prototype.auxMove = function (d, s) { this.holdAux(s); this.dropAux(d); };
  Rec.prototype.toAux = function (k, i) { this.cWrites++; this.p(TOAUX, k, i); this.aux[k] = this.a[i]; };
  Rec.prototype.frAux = function (i, k) { this.cWrites++; this.p(FRAUX, i, k); this.a[i] = this.aux[k]; };
  Rec.prototype.read = function (i) { this.cReads++; this.p(READ, i, 0); return this.k(this.a[i]); };

  /* ---- what the overlay is told ---- */
  Rec.prototype.done = function (i) { if (i >= 0 && i < this.n) { this.p(DONE, i, 1); } };
  Rec.prototype.doneRange = function (lo, hi) { for (var i = lo; i <= hi; i++) { this.done(i); } };
  Rec.prototype.mark = function (s, i) { this.p(MARK, s, i < 0 || i >= NONE ? NONE : i); };
  Rec.prototype.clearMark = function (s) { this.p(MARK, s, NONE); };
  Rec.prototype.phase = function (k, v) { v = v | 0; this.p(PHASE, k, v < 0 ? 0 : v > NONE ? NONE : v); };
  Rec.prototype.setMem = function (c) {
    c = c | 0;
    if (c === this.mem) { return; }
    this.mem = c; if (c > this.peak) { this.peak = c; }
    this.phase(P_MEM, c);
  };
  Rec.prototype.needAux = function (m) {
    /* scratch cells are addressed by the same fourteen bit field as the
       array, so a sort that asks for twice the array runs out of index at
       half the length. Library and strand sort are the two that do. */
    if (m > MAX_N) {
      throw new Error("sortlab: " + m + " scratch cells, and the tape can only address " + MAX_N);
    }
    this.aux = new Int32Array(m); this.auxLen = m;
  };
  Rec.prototype.buckets = function (k) {
    this.bk = Math.max(1, k);
    this.nb = Math.max(1, Math.min(NB, k));
    this.bcount = new Int32Array(NB);
    this.phase(P_BUCKETS, this.nb);
  };
  /* buckets are shown in at most sixty four bins, so a counting sort over
     two thousand distinct keys still draws a histogram somebody can read */
  Rec.prototype.bump = function (b) {
    var bin = this.bk <= NB ? b : ((b * NB / this.bk) | 0);
    if (bin < 0) { bin = 0; } else if (bin >= NB) { bin = NB - 1; }
    this.bcount[bin]++;
    this.p(BUCKET, bin, Math.min(NONE, this.bcount[bin]));
  };
  Rec.prototype.net = function (i, j) { this.p(NET, i, j); };

  /* The names custom code uses. cmpAt and setMem keep their old spelling
     for the built in sorts; these are what the panel documents. */
  Rec.prototype.cmp = function (i, j) { return this.cmpAt(i, j); };
  Rec.prototype.cmpH = function (i) { return this.cmpHeld(i); };
  Rec.prototype.mem = function (c) { return this.setMem(c); };
  Rec.prototype.range = function () { return this.keyRange(); };

  Rec.prototype.keyRange = function () {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < this.n; i++) {
      var v = this.read(i);
      if (v < lo) { lo = v; }
      if (v > hi) { hi = v; }
    }
    if (lo > hi) { lo = 0; hi = 0; }
    return [lo, hi];
  };

  /* ---------- shared pieces ---------- */

  /* insertion sort over one range, hold and shift, the stable version.
     Bucket sort and introsort both finish with it. */
  function insertionRange(r, lo, hi) {
    for (var i = lo + 1; i <= hi; i++) {
      var j = i - 1;
      if (r.cmpAt(j, i) <= 0) { continue; }
      r.hold(i);
      while (j >= lo && r.cmpHeld(j) > 0) { r.move(j + 1, j); j--; }
      r.drop(j + 1);
    }
  }

  function siftDown(r, lo, i, size) {
    for (;;) {
      var l = 2 * i + 1, rr = 2 * i + 2, big = i;
      if (l >= size) { break; }
      if (r.cmpAt(lo + l, lo + big) > 0) { big = l; }
      if (rr < size && r.cmpAt(lo + rr, lo + big) > 0) { big = rr; }
      if (big === i) { break; }
      r.swap(lo + i, lo + big);
      i = big;
    }
  }

  function heapRange(r, lo, hi) {
    var size = hi - lo + 1, i;
    for (i = (size >> 1) - 1; i >= 0; i--) { siftDown(r, lo, i, size); }
    for (i = size - 1; i > 0; i--) {
      r.swap(lo, lo + i);
      r.mark(M_HEAP, lo + i);
      siftDown(r, lo, 0, i);
    }
  }

  /* leaves the median of first, middle and last sitting at hi */
  function median3(r, lo, hi) {
    var mid = (lo + hi) >> 1;
    if (r.cmpAt(lo, mid) > 0) { r.swap(lo, mid); }
    if (r.cmpAt(lo, hi) > 0) { r.swap(lo, hi); }
    if (r.cmpAt(mid, hi) > 0) { r.swap(mid, hi); }
    if (mid !== hi) { r.swap(mid, hi); }
  }

  function lomuto(r, lo, hi) {
    r.mark(M_LO, lo); r.mark(M_HI, hi); r.mark(M_PIVOT, hi);
    var i = lo - 1;
    for (var j = lo; j < hi; j++) {
      if (r.cmpAt(j, hi) < 0) { i++; if (i !== j) { r.swap(i, j); } }
    }
    var p = i + 1;
    if (p !== hi) { r.swap(p, hi); }
    return p;
  }

  /* ---------- the quadratic family ---------- */

  function bubble(r) {
    var n = r.n, i, j;
    for (i = 0; i < n - 1; i++) {
      var moved = false;
      for (j = 0; j < n - 1 - i; j++) {
        if (r.cmpAt(j, j + 1) > 0) { r.swap(j, j + 1); moved = true; }
      }
      r.done(n - 1 - i);
      r.mark(M_SORTED, n - 1 - i);
      if (!moved) { r.doneRange(0, n - 2 - i); return; }
    }
    r.done(0);
  }

  function cocktail(r) {
    var lo = 0, hi = r.n - 1, i;
    while (lo < hi) {
      var moved = false;
      for (i = lo; i < hi; i++) { if (r.cmpAt(i, i + 1) > 0) { r.swap(i, i + 1); moved = true; } }
      r.done(hi); hi--;
      for (i = hi; i > lo; i--) { if (r.cmpAt(i - 1, i) > 0) { r.swap(i - 1, i); moved = true; } }
      r.done(lo); lo++;
      r.mark(M_LO, lo); r.mark(M_HI, hi);
      if (!moved) { r.doneRange(lo, hi); return; }
    }
    if (lo === hi) { r.done(lo); }
  }

  function insertion(r) {
    var n = r.n;
    for (var i = 1; i < n; i++) {
      r.mark(M_SORTED, i);
      var j = i - 1;
      if (r.cmpAt(j, i) <= 0) { continue; }
      r.hold(i);
      while (j >= 0 && r.cmpHeld(j) > 0) { r.move(j + 1, j); j--; }
      r.drop(j + 1);
    }
  }

  /* the comparisons drop to n log n, the writes stay quadratic, and the two
     counters sitting side by side is the whole point of having it here */
  function binaryInsertion(r) {
    var n = r.n;
    for (var i = 1; i < n; i++) {
      r.mark(M_SORTED, i);
      r.hold(i);
      var lo = 0, hi = i;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        r.mark(M_MID, mid);
        if (r.cmpHeld(mid) > 0) { hi = mid; } else { lo = mid + 1; }
      }
      r.clearMark(M_MID);
      for (var j = i - 1; j >= lo; j--) { r.move(j + 1, j); }
      if (lo !== i) { r.drop(lo); }
    }
  }

  function selection(r) {
    var n = r.n;
    for (var i = 0; i < n - 1; i++) {
      var m = i;
      r.mark(M_LO, i);
      for (var j = i + 1; j < n; j++) {
        if (r.cmpAt(j, m) < 0) { m = j; r.mark(M_CUR, m); }
      }
      if (m !== i) { r.swap(i, m); }
      r.done(i);
    }
    r.done(n - 1);
  }

  function gnome(r) {
    var n = r.n, i = 0;
    while (i < n) {
      if (i === 0 || r.cmpAt(i - 1, i) <= 0) { i++; }
      else { r.swap(i - 1, i); i--; }
      r.mark(M_CUR, i);
    }
  }

  function comb(r) {
    var n = r.n, gap = n, moved = true;
    while (gap > 1 || moved) {
      gap = Math.floor(gap / 1.3);
      if (gap < 1) { gap = 1; }
      r.phase(P_GAP, gap);
      moved = false;
      for (var i = 0; i + gap < n; i++) {
        if (r.cmpAt(i, i + gap) > 0) { r.swap(i, i + gap); moved = true; }
      }
    }
  }

  /* Ciura's gaps, the ones found by experiment rather than derived, extended
     above 701 by the usual factor of 2.25 */
  var CIURA = [1, 4, 10, 23, 57, 132, 301, 701];
  function shell(r) {
    var n = r.n, gaps = CIURA.slice(), g = 701;
    while (g < n) { g = Math.floor(g * 2.25); gaps.push(g); }
    for (var gi = gaps.length - 1; gi >= 0; gi--) {
      var gap = gaps[gi];
      if (gap >= n) { continue; }
      r.phase(P_GAP, gap);
      for (var i = gap; i < n; i++) {
        var j = i - gap;
        if (r.cmpAt(j, i) <= 0) { continue; }
        r.hold(i);
        while (j >= 0 && r.cmpHeld(j) > 0) { r.move(j + gap, j); j -= gap; }
        r.drop(j + gap);
      }
    }
  }

  /* ---------- divide and conquer ---------- */

  function mergeInto(r, lo, mid, hi) {
    var i;
    r.phase(P_RUN, hi - lo + 1);
    r.mark(M_LO, lo); r.mark(M_MID, mid); r.mark(M_HI, hi);
    for (i = lo; i <= hi; i++) { r.toAux(i, i); }
    var p = lo, q = mid + 1;
    for (i = lo; i <= hi; i++) {
      if (p > mid) { r.frAux(i, q++); }
      else if (q > hi) { r.frAux(i, p++); }
      else if (r.cmpAA(p, q) <= 0) { r.frAux(i, p++); }
      else { r.frAux(i, q++); }
    }
  }

  function mergeTopDown(r) {
    var n = r.n;
    if (n < 2) { return; }
    r.needAux(n); r.setMem(n);
    (function rec(lo, hi) {
      if (lo >= hi) { return; }
      var mid = (lo + hi) >> 1;
      rec(lo, mid); rec(mid + 1, hi);
      mergeInto(r, lo, mid, hi);
    })(0, n - 1);
  }

  function mergeBottomUp(r) {
    var n = r.n;
    if (n < 2) { return; }
    r.needAux(n); r.setMem(n);
    for (var w = 1; w < n; w *= 2) {
      for (var lo = 0; lo < n - w; lo += 2 * w) {
        var mid = lo + w - 1;
        var hi = Math.min(lo + 2 * w - 1, n - 1);
        mergeInto(r, lo, mid, hi);
      }
    }
  }

  /* One quicksort, three pivots. The stack is explicit and the smaller side
     is the one pushed, so the depth is logarithmic even on the input that
     makes the comparison count quadratic. That is what a real library does,
     and it means the readout below the picture is measuring the stack the
     algorithm would really use rather than a naive one. */
  function quickWith(pick) {
    return function (r) {
      var n = r.n;
      if (n < 2) { return; }
      var st = [0, n - 1];
      while (st.length) {
        var hi = st.pop(), lo = st.pop();
        while (lo < hi) {
          r.setMem((st.length >> 1) + 1);
          if (pick === "rand") {
            var k = lo + ((r.rnd() * (hi - lo + 1)) | 0);
            if (k > hi) { k = hi; }
            if (k !== hi) { r.swap(k, hi); }
          } else if (pick === "med3" && hi - lo > 1) {
            median3(r, lo, hi);
          }
          var p = lomuto(r, lo, hi);
          r.done(p);
          if (p - lo < hi - p) {
            if (lo < p - 1) { st.push(lo, p - 1); } else if (lo === p - 1) { r.done(lo); }
            lo = p + 1;
          } else {
            if (p + 1 < hi) { st.push(p + 1, hi); } else if (p + 1 === hi) { r.done(hi); }
            hi = p - 1;
          }
        }
        if (lo === hi) { r.done(lo); }
      }
      r.setMem(0);
      r.clearMark(M_LO); r.clearMark(M_HI); r.clearMark(M_PIVOT);
    };
  }

  /* Yaroslavskiy's two pivot partition, the one that went into Java 7.
     Three parts come out of one pass instead of two, which is why it wins on
     comparisons against single pivot quicksort on ordinary data. */
  function dualPivot(r) {
    var n = r.n;
    if (n < 2) { return; }
    var st = [0, n - 1];
    while (st.length) {
      var hi = st.pop(), lo = st.pop();
      if (hi - lo < 1) { if (lo === hi) { r.done(lo); } continue; }
      r.setMem((st.length >> 1) + 1);
      if (hi - lo < 12) { insertionRange(r, lo, hi); r.doneRange(lo, hi); continue; }
      if (r.cmpAt(lo, hi) > 0) { r.swap(lo, hi); }
      r.mark(M_PIVOT, lo); r.mark(M_P2, hi);
      r.mark(M_LO, lo); r.mark(M_HI, hi);
      var l = lo + 1, g = hi - 1, k = l;
      while (k <= g) {
        if (r.cmpAt(k, lo) < 0) { r.swap(k, l); l++; }
        else if (r.cmpAt(k, hi) >= 0) {
          while (k < g && r.cmpAt(g, hi) > 0) { g--; }
          r.swap(k, g); g--;
          if (r.cmpAt(k, lo) < 0) { r.swap(k, l); l++; }
        }
        k++;
      }
      l--; g++;
      r.swap(lo, l); r.swap(hi, g);
      r.done(l); r.done(g);
      st.push(lo, l - 1);
      st.push(l + 1, g - 1);
      st.push(g + 1, hi);
    }
    r.setMem(0);
    r.clearMark(M_PIVOT); r.clearMark(M_P2);
    r.clearMark(M_LO); r.clearMark(M_HI);
  }

  /* Musser's introsort, the shape libstdc++ ships: median of three
     quicksort, a depth limit of two log n after which that range is handed
     to heapsort, small ranges left alone and swept up by one insertion pass
     at the end. The mode readout says which of the three is running. */
  function introsort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var limit = 2 * Math.floor(log2(n));
    var st = [0, n - 1, limit];
    while (st.length) {
      var d = st.pop(), hi = st.pop(), lo = st.pop();
      while (hi - lo > 16) {
        r.setMem(((st.length / 3) | 0) + 1);
        if (d === 0) {
          r.phase(P_MODE, 1);
          heapRange(r, lo, hi);
          r.doneRange(lo, hi);
          r.phase(P_MODE, 0);
          lo = hi + 1;
          break;
        }
        d--;
        median3(r, lo, hi);
        var p = lomuto(r, lo, hi);
        r.done(p);
        if (p - lo < hi - p) { st.push(lo, p - 1, d); lo = p + 1; }
        else { st.push(p + 1, hi, d); hi = p - 1; }
      }
    }
    r.setMem(0);
    r.phase(P_MODE, 2);
    r.clearMark(M_LO); r.clearMark(M_HI); r.clearMark(M_PIVOT);
    insertion(r);
    r.phase(P_MODE, 0);
  }

  /* ---------- heaps and trees ---------- */

  function heapsort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var i;
    r.phase(P_MODE, 0);
    for (i = (n >> 1) - 1; i >= 0; i--) { siftDown(r, 0, i, n); }
    r.phase(P_MODE, 1);
    for (i = n - 1; i > 0; i--) {
      r.swap(0, i);
      r.done(i);
      r.mark(M_HEAP, i);
      siftDown(r, 0, 0, i);
    }
    r.done(0);
    r.clearMark(M_HEAP);
  }

  /* Dijkstra's smoothsort, done properly: a string of Leonardo heaps whose
     sizes are held in a bitmap, so an already sorted array costs a linear
     pass and a random one costs n log n. Sift repairs one heap, trinkle
     repairs the string of roots. */
  var LP = (function () {
    var a = [1, 1], i;
    for (i = 2; i < 46; i++) { a.push(a[i - 1] + a[i - 2] + 1); }
    return a;
  })();
  function ntz(x) { return 31 - Math.clz32(x & -x); }

  function smoothsort(r) {
    var n = r.n;
    if (n < 2) { return; }

    function sift(pshift, head) {
      r.hold(head);
      while (pshift > 1) {
        var rt = head - 1;
        var lf = head - 1 - LP[pshift - 2];
        if (r.cmpHeld(lf) <= 0 && r.cmpHeld(rt) <= 0) { break; }
        if (r.cmpAt(lf, rt) >= 0) { r.move(head, lf); head = lf; pshift -= 1; }
        else { r.move(head, rt); head = rt; pshift -= 2; }
      }
      r.drop(head);
    }

    function trinkle(p, pshift, head, trusty) {
      r.hold(head);
      while (p !== 1) {
        var stepson = head - LP[pshift];
        if (r.cmpHeld(stepson) <= 0) { break; }
        if (!trusty && pshift > 1) {
          var rt = head - 1;
          var lf = head - 1 - LP[pshift - 2];
          if (r.cmpAt(rt, stepson) >= 0 || r.cmpAt(lf, stepson) >= 0) { break; }
        }
        r.move(head, stepson);
        head = stepson;
        var trail = ntz(p & ~1);
        p >>>= trail; pshift += trail;
        trusty = false;
      }
      if (!trusty) { r.drop(head); sift(pshift, head); }
    }

    var p = 1, pshift = 1, head = 0;
    while (head < n - 1) {
      if ((p & 3) === 3) {
        sift(pshift, head);
        p >>>= 2; pshift += 2;
      } else {
        if (LP[pshift - 1] >= n - 1 - head) { trinkle(p, pshift, head, false); }
        else { sift(pshift, head); }
        if (pshift === 1) { p <<= 1; pshift--; }
        else { p <<= (pshift - 1); pshift = 1; }
      }
      p |= 1; head++;
      r.mark(M_HEAP, head);
    }
    trinkle(p, pshift, head, false);
    while (pshift !== 1 || p !== 1) {
      if (pshift <= 1) {
        var trail = ntz(p & ~1);
        p >>>= trail; pshift += trail;
      } else {
        p <<= 2; p ^= 7; pshift -= 2;
        trinkle(p >>> 1, pshift + 1, head - LP[pshift] - 1, true);
        trinkle(p, pshift, head - 1, true);
      }
      head--;
      r.done(head + 1);
      r.mark(M_HEAP, head);
    }
    r.done(0);
    r.clearMark(M_HEAP);
  }

  /* An unbalanced binary search tree built over the positions, then read out
     in order. Equal keys go right, so it comes out stable. Feed it something
     already sorted and the tree is a list, which is the lesson. */
  function treeSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var left = new Int32Array(n).fill(-1);
    var right = new Int32Array(n).fill(-1);
    r.setMem(2 * n);
    for (var i = 1; i < n; i++) {
      var cur = 0;
      r.mark(M_CUR, i);
      for (;;) {
        if (r.cmpAt(i, cur) < 0) {
          if (left[cur] < 0) { left[cur] = i; break; }
          cur = left[cur];
        } else {
          if (right[cur] < 0) { right[cur] = i; break; }
          cur = right[cur];
        }
      }
    }
    r.needAux(n); r.setMem(2 * n + n);
    var st = [], node = 0, k = 0;
    while (st.length || node !== -1) {
      while (node !== -1) { st.push(node); node = left[node]; }
      node = st.pop();
      r.toAux(k++, node);
      node = right[node];
    }
    for (var j = 0; j < n; j++) { r.frAux(j, j); }
    r.clearMark(M_CUR);
  }

  /* ---------- without comparisons ---------- */

  function countingSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var rg = r.keyRange(), lo = rg[0], K = rg[1] - rg[0] + 1;
    var cnt = new Int32Array(K + 1), i, v;
    r.setMem(K);
    r.buckets(K);
    for (i = 0; i < n; i++) { v = r.read(i) - lo; cnt[v]++; r.bump(v); }
    var s = 0;
    for (i = 0; i < K; i++) { var c = cnt[i]; cnt[i] = s; s += c; }
    r.needAux(n); r.setMem(K + n);
    for (i = 0; i < n; i++) { v = r.read(i) - lo; r.toAux(cnt[v]++, i); }
    for (i = 0; i < n; i++) { r.frAux(i, i); }
  }

  function digitsOf(span, base) {
    var passes = 1, m = span;
    while (m >= base) { m = Math.floor(m / base); passes++; }
    return passes;
  }

  function radixLSD(r) {
    var n = r.n;
    if (n < 2) { return; }
    var B = 10;
    var rg = r.keyRange(), lo = rg[0], span = rg[1] - rg[0];
    var passes = digitsOf(span, B);
    r.needAux(n);
    r.setMem(n + B);
    var cnt = new Int32Array(B + 1), exp = 1, i, d;
    for (var pass = 0; pass < passes; pass++) {
      r.phase(P_DIGIT, pass);
      r.buckets(B);
      cnt.fill(0);
      for (i = 0; i < n; i++) { d = Math.floor((r.read(i) - lo) / exp) % B; cnt[d]++; r.bump(d); }
      var s = 0;
      for (i = 0; i < B; i++) { var c = cnt[i]; cnt[i] = s; s += c; }
      for (i = 0; i < n; i++) { d = Math.floor((r.read(i) - lo) / exp) % B; r.toAux(cnt[d]++, i); }
      for (i = 0; i < n; i++) { r.frAux(i, i); }
      exp *= B;
    }
  }

  function radixMSD(r) {
    var n = r.n;
    if (n < 2) { return; }
    var B = 10;
    var rg = r.keyRange(), base = rg[0], span = rg[1] - rg[0];
    var passes = digitsOf(span, B);
    var top = Math.pow(B, passes - 1);
    r.needAux(n);
    r.setMem(n + B);
    var st = [0, n - 1, top];
    while (st.length) {
      var exp = st.pop(), hi = st.pop(), lo = st.pop();
      if (hi <= lo || exp < 1) { continue; }
      r.mark(M_LO, lo); r.mark(M_HI, hi);
      r.phase(P_DIGIT, passes - 1 - Math.round(Math.log(exp) / Math.log(B)));
      r.buckets(B);
      var cnt = new Int32Array(B), start = new Int32Array(B), off = new Int32Array(B);
      var i, d;
      for (i = lo; i <= hi; i++) { d = Math.floor((r.read(i) - base) / exp) % B; cnt[d]++; r.bump(d); }
      var s = lo;
      for (i = 0; i < B; i++) { start[i] = s; off[i] = s; s += cnt[i]; }
      for (i = lo; i <= hi; i++) { d = Math.floor((r.read(i) - base) / exp) % B; r.toAux(off[d]++, i); }
      for (i = lo; i <= hi; i++) { r.frAux(i, i); }
      if (exp > 1) {
        for (i = B - 1; i >= 0; i--) {
          if (cnt[i] > 1) { st.push(start[i], start[i] + cnt[i] - 1, Math.floor(exp / B)); }
          else if (cnt[i] === 1) { r.done(start[i]); }
        }
      } else {
        r.doneRange(lo, hi);
      }
    }
    r.clearMark(M_LO); r.clearMark(M_HI);
  }

  function bucketSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var rg = r.keyRange(), lo = rg[0], span = rg[1] - rg[0] + 1;
    var K = Math.max(2, Math.min(NB, Math.round(Math.sqrt(n))));
    function binOf(key) {
      var b = Math.floor((key - lo) * K / span);
      return b < 0 ? 0 : b >= K ? K - 1 : b;
    }
    r.buckets(K);
    var cnt = new Int32Array(K), start = new Int32Array(K), off = new Int32Array(K);
    var i, b;
    for (i = 0; i < n; i++) { b = binOf(r.read(i)); cnt[b]++; r.bump(b); }
    r.needAux(n); r.setMem(n + K);
    var s = 0;
    for (i = 0; i < K; i++) { start[i] = s; off[i] = s; s += cnt[i]; }
    for (i = 0; i < n; i++) { b = binOf(r.read(i)); r.toAux(off[b]++, i); }
    for (i = 0; i < n; i++) { r.frAux(i, i); }
    r.setMem(K);
    for (b = 0; b < K; b++) {
      var s0 = start[b], e0 = start[b] + cnt[b] - 1;
      if (e0 > s0) {
        r.mark(M_LO, s0); r.mark(M_HI, e0);
        insertionRange(r, s0, e0);
      }
      if (e0 >= s0) { r.doneRange(s0, e0); }
    }
    r.clearMark(M_LO); r.clearMark(M_HI);
    r.setMem(0);
  }

  /* One hole per possible key. No counting pass and no prefix sums: every
     element is dropped into its hole on sight, and the holes are poured out
     left to right. It is counting sort's simpler cousin and it pays for that
     with a hole for every key in the range, whether anything lands in it. */
  function pigeonhole(r) {
    var n = r.n;
    if (n < 2) { return; }
    var rg = r.keyRange(), lo = rg[0], span = rg[1] - rg[0] + 1;
    var holes = [], i;
    for (i = 0; i < span; i++) { holes.push(null); }
    r.setMem(span);
    r.buckets(span);
    for (i = 0; i < n; i++) {
      var h = r.read(i) - lo;
      if (holes[h] === null) { holes[h] = []; }
      holes[h].push(i);
      r.bump(h);
    }
    r.needAux(n); r.setMem(span + n);
    var k = 0;
    for (i = 0; i < span; i++) {
      var list = holes[i];
      if (!list) { continue; }
      for (var j = 0; j < list.length; j++) { r.toAux(k++, list[j]); }
    }
    for (i = 0; i < n; i++) { r.frAux(i, i); }
  }

  /* ---------- the jokes ---------- */

  function bogo(r) {
    var n = r.n, tries = 0, i, ok;
    for (;;) {
      ok = true;
      for (i = 0; i + 1 < n; i++) { if (r.cmpAt(i, i + 1) > 0) { ok = false; break; } }
      if (ok) { break; }
      if (tries > 400000) { break; }
      for (i = n - 1; i > 0; i--) {
        var j = (r.rnd() * (i + 1)) | 0;
        if (j !== i) { r.swap(i, j); }
      }
      tries++;
      r.phase(P_PASS, tries);
    }
    r.phase(P_PASS, tries);
  }

  function stooge(r) {
    (function rec(lo, hi) {
      if (r.cmpAt(lo, hi) > 0) { r.swap(lo, hi); }
      var len = hi - lo + 1;
      if (len >= 3) {
        var t = Math.floor(len / 3);
        r.mark(M_LO, lo); r.mark(M_HI, hi);
        rec(lo, hi - t);
        rec(lo + t, hi);
        rec(lo, hi - t);
      }
    })(0, r.n - 1);
    r.clearMark(M_LO); r.clearMark(M_HI);
  }

  function pancake(r) {
    function flip(k) { for (var i = 0, j = k; i < j; i++, j--) { r.swap(i, j); } }
    for (var sz = r.n; sz > 1; sz--) {
      var m = 0;
      r.mark(M_HI, sz - 1);
      for (var i = 1; i < sz; i++) { if (r.cmpAt(i, m) > 0) { m = i; } }
      r.mark(M_CUR, m);
      if (m !== sz - 1) {
        if (m > 0) { flip(m); }
        flip(sz - 1);
      }
      r.done(sz - 1);
    }
    r.done(0);
    r.clearMark(M_HI); r.clearMark(M_CUR);
  }

  /* Two sorting networks. A network is a fixed list of compare and exchange
     pairs that sorts any input, so every one of them could fire at the same
     instant on hardware that had the wires for it. Both want a power of two,
     and the page gives them one rather than padding behind your back. */
  function ce(r, i, j, up) {
    r.net(i, j);
    var s = r.cmpAt(i, j);
    if (up ? s > 0 : s < 0) { r.swap(i, j); }
  }

  function bitonic(r) {
    var n = r.n, layer = 0;
    if (n < 2) { return; }
    function merge(lo, cnt, up) {
      if (cnt <= 1) { return; }
      var m = cnt >> 1, i;
      r.phase(P_LAYER, ++layer & NONE);
      for (i = lo; i < lo + m; i++) { ce(r, i, i + m, up); }
      merge(lo, m, up);
      merge(lo + m, m, up);
    }
    (function sort(lo, cnt, up) {
      if (cnt <= 1) { return; }
      var m = cnt >> 1;
      sort(lo, m, true);
      sort(lo + m, m, false);
      merge(lo, cnt, up);
    })(0, n, true);
  }

  function oddEvenMerge(r) {
    var n = r.n, layer = 0;
    if (n < 2) { return; }
    function oem(lo, cnt, step) {
      var m = step * 2;
      if (m < cnt) {
        oem(lo, cnt, m);
        oem(lo + step, cnt, m);
        r.phase(P_LAYER, ++layer & NONE);
        for (var i = lo + step; i + step < lo + cnt; i += m) { ce(r, i, i + step, true); }
      } else {
        r.phase(P_LAYER, ++layer & NONE);
        ce(r, lo, lo + step, true);
      }
    }
    (function sort(lo, cnt) {
      if (cnt <= 1) { return; }
      var m = cnt >> 1;
      sort(lo, m); sort(lo + m, m);
      oem(lo, cnt, 1);
    })(0, n);
  }


  /* ---------- ten more, each for a different reason ---------- */

  /* Cycle sort. Every element is picked up once and put down once, in its
     final place, so the write count is the smallest any sort can manage:
     one per element that was not already home. It pays for that with a full
     scan per element to work out where home is. */
  function cycleSort(r) {
    var n = r.n, start, i;
    for (start = 0; start < n - 1; start++) {
      r.hold(start);
      var pos = start;
      r.mark(M_LO, start);
      for (i = start + 1; i < n; i++) { if (r.cmpHeld(i) < 0) { pos++; } }
      if (pos === start) { r.done(start); continue; }
      while (pos < n - 1 && r.cmpHeld(pos) === 0) { pos++; }
      r.exch(pos);
      while (pos !== start) {
        pos = start;
        for (i = start + 1; i < n; i++) { if (r.cmpHeld(i) < 0) { pos++; } }
        while (pos < n - 1 && r.cmpHeld(pos) === 0) { pos++; }
        r.exch(pos);
      }
      r.done(start);
    }
    r.done(n - 1);
    r.clearMark(M_LO);
  }

  /* Strand sort. Pull the longest increasing run you can find out of what is
     left, in one pass, and merge it onto the answer. Input already in order
     comes out in a single strand for a linear cost. */
  function strandSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    /* Two halves of one buffer: the answer builds up in the bottom half and
       each new strand lands in the top half. Merging the two into the bottom
       half from the top down is safe because the destination is longer than
       the answer by exactly the strand, so the write pointer is never below
       the read pointer. Doing it back inside the array instead, which is
       where the first version put it, quietly overwrote answer elements that
       had not been read yet. */
    r.needAux(2 * n); r.setMem(2 * n);
    var m = n, res = 0, z;
    while (m > 0) {
      var s = 1, w = 0, i;
      r.toAux(n, 0);
      r.phase(P_RUN, m);
      for (i = 1; i < m; i++) {
        if (r.cmpAux(i, n + s - 1) >= 0) { r.toAux(n + s, i); s++; }
        else { if (w !== i) { r.move(w, i); } w++; }
      }
      m = w;
      r.mark(M_HI, m);
      var a = res - 1, b = s - 1, k = res + s - 1;
      while (a >= 0 && b >= 0) {
        if (r.cmpAA(a, n + b) > 0) { if (k !== a) { r.auxMove(k, a); } k--; a--; }
        else { r.auxMove(k, n + b); k--; b--; }
      }
      while (b >= 0) { r.auxMove(k, n + b); k--; b--; }
      res += s;
    }
    for (z = 0; z < n; z++) { r.frAux(z, z); }
    r.clearMark(M_HI);
  }

  /* Patience sort. Deal the array into piles the way you deal patience: a
     card goes on the leftmost pile whose top card it does not exceed, or
     starts a new pile. The number of piles is the length of the longest
     increasing subsequence, which is the real idea here. Then merge the
     piles, which are each already in order. */
  function patienceSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var piles = [], i, p;
    for (i = 0; i < n; i++) {
      var lo = 0, hi = piles.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (r.cmpAt(i, piles[mid][piles[mid].length - 1]) <= 0) { hi = mid; } else { lo = mid + 1; }
      }
      if (lo === piles.length) { piles.push([i]); r.buckets(piles.length); }
      else { piles[lo].push(i); }
      r.bump(lo);
      r.setMem(n + piles.length);
    }
    /* a binary heap over the pile tops, so the merge is n log k */
    var heap = [], hn = 0;
    function top(pi) { return piles[pi][piles[pi].length - 1]; }
    function up(j) {
      while (j > 0) {
        var par = (j - 1) >> 1;
        if (r.cmpAt(top(heap[j]), top(heap[par])) >= 0) { break; }
        var t = heap[j]; heap[j] = heap[par]; heap[par] = t; j = par;
      }
    }
    function down(j) {
      for (;;) {
        var l = 2 * j + 1, rr = 2 * j + 2, best = j;
        if (l < hn && r.cmpAt(top(heap[l]), top(heap[best])) < 0) { best = l; }
        if (rr < hn && r.cmpAt(top(heap[rr]), top(heap[best])) < 0) { best = rr; }
        if (best === j) { return; }
        var t = heap[j]; heap[j] = heap[best]; heap[best] = t; j = best;
      }
    }
    for (p = 0; p < piles.length; p++) { heap[hn++] = p; up(hn - 1); }
    r.needAux(n);
    var k = 0;
    while (hn > 0) {
      var pi = heap[0];
      r.toAux(k++, piles[pi].pop());
      if (piles[pi].length === 0) { heap[0] = heap[--hn]; if (hn) { down(0); } }
      else { down(0); }
    }
    for (i = 0; i < n; i++) { r.frAux(i, i); }
  }

  /* Timsort. Find the runs that are already there, extend the short ones to
     a minimum length with binary insertion, and merge them under Peters's
     stack rules, which keep the run lengths falling away like a Fibonacci
     sequence so no merge is ever badly lopsided. Galloping is left out: it
     is the one part that only pays on data with long stretches from one run,
     and leaving it out keeps this readable. */
  function timSort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var minrun = n, rr = 0;
    while (minrun >= 64) { rr |= minrun & 1; minrun >>= 1; }
    minrun += rr;
    r.needAux(n >> 1 ? (n >> 1) + 1 : 1);
    var stack = [];

    function reverse(lo, hi) { while (lo < hi) { r.swap(lo++, hi--); } }
    function countRun(lo) {
      if (lo + 1 >= n) { return 1; }
      var hi = lo + 1;
      if (r.cmpAt(hi, lo) < 0) {
        while (hi + 1 < n && r.cmpAt(hi + 1, hi) < 0) { hi++; }
        reverse(lo, hi);
      } else {
        while (hi + 1 < n && r.cmpAt(hi + 1, hi) >= 0) { hi++; }
      }
      return hi - lo + 1;
    }
    function binInsert(lo, hi, startAt) {
      for (var i = startAt; i <= hi; i++) {
        r.hold(i);
        var a = lo, b = i;
        while (a < b) { var mid = (a + b) >> 1; if (r.cmpHeld(mid) > 0) { b = mid; } else { a = mid + 1; } }
        for (var j = i - 1; j >= a; j--) { r.move(j + 1, j); }
        if (a !== i) { r.drop(a); }
      }
    }
    function mergeAt(k) {
      var A = stack[k], B = stack[k + 1];
      var lo = A[0], mid = A[0] + A[1] - 1, hi = B[0] + B[1] - 1;
      r.phase(P_RUN, hi - lo + 1);
      r.mark(M_LO, lo); r.mark(M_MID, mid); r.mark(M_HI, hi);
      /* copy the smaller side out, then merge back into place */
      if (A[1] <= B[1]) {
        var la = A[1], i;
        for (i = 0; i < la; i++) { r.toAux(i, lo + i); }
        var p = 0, q = mid + 1, w = lo;
        while (p < la && q <= hi) {
          if (r.cmpAux(q, p) < 0) { r.move(w++, q++); } else { r.frAux(w++, p++); }
        }
        while (p < la) { r.frAux(w++, p++); }
      } else {
        var lb = B[1], j;
        for (j = 0; j < lb; j++) { r.toAux(j, mid + 1 + j); }
        var pp = mid, qq = lb - 1, ww = hi;
        while (pp >= lo && qq >= 0) {
          if (r.cmpAux(pp, qq) > 0) { r.move(ww--, pp--); } else { r.frAux(ww--, qq--); }
        }
        while (qq >= 0) { r.frAux(ww--, qq--); }
      }
      stack[k] = [lo, hi - lo + 1];
      stack.splice(k + 1, 1);
    }
    function collapse() {
      while (stack.length > 1) {
        var k = stack.length - 2;
        if (stack.length >= 3 && stack[k - 1][1] <= stack[k][1] + stack[k + 1][1]) {
          if (stack[k - 1][1] < stack[k + 1][1]) { k--; }
          mergeAt(k);
        } else if (stack[k][1] <= stack[k + 1][1]) {
          mergeAt(k);
        } else { break; }
      }
    }
    var lo = 0;
    while (lo < n) {
      var len = countRun(lo);
      if (len < minrun) {
        var want = Math.min(minrun, n - lo);
        binInsert(lo, lo + want - 1, lo + len);
        len = want;
      }
      r.setMem((n >> 1) + stack.length * 2);
      stack.push([lo, len]);
      collapse();
      lo += len;
    }
    while (stack.length > 1) { mergeAt(stack.length - 2); }
    r.clearMark(M_LO); r.clearMark(M_MID); r.clearMark(M_HI);
  }

  /* Merging two sorted halves with no buffer at all, by cutting both in the
     right place and rotating the middle. The comparisons stay n log n and
     the writes go up to n log squared n, which is the trade every in place
     merge makes and the reason the plain one keeps its buffer. */
  function inPlaceMerge(r) {
    var n = r.n;
    if (n < 2) { return; }
    function rev(a, b) { while (a < b) { r.swap(a++, b--); } }
    function rotate(first, middle, last) {
      if (first >= middle || middle >= last) { return; }
      rev(first, middle - 1); rev(middle, last - 1); rev(first, last - 1);
    }
    function lowerBound(first, last, ref) {
      while (first < last) {
        var mid = (first + last) >> 1;
        if (r.cmpAt(mid, ref) < 0) { first = mid + 1; } else { last = mid; }
      }
      return first;
    }
    function upperBound(first, last, ref) {
      while (first < last) {
        var mid = (first + last) >> 1;
        if (r.cmpAt(ref, mid) < 0) { last = mid; } else { first = mid + 1; }
      }
      return first;
    }
    function merge(first, middle, last) {
      if (first >= middle || middle >= last) { return; }
      if (last - first === 2) { if (r.cmpAt(middle, first) < 0) { r.swap(first, middle); } return; }
      r.mark(M_LO, first); r.mark(M_MID, middle); r.mark(M_HI, last - 1);
      var c1, c2;
      if (middle - first > last - middle) {
        c1 = first + ((middle - first) >> 1);
        c2 = lowerBound(middle, last, c1);
      } else {
        c2 = middle + ((last - middle) >> 1);
        c1 = upperBound(first, middle, c2);
      }
      rotate(c1, middle, c2);
      var nm = c1 + (c2 - middle);
      merge(first, c1, nm);
      merge(nm, c2, last);
    }
    (function rec(first, last) {
      if (last - first < 2) { return; }
      var mid = first + ((last - first) >> 1);
      rec(first, mid); rec(mid, last);
      r.phase(P_RUN, last - first);
      merge(first, mid, last);
    })(0, n);
    r.clearMark(M_LO); r.clearMark(M_MID); r.clearMark(M_HI);
  }

  /* Library sort, which is insertion sort with the shelf left half empty so
     that inserting a book usually only shifts one or two others. It buys
     n log n expected time out of an n squared algorithm with nothing but
     spare room, and pays for it by rebalancing the shelf as it doubles. */
  function librarySort(r) {
    var n = r.n;
    if (n < 2) { return; }
    var cap = 2 * n + 2;
    r.needAux(cap); r.setMem(cap);
    var used = new Uint8Array(cap);
    var slot = [];                       /* shelf positions of the books, in order */
    var i, t, w;

    /* Gather everything to the front, then lay it out again with a gap
       between each. Because slot is ascending, slot[i] is never less than i,
       so gathering downwards never lands on a book that has not moved yet,
       and spreading from the top never lands on one either. */
    function rebalance() {
      var c = slot.length, k;
      for (k = 0; k < c; k++) { if (slot[k] !== k) { r.auxMove(k, slot[k]); } }
      used.fill(0);
      var step = Math.max(2, Math.floor(cap / (c + 1)));
      for (k = c - 1; k >= 0; k--) {
        var to = Math.min(cap - 1, (k + 1) * step);
        if (to !== k) { r.auxMove(to, k); }
        slot[k] = to;
      }
      for (k = 0; k < c; k++) { used[slot[k]] = 1; }
      r.phase(P_PASS, c);
    }

    r.toAux(cap >> 1, 0);
    slot.push(cap >> 1); used[cap >> 1] = 1;
    var mark = 1;

    for (i = 1; i < n; i++) {
      if (slot.length >= mark * 2) { rebalance(); mark = slot.length; }
      var lo = 0, hi = slot.length;
      while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (r.cmpAux(i, slot[mid]) < 0) { hi = mid; } else { lo = mid + 1; }
      }
      var left = lo > 0 ? slot[lo - 1] : -1;
      var right = lo < slot.length ? slot[lo] : cap;
      var put = -1, e;
      for (e = left + 1; e < right; e++) { if (!used[e]) { put = e; break; } }
      if (put < 0) {
        /* no gap where it belongs, so push the neighbours along. Between the
           three scans every cell on the shelf is looked at, and the shelf is
           twice as long as the number of books, so one of them always finds
           a free cell and there is never a retry to loop on. */
        e = right;
        while (e < cap && used[e]) { e++; }
        if (e < cap) {
          for (w = e; w > right; w--) { r.auxMove(w, w - 1); used[w] = 1; }
          used[right] = 0;
          for (t = lo; t < slot.length; t++) { if (slot[t] >= right && slot[t] < e) { slot[t]++; } }
          put = right;
        } else {
          e = left;
          while (e >= 0 && used[e]) { e--; }
          for (w = e; w < left; w++) { r.auxMove(w, w + 1); used[w] = 1; }
          used[left] = 0;
          for (t = lo - 1; t >= 0; t--) { if (slot[t] > e && slot[t] <= left) { slot[t]--; } }
          put = left;
        }
      }
      r.toAux(put, i);
      used[put] = 1;
      slot.splice(lo, 0, put);
    }

    for (i = 0; i < slot.length; i++) { if (slot[i] !== i) { r.auxMove(i, slot[i]); slot[i] = i; } }
    for (i = 0; i < n; i++) { r.frAux(i, i); }
    r.setMem(0);
  }

  /* Odd even transposition. Compare every even pair, then every odd pair,
     and repeat n times. Every comparison in a round is independent of every
     other, which is what it is for: on a row of n processors it sorts in n
     rounds rather than n squared comparisons of wall clock. */
  function oddEvenTransposition(r) {
    var n = r.n, i, round;
    for (round = 0; round < n; round++) {
      r.phase(P_LAYER, (round % NONE) + 1);
      var moved = false;
      for (i = round & 1; i + 1 < n; i += 2) {
        r.net(i, i + 1);
        if (r.cmpAt(i, i + 1) > 0) { r.swap(i, i + 1); moved = true; }
      }
      if (!moved && round > 0) { break; }
    }
  }

  /* American flag sort: MSD radix that keeps everything in the array. Count
     the digits, work out where each bucket starts, then walk a permutation
     cycle putting each element where it belongs and picking up whatever was
     there. No output buffer, only the counts. */
  function americanFlag(r) {
    var n = r.n;
    if (n < 2) { return; }
    var B = 10;
    var rg = r.keyRange(), base = rg[0], span = rg[1] - rg[0];
    var passes = digitsOf(span, B);
    var top = Math.pow(B, passes - 1);
    r.setMem(3 * B);
    var st = [0, n - 1, top];
    while (st.length) {
      var exp = st.pop(), hi = st.pop(), lo = st.pop();
      if (hi <= lo || exp < 1) { continue; }
      r.mark(M_LO, lo); r.mark(M_HI, hi);
      r.phase(P_DIGIT, passes - 1 - Math.round(Math.log(exp) / Math.log(B)));
      r.buckets(B);
      var cnt = new Int32Array(B), start = new Int32Array(B), next = new Int32Array(B);
      var i, d;
      function dig(k) { return Math.floor((r.read(k) - base) / exp) % B; }
      for (i = lo; i <= hi; i++) { cnt[dig(i)]++; r.bump(dig(i)); }
      var s = lo;
      for (i = 0; i < B; i++) { start[i] = s; next[i] = s; s += cnt[i]; }
      for (var b = 0; b < B; b++) {
        var end = start[b] + cnt[b];
        while (next[b] < end) {
          d = dig(next[b]);
          if (d === b) { next[b]++; }
          else { r.swap(next[b], next[d]); next[d]++; }
        }
      }
      if (exp > 1) {
        for (i = B - 1; i >= 0; i--) {
          if (cnt[i] > 1) { st.push(start[i], start[i] + cnt[i] - 1, Math.floor(exp / B)); }
          else if (cnt[i] === 1) { r.done(start[i]); }
        }
      } else { r.doneRange(lo, hi); }
    }
    r.clearMark(M_LO); r.clearMark(M_HI);
  }

  /* Radix exchange, which is quicksort with the pivot replaced by a bit.
     Sweep two pointers towards each other swapping anything on the wrong
     side of bit k, then recurse on both halves with the next bit down. No
     comparison between two elements ever happens. */
  function radixExchange(r) {
    var n = r.n;
    if (n < 2) { return; }
    var rg = r.keyRange(), base = rg[0], span = Math.max(1, rg[1] - rg[0]);
    var bit = 1;
    while (bit * 2 <= span) { bit *= 2; }
    var st = [0, n - 1, bit];
    while (st.length) {
      var m = st.pop(), hi = st.pop(), lo = st.pop();
      if (hi <= lo || m < 1) { continue; }
      r.mark(M_LO, lo); r.mark(M_HI, hi);
      r.phase(P_DIGIT, Math.round(Math.log(bit / m) / Math.LN2));
      var i = lo, j = hi;
      while (i <= j) {
        while (i <= j && ((r.read(i) - base) & m) === 0) { i++; }
        while (i <= j && ((r.read(j) - base) & m) !== 0) { j--; }
        if (i < j) { r.swap(i, j); i++; j--; }
      }
      if (m > 1) {
        st.push(lo, i - 1, m >> 1);
        st.push(i, hi, m >> 1);
      } else { r.doneRange(lo, hi); }
    }
    r.clearMark(M_LO); r.clearMark(M_HI);
  }

  /* Spaghetti sort, and the reason it is here is the lesson rather than the
     speed. Stand every rod on the table, lower your hand until it touches
     the tallest, take that one out, repeat. That really is linear in the
     number of rods, but only because the table did the comparing. Written
     down it needs a slot for every height a rod could be, at which point it
     is counting sort with a better story, and the hand coming down is the
     histogram being read from the top. */
  function spaghetti(r) {
    var n = r.n;
    if (n < 2) { return; }
    var rg = r.keyRange(), lo = rg[0], span = rg[1] - rg[0] + 1;
    var holes = [], i;
    for (i = 0; i < span; i++) { holes.push(null); }
    r.setMem(span);
    r.buckets(span);
    for (i = 0; i < n; i++) {
      var h = r.read(i) - lo;
      if (holes[h] === null) { holes[h] = []; }
      holes[h].push(i);
      r.bump(h);
    }
    r.needAux(n); r.setMem(span + n);
    var k = n - 1;
    for (i = span - 1; i >= 0; i--) {
      r.phase(P_HAND, Math.max(1, Math.min(NONE, lo + i)));
      var list = holes[i];
      if (!list) { continue; }
      for (var j = list.length - 1; j >= 0; j--) { r.toAux(k--, list[j]); }
    }
    r.phase(P_HAND, 0);
    for (i = 0; i < n; i++) { r.frAux(i, i); }
  }

  /* ---------- the register ----------
     `space` is the extra memory in the usual notation, `note` is the one
     line under the picker, `view` is what the sort looks best in and
     `size` is a rule the page has to obey before it can be run at all. */
  var Q2 = function (n) { return 1.8 * n * n + 8 * n; };
  var QN = function (n) { return 6 * n * Math.max(1, log2(n)) + 12 * n; };

  var ALGOS = [
    { id: "bubble", name: "Bubble", group: "quadratic", run: bubble, stable: true,
      space: "O(1)", best: "n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "swaps, and the settled tail growing by one a pass",
      note: "Every pass carries the largest value left to the far end, so the sorted tail grows by exactly one each time round." },
    { id: "cocktail", name: "Cocktail shaker", group: "quadratic", run: cocktail, stable: true,
      space: "O(1)", best: "n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "swaps, and both ends settling",
      note: "Bubble sort that walks back as well as forward, so a small value stranded at the top no longer crawls down one place a pass." },
    { id: "insertion", name: "Insertion", group: "quadratic", run: insertion, stable: true,
      space: "O(1)", best: "n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "writes against comparisons, and the sorted prefix",
      note: "The way you sort a hand of cards. Nearly sorted input costs almost nothing, which no other quadratic sort here can say." },
    { id: "binsertion", name: "Binary insertion", group: "quadratic", run: binaryInsertion, stable: true,
      space: "O(1)", best: "n log n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "comparisons falling to n log n while the writes stay quadratic",
      note: "Binary search finds the slot in log n comparisons, then the shift still costs a write per place moved. Watch the two counters part company." },
    { id: "selection", name: "Selection", group: "quadratic", run: selection, stable: false,
      space: "O(1)", best: "n squared", avg: "n squared", worst: "n squared", view: "dots",
      predict: Q2, shows: "the fewest writes of anything here, n minus one swaps",
      note: "It never gets faster and it never gets slower, but it writes less than any other sort on the page: one swap a pass, whatever the input." },
    { id: "gnome", name: "Gnome", group: "quadratic", run: gnome, stable: true,
      space: "O(1)", best: "n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "one pointer walking forwards and backwards",
      note: "One pointer, one rule: if the pair behind you is wrong, swap and step back, otherwise step forward. That is the whole algorithm." },
    { id: "comb", name: "Comb", group: "quadratic", run: comb, stable: false,
      space: "O(1)", best: "n log n", avg: "n squared over 2 to the p", worst: "n squared", view: "dots",
      predict: Q2, shows: "the shrinking gap",
      note: "Bubble sort with a gap that shrinks by a factor of about 1.3 each pass, which kills the stranded small values bubble sort crawls after." },
    { id: "shell", name: "Shell, Ciura gaps", group: "quadratic", run: shell, stable: false,
      space: "O(1)", best: "n log n", avg: "about n to the 1.25", worst: "n to the 4 over 3", view: "dots",
      predict: function (n) { return 30 * n * Math.max(1, log2(n)); },
      shows: "the gap sequence, and how far a value travels in one move",
      note: "Insertion sort run at a gap, then a smaller gap, down to one. The gaps are Ciura's, found by experiment rather than proved." },

    { id: "merge", name: "Merge, top down", group: "divide", run: mergeTopDown, stable: true,
      space: "O(n)", best: "n log n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "the buffer, the run being merged, and a flat n log n whatever you feed it",
      note: "Split to single elements, then merge pairs of sorted runs through a buffer. The one sort here whose count barely moves between best and worst input." },
    { id: "mergebu", name: "Merge, bottom up", group: "divide", run: mergeBottomUp, stable: true,
      space: "O(n)", best: "n log n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "run width doubling on every sweep",
      note: "The same merges without the recursion: sweep merging runs of one, then two, then four, all the way across." },
    { id: "quicklast", name: "Quicksort, last element pivot", group: "divide", run: quickWith("last"), stable: false,
      space: "O(log n) stack", best: "n log n", avg: "n log n", worst: "n squared", view: "bars",
      predict: QN, shows: "the pivot, the partition bounds, and the stack depth",
      note: "The textbook pivot and the textbook disaster: feed it sorted or reversed input and every partition is of size one." },
    { id: "quickrand", name: "Quicksort, random pivot", group: "divide", run: quickWith("rand"), stable: false,
      space: "O(log n) stack", best: "n log n", avg: "n log n", worst: "n squared", view: "bars",
      predict: QN, shows: "the same partition with the worst case made unlikely rather than impossible",
      note: "One line different and the sorted input disaster goes away, because no arrangement of the data can be the bad case twice running." },
    { id: "quickmed", name: "Quicksort, median of three", group: "divide", run: quickWith("med3"), stable: false,
      space: "O(log n) stack", best: "n log n", avg: "n log n", worst: "n squared", view: "bars",
      predict: QN, shows: "three extra comparisons a partition buying a much better split",
      note: "Look at the first, middle and last, take the middle one of those three. Cheap, and it handles sorted input without a coin toss." },
    { id: "dual", name: "Dual pivot quicksort", group: "divide", run: dualPivot, stable: false,
      space: "O(log n) stack", best: "n log n", avg: "n log n", worst: "n squared", view: "bars",
      predict: QN, shows: "two pivots and three parts coming out of one pass",
      note: "Yaroslavskiy's partition, the one Java 7 shipped. Two pivots split the range three ways at once, which is fewer passes over the data." },
    { id: "intro", name: "Introsort", group: "divide", run: introsort, stable: false,
      space: "O(log n) stack", best: "n log n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "the mode readout switching to heapsort when a partition goes bad",
      note: "What your standard library runs. Quicksort until the recursion gets too deep, heapsort for that range, one insertion pass to finish." },

    { id: "heap", name: "Heapsort", group: "heap", run: heapsort, stable: false,
      space: "O(1)", best: "n log n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "the heap being built, then eaten from the top",
      note: "Build a heap in place, then pull the largest off the top n times. Worth watching in the circle view, where the heap is visibly a tree." },
    { id: "smooth", name: "Smoothsort", group: "heap", run: smoothsort, stable: false,
      space: "O(1)", best: "n", avg: "n log n", worst: "n log n", view: "bars",
      predict: function (n) { return 30 * n * Math.max(1, log2(n)); },
      shows: "a string of Leonardo heaps, and a linear pass on sorted input",
      note: "Dijkstra's answer to heapsort's one flaw: it costs n log n even on sorted input. This one costs n. The heaps are Leonardo numbers long." },
    { id: "tree", name: "Tree sort", group: "heap", run: treeSort, stable: true,
      space: "O(n)", best: "n log n", avg: "n log n", worst: "n squared", view: "dots",
      predict: QN, shows: "the cost of an unbalanced tree on sorted input",
      note: "Put every element into an unbalanced binary search tree, then read the tree out in order. Feed it sorted input and the tree is a list." },

    { id: "counting", name: "Counting", group: "counting", run: countingSort, stable: true,
      space: "O(n + k)", best: "n + k", avg: "n + k", worst: "n + k", view: "field",
      predict: function (n) { return 14 * n + 400; },
      shows: "the histogram, then the running offsets placing every element once",
      note: "Count how many of each key there are, turn the counts into offsets, then drop each element straight where it belongs. No comparison anywhere." },
    { id: "radixlsd", name: "Radix LSD, base ten", group: "counting", run: radixLSD, stable: true,
      space: "O(n + k)", best: "n times digits", avg: "n times digits", worst: "n times digits", view: "field",
      predict: function (n) { return 60 * n + 400; },
      shows: "one stable counting pass per digit, least significant first",
      note: "Sort by the units digit, then the tens, then the hundreds. It only works because each pass is stable and leaves the earlier passes intact." },
    { id: "radixmsd", name: "Radix MSD, base ten", group: "counting", run: radixMSD, stable: true,
      space: "O(n + k)", best: "n times digits", avg: "n times digits", worst: "n times digits", view: "field",
      predict: function (n) { return 60 * n + 400; },
      shows: "buckets splitting into buckets, most significant digit first",
      note: "The other way round: split on the leading digit, then sort each bucket on the next one down. It can stop early where a bucket holds one thing." },
    { id: "bucket", name: "Bucket", group: "counting", run: bucketSort, stable: true,
      space: "O(n + k)", best: "n + k", avg: "n + k", worst: "n squared", view: "bars",
      predict: function (n) { return 3 * n * Math.max(1, log2(n)) + 20 * n; },
      shows: "root n buckets filling, then each one settling on its own",
      note: "Scatter into buckets by value, sort each bucket, read them back in order. Even data makes it linear, and a spike in the data makes it quadratic." },
    { id: "pigeonhole", name: "Pigeonhole", group: "counting", run: pigeonhole, stable: true,
      space: "O(n + k)", best: "n + k", avg: "n + k", worst: "n + k", view: "field",
      predict: function (n) { return 14 * n + 400; },
      shows: "one hole per possible key, whether anything lands in it or not",
      note: "Counting sort without the counting: every element goes straight into the hole for its key, then the holes are poured out left to right." },

    { id: "bogo", name: "Bogosort", group: "silly", run: bogo, stable: false,
      space: "O(1)", best: "n", avg: "n times n factorial", worst: "unbounded", view: "bars",
      predict: function () { return 1400000; }, size: { max: 8 },
      shows: "how many shuffles it took, which is why the array is eight long",
      note: "Shuffle. Check. Shuffle again. On eight elements it takes about forty thousand goes, and on twenty it would outlive the sun." },
    { id: "stooge", name: "Stooge", group: "silly", run: stooge, stable: false,
      space: "O(log n) stack", best: "n to the 2.71", avg: "n to the 2.71", worst: "n to the 2.71", view: "bars",
      predict: function (n) { return 3 * Math.pow(n, 2.71) + 100; }, size: { max: 100 },
      shows: "an exponent nobody would choose on purpose",
      note: "Sort the first two thirds, then the last two thirds, then the first two thirds again. It is correct, and it is worse than bubble sort." },
    { id: "pancake", name: "Pancake", group: "silly", run: pancake, stable: false,
      space: "O(1)", best: "n squared", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "flips, because a flip is the only move it is allowed",
      note: "The only move is to turn over a stack from the top. Find the biggest, flip it to the front, flip it to the back, repeat." },
    { id: "bitonic", name: "Bitonic network", group: "silly", run: bitonic, stable: false,
      space: "O(1)", best: "n log squared n", avg: "n log squared n", worst: "n log squared n", view: "bars",
      predict: function (n) { return 6 * n * Math.pow(Math.max(1, log2(n)), 2); }, size: { pow2: true },
      shows: "the comparators of the current layer, all of which could fire at once",
      note: "Not an algorithm so much as a wiring diagram: a fixed set of comparisons that sorts anything, and every comparison in a layer is independent." },
    { id: "oddeven", name: "Odd even merge network", group: "silly", run: oddEvenMerge, stable: false,
      space: "O(1)", best: "n log squared n", avg: "n log squared n", worst: "n log squared n", view: "bars",
      predict: function (n) { return 6 * n * Math.pow(Math.max(1, log2(n)), 2); }, size: { pow2: true },
      shows: "Batcher's network, a few comparators cheaper than bitonic",
      note: "Batcher's network from 1968, and still one of the smallest known. It merges the odd positions and the even positions and then fixes the seam." },
    { id: "cycle", name: "Cycle", group: "quadratic", run: cycleSort, stable: false,
      space: "O(1)", best: "n squared", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "the fewest writes any sort can manage, one per element",
      note: "Work out exactly where an element belongs, put it there, pick up whatever it displaced, repeat. Nothing is ever written twice." },
    { id: "library", name: "Library, gapped insertion", group: "quadratic", run: librarySort, stable: true,
      aux: 2, space: "O(n)", best: "n log n", avg: "n log n", worst: "n squared", view: "bars",
      predict: function (n) { return 40 * n * Math.max(1, log2(n)); },
      shows: "a shelf left half empty, and the rebalancing when it fills",
      note: "Insertion sort on a shelf with gaps left in it, so inserting a book usually shifts one or two others instead of half the shelf." },

    { id: "strand", name: "Strand", group: "divide", run: strandSort, stable: true,
      aux: 2, space: "O(n)", best: "n", avg: "n to the 1.5", worst: "n squared", view: "bars",
      predict: function (n) { return 40 * n * Math.sqrt(Math.max(1, n)); }, shows: "an increasing run pulled out whole, then merged onto the answer",
      note: "Pull out the longest increasing run you can see in one pass, merge it onto the answer, repeat. Sorted input comes out in one strand." },
    { id: "patience", name: "Patience", group: "divide", run: patienceSort, stable: false,
      space: "O(n)", best: "n log n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "the piles, whose number is the longest increasing subsequence",
      note: "Deal it out like patience: each card onto the leftmost pile it does not exceed. The pile count is the longest increasing subsequence." },
    { id: "tim", name: "Timsort", group: "divide", run: timSort, stable: true,
      space: "O(n)", best: "n", avg: "n log n", worst: "n log n", view: "bars",
      predict: QN, shows: "runs found rather than made, and the stack rules that keep merges even",
      note: "What Python and Java sort with. Find the runs already in the data, pad the short ones, merge under rules that stop any merge going lopsided." },
    { id: "inplacemerge", name: "Merge with no buffer", group: "divide", run: inPlaceMerge, stable: true,
      space: "O(log n) stack", best: "n log n", avg: "n log squared n", worst: "n log squared n", view: "bars",
      predict: function (n) { return 20 * n * Math.pow(Math.max(1, log2(n)), 2); },
      shows: "rotations doing the work a buffer would have done",
      note: "Merge two sorted halves with nothing spare: cut both in the right place and rotate the middle. Same comparisons, many more writes." },

    { id: "americanflag", name: "American flag", group: "counting", run: americanFlag, stable: false,
      space: "O(k)", best: "n times digits", avg: "n times digits", worst: "n times digits", view: "bars",
      predict: function (n) { return 80 * n + 400; },
      shows: "buckets filled by a permutation cycle with no output buffer at all",
      note: "MSD radix that stays in the array. Count the digits, then walk a cycle putting each element where it goes and picking up what was there." },
    { id: "radixexchange", name: "Radix exchange", group: "counting", run: radixExchange, stable: false,
      space: "O(log k) stack", best: "n times bits", avg: "n times bits", worst: "n times bits", view: "bars",
      predict: function (n) { return 40 * n + 400; },
      shows: "quicksort with a bit where the pivot would be",
      note: "Two pointers walk towards each other swapping anything on the wrong side of one bit, then both halves go again on the next bit down." },
    { id: "spaghetti", name: "Spaghetti", group: "silly", run: spaghetti, stable: true,
      space: "O(n + k)", best: "n + k", avg: "n + k", worst: "n + k", view: "bars",
      predict: function (n) { return 14 * n + 400; },
      shows: "the hand coming down, which is a histogram read from the top",
      note: "Stand the rods up, lower your hand, take the tallest. Linear, but only because the table did the comparing, and on paper it needs a slot per height." },
    { id: "oddeventrans", name: "Odd even transposition", group: "silly", run: oddEvenTransposition, stable: true,
      space: "O(1)", best: "n", avg: "n squared", worst: "n squared", view: "bars",
      predict: Q2, shows: "every comparison in a round independent of every other",
      note: "Compare all the even pairs, then all the odd pairs, n times over. On a row of n processors that is n rounds, not n squared." }
  ];

  var GROUPS = [
    { id: "quadratic", name: "The quadratic ones" },
    { id: "divide", name: "Divide and conquer" },
    { id: "heap", name: "Heaps and trees" },
    { id: "counting", name: "Without comparisons" },
    { id: "silly", name: "Jokes that teach something" }
  ];

  var BY_ID = {};
  ALGOS.forEach(function (a) { BY_ID[a.id] = a; });

  var VIEWS = [
    { id: "bars", name: "Bars" },
    { id: "dots", name: "Dots" },
    { id: "field", name: "Field" },
    { id: "circle", name: "Circle" },
    { id: "spiral", name: "Spiral" },
    { id: "disparity", name: "Disparity" }
  ];

  /* ---------- starting arrays ----------
     Every value is an integer between one and n, so the bar chart, the
     histogram and the radix passes are all talking about the same numbers. */
  function rng(seed) {
    var s = ((seed >>> 0) || 1) >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), s | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var DISTS = [
    { id: "random", name: "Random" },
    { id: "nearly", name: "Nearly sorted" },
    { id: "reversed", name: "Reversed" },
    { id: "sorted", name: "Already sorted" },
    { id: "few", name: "Few unique values" },
    { id: "sawtooth", name: "Sawtooth" },
    { id: "gaussian", name: "Gaussian" },
    { id: "organpipe", name: "Organ pipe" },
    { id: "plateau", name: "Steps" },
    { id: "tail", name: "Sorted, scrambled tail" },
    { id: "oneoff", name: "Sorted but for one" },
    { id: "equal", name: "All the same" },
    { id: "spike", name: "Flat with a spike" },
    { id: "runs", name: "Runs already in order" },
    { id: "custom", name: "The one you typed in" }
  ];

  function makeArray(n, dist, seed, given) {
    var rnd = rng(seed), a = new Array(n), i;
    if (n <= 0) { return a; }
    if (dist === "custom" && given && given.length) {
      for (i = 0; i < n; i++) { a[i] = given[i % given.length]; }
      return a;
    }
    for (i = 0; i < n; i++) { a[i] = i + 1; }
    if (dist === "sorted") { return a; }
    if (dist === "equal") { for (i = 0; i < n; i++) { a[i] = Math.max(1, n >> 1); } return a; }
    if (dist === "organpipe") {
      var h = Math.ceil(n / 2);
      for (i = 0; i < n; i++) { a[i] = 1 + Math.round(((i < h ? i : n - 1 - i) / Math.max(1, h - 1)) * (n - 1)); }
      return a;
    }
    if (dist === "plateau") {
      var steps = Math.max(2, Math.min(12, Math.round(Math.sqrt(n))));
      var per = Math.ceil(n / steps);
      for (i = 0; i < n; i++) { a[i] = Math.max(1, Math.round(((Math.floor(i / per) + 1) / steps) * n)); }
      for (i = n - 1; i > 0; i--) { var jj = (rnd() * (i + 1)) | 0; var tt2 = a[i]; a[i] = a[jj]; a[jj] = tt2; }
      return a;
    }
    if (dist === "tail") {
      var from = Math.floor(n * 0.8);
      for (i = n - 1; i > from; i--) {
        var j2 = from + ((rnd() * (i - from + 1)) | 0);
        var t2 = a[i]; a[i] = a[j2]; a[j2] = t2;
      }
      return a;
    }
    if (dist === "oneoff") {
      if (n > 2) { var k2 = 1 + ((rnd() * (n - 2)) | 0); var t3 = a[k2]; a[k2] = a[n - 1]; a[n - 1] = t3; }
      return a;
    }
    if (dist === "spike") {
      var mid = n >> 1;
      for (i = 0; i < n; i++) { a[i] = Math.max(1, (n >> 3) + ((rnd() * Math.max(1, n >> 4)) | 0)); }
      for (i = Math.max(0, mid - 2); i <= Math.min(n - 1, mid + 2); i++) { a[i] = n; }
      return a;
    }
    if (dist === "runs") {
      var rl = Math.max(2, Math.round(n / 8));
      var v = 0;
      for (i = 0; i < n; i++) {
        if (i % rl === 0) { v = 1 + ((rnd() * Math.max(1, n - rl)) | 0); }
        a[i] = Math.min(n, v + (i % rl));
      }
      return a;
    }
    if (dist === "reversed") { a.reverse(); return a; }
    if (dist === "nearly") {
      var swaps = Math.max(1, Math.round(n / 16));
      for (i = 0; i < swaps; i++) {
        var p = (rnd() * n) | 0;
        var q = Math.min(n - 1, Math.max(0, p + 1 + ((rnd() * 4) | 0)));
        var t = a[p]; a[p] = a[q]; a[q] = t;
      }
      return a;
    }
    if (dist === "few") {
      var levels = Math.max(2, Math.min(6, Math.ceil(n / 4)));
      for (i = 0; i < n; i++) {
        var L = 1 + ((rnd() * levels) | 0);
        a[i] = Math.max(1, Math.round(L * n / levels));
      }
      return a;
    }
    if (dist === "sawtooth") {
      var teeth = Math.max(2, Math.min(6, Math.round(n / 40) || 2));
      var period = Math.max(2, Math.ceil(n / teeth));
      for (i = 0; i < n; i++) {
        a[i] = 1 + Math.round(((i % period) / (period - 1)) * (n - 1));
      }
      return a;
    }
    if (dist === "gaussian") {
      for (i = 0; i < n; i++) {
        var u = Math.max(1e-9, rnd()), v = rnd();
        var z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
        var x = Math.round(n / 2 + z * n / 6);
        a[i] = Math.max(1, Math.min(n, x));
      }
      return a;
    }
    for (i = n - 1; i > 0; i--) {
      var j = (rnd() * (i + 1)) | 0;
      var tt = a[i]; a[i] = a[j]; a[j] = tt;
    }
    return a;
  }

  /* the size an algorithm will actually accept, given what was asked for */
  function fitSize(algoId, n) {
    var a = BY_ID[algoId];
    if (n > MAX_N) { n = MAX_N; }
    /* `aux` is how many scratch cells this one wants per element, and those
       are indexed by the same fourteen bits, so it caps the length too */
    if (a && a.aux > 1) { n = Math.min(n, Math.floor((MAX_N - 4) / a.aux)); }
    if (!a || !a.size) { return n; }
    if (a.size.max) { n = Math.min(n, a.size.max); }
    if (a.size.pow2) {
      var p = 2;
      while (p * 2 <= n) { p *= 2; }
      n = Math.max(2, p);
    }
    return n;
  }

  /* ---------- one recorded run ---------- */
  function record(values, algoId, opt) {
    opt = opt || {};
    var algo = BY_ID[algoId];
    if (!algo) { throw new Error("sortlab: no algorithm " + algoId); }
    var n = values.length;

    /* the honest clock: the same work with the tape switched off, so the
       number is the sort rather than the sort plus the instrument */
    var clean = new Rec(values, { record: false, key: opt.key || null, seed: opt.seed || 1 });
    var t0 = CLOCK.now();
    algo.run(clean);
    var ms = CLOCK.now() - t0;

    var cap = Math.min(MAX_OPS, Math.max(4096, Math.ceil((algo.predict ? algo.predict(n) : 8 * n) * 1.1)));
    var r = new Rec(values, { record: true, key: opt.key || null, seed: opt.seed || 1, cap: cap });
    algo.run(r);

    var init = new Int32Array(values);
    var maxKey = 0, i;
    var kf = opt.key || function (v) { return v; };
    for (i = 0; i < n; i++) { var k = kf(init[i]); if (k > maxKey) { maxKey = k; } }

    /* where each key belongs once sorted, for the disparity view. Duplicates
       share the middle of their block, so a run of equal values reads as one
       flat line rather than a staircase nobody could have reached. */
    var keys = new Int32Array(n);
    for (i = 0; i < n; i++) { keys[i] = kf(init[i]); }
    var sorted = Int32Array.from(keys).sort();
    var target = new Float64Array(maxKey + 2);
    i = 0;
    while (i < n) {
      var j = i;
      while (j + 1 < n && sorted[j + 1] === sorted[i]) { j++; }
      target[sorted[i]] = (i + j) / 2;
      i = j + 1;
    }

    return {
      algo: algo, id: algoId, n: n,
      buf: r.buf, len: r.len, over: r.over,
      auxLen: r.auxLen,
      init: init, final: r.a,
      cmp: r.cCmp, swaps: r.cSwaps, writes: r.cWrites, reads: r.cReads, peak: r.peak,
      ms: ms, maxKey: maxKey || 1, target: target,
      key: kf
    };
  }

  /* ---------- the playhead ----------
     State is whatever the tape says after `pos` operations. Forward is a
     switch in a loop. Backward restores the nearest keyframe and runs
     forward from there, which is why stepping back costs the same as
     stepping forward. Keyframes are built the first time somebody goes
     backwards and not before, because most runs are only ever watched. */
  function Player(run) {
    var n = run.n;
    this.run = run;
    this.n = n;
    this.arr = new Int32Array(n);
    this.aux = new Int32Array(Math.max(1, run.auxLen));
    this.settled = new Uint8Array(n);
    this.bins = new Int32Array(NB);
    this.marks = new Int32Array(NMARK);
    this.phases = new Int32Array(NPHASE);
    this.heat = new Float32Array(n);
    this.auxHeat = new Float32Array(Math.max(1, run.auxLen));
    this.ring = new Int32Array(64);
    this.ringP = 0;
    this.hotN = 0;
    /* a network's comparators are kept as a rolling window rather than one
       layer at a time: the recursion emits a layer of one pair at its
       deepest level, and a single arc says nothing about the wiring. Half
       the array is one full parallel layer's worth, which is what the
       picture wants to show. */
    this.netCap = Math.min(1024, Math.max(24, n >> 1));
    this.netI = new Int32Array(this.netCap);
    this.netJ = new Int32Array(this.netCap);
    this.netP = 0;
    this.netN = 0;
    this.kf = null;
    this.kfStep = 0;
    this.pos = 0;
    this.reset();
  }

  Player.prototype.reset = function () {
    this.arr.set(this.run.init);
    this.aux.fill(0);
    this.settled.fill(0);
    this.bins.fill(0);
    this.marks.fill(-1);
    this.phases.fill(0);
    this.netN = 0; this.netP = 0;
    this.held = 0;
    this.cmp = 0; this.swaps = 0; this.writes = 0; this.reads = 0; this.mem = 0;
    this.pos = 0;
  };

  Player.prototype.touch = function (i) {
    this.heat[i] = 1;
    this.ring[this.ringP & 63] = this.arr[i];
    this.ringP++;
    this.hotN++;
  };
  Player.prototype.touchAux = function (k) { if (k < this.auxHeat.length) { this.auxHeat[k] = 1; } };

  Player.prototype.step1 = function (op, hot) {
    var c = op >>> 28, x = (op >>> 14) & 16383, y = op & 16383;
    var a = this.arr, ax = this.aux, t;
    switch (c) {
      case 0: this.cmp++; if (hot) { this.touch(x); this.touch(y); } break;
      case 1: this.cmp++; if (hot) { this.touch(x); } break;
      case 2: this.cmp++; if (hot) { this.touch(x); this.touchAux(y); } break;
      case 3: this.cmp++; if (hot) { this.touchAux(x); this.touchAux(y); } break;
      case 4: t = a[x]; a[x] = a[y]; a[y] = t; this.swaps++; this.writes += 2;
              if (hot) { this.touch(x); this.touch(y); } break;
      case 5: a[x] = a[y]; this.writes++; if (hot) { this.touch(x); this.touch(y); } break;
      case 6:
        if (y === 1) { this.held = ax[x]; if (hot) { this.touchAux(x); } }
        else if (y === 2) { t = a[x]; a[x] = this.held; this.held = t; this.writes++;
                            if (hot) { this.touch(x); } }
        else { this.held = a[x]; if (hot) { this.touch(x); } }
        break;
      case 7:
        if (y === 1) { ax[x] = this.held; this.writes++; if (hot) { this.touchAux(x); } }
        else { a[x] = this.held; this.writes++; if (hot) { this.touch(x); } }
        break;
      case 8: ax[x] = a[y]; this.writes++; if (hot) { this.touchAux(x); this.touch(y); } break;
      case 9: a[x] = ax[y]; this.writes++; if (hot) { this.touch(x); this.touchAux(y); } break;
      case 10: this.settled[x] = y; break;
      case 11: this.marks[x] = y === NONE ? -1 : y; break;
      case 12:
        this.phases[x] = y;
        if (x === P_MEM) { this.mem = y; }
        else if (x === P_BUCKETS) { this.bins.fill(0); }
        break;
      case 13: this.bins[x] = y; break;
      case 14:
        this.netI[this.netP] = x; this.netJ[this.netP] = y;
        this.netP = (this.netP + 1) % this.netCap;
        if (this.netN < this.netCap) { this.netN++; }
        break;
      case 15: this.reads++; if (hot) { this.touch(x); } break;
    }
  };

  Player.prototype.snap = function () {
    return {
      arr: Int32Array.from(this.arr),
      aux: Int32Array.from(this.aux),
      settled: Uint8Array.from(this.settled),
      bins: Int32Array.from(this.bins),
      marks: Int32Array.from(this.marks),
      phases: Int32Array.from(this.phases),
      held: this.held,
      c: [this.cmp, this.swaps, this.writes, this.reads, this.mem]
    };
  };
  Player.prototype.restore = function (f) {
    this.arr.set(f.arr); this.aux.set(f.aux); this.settled.set(f.settled);
    this.bins.set(f.bins); this.marks.set(f.marks); this.phases.set(f.phases);
    this.held = f.held;
    this.cmp = f.c[0]; this.swaps = f.c[1]; this.writes = f.c[2];
    this.reads = f.c[3]; this.mem = f.c[4];
    this.netN = 0; this.netP = 0;
  };

  Player.prototype.buildKeyframes = function () {
    if (this.kf) { return; }
    var total = this.run.len;
    /* A keyframe is nine bytes an element, so two hundred of them at twenty
       thousand elements would be thirty six megabytes of index for a twelve
       megabyte tape. The count follows the array instead: enough frames that
       a step backwards replays a few thousand operations, never so many that
       the index costs more than the run. */
    var budget = 24000000;
    var many = Math.max(8, Math.min(200, Math.floor(budget / (9 * this.n + 512))));
    var step = Math.max(2048, Math.ceil(total / many));
    var frames = [], buf = this.run.buf, i = 0;
    var save = this.pos;
    this.reset();
    frames.push(this.snap());
    while (i < total) {
      var to = Math.min(total, i + step);
      for (; i < to; i++) { this.step1(buf[i], false); }
      this.pos = i;
      frames.push(this.snap());
    }
    this.kf = frames;
    this.kfStep = step;
    this.pos = total;
    this.seek(save, false);
  };

  Player.prototype.seek = function (p, hot) {
    var total = this.run.len;
    p = p < 0 ? 0 : p > total ? total : p | 0;
    if (p < this.pos) {
      if (p === 0) { this.reset(); }
      else {
        this.buildKeyframes();
        var idx = Math.floor(p / this.kfStep);
        if (idx >= this.kf.length) { idx = this.kf.length - 1; }
        this.restore(this.kf[idx]);
        this.pos = idx * this.kfStep;
      }
      this.heat.fill(0);
      this.auxHeat.fill(0);
    }
    var buf = this.run.buf, i = this.pos;
    /* a jump of a million operations must not light the whole array, so only
       the last stretch before the playhead leaves any heat behind */
    var from = hot === false ? p : Math.max(i, p - 1400);
    this.hotN = 0;
    for (; i < p; i++) { this.step1(buf[i], i >= from); }
    this.pos = p;
  };

  Player.prototype.decay = function (f) {
    var h = this.heat, i;
    for (i = 0; i < h.length; i++) { if (h[i] > 0) { h[i] *= f; if (h[i] < 0.004) { h[i] = 0; } } }
    var g = this.auxHeat;
    for (i = 0; i < g.length; i++) { if (g[i] > 0) { g[i] *= f; if (g[i] < 0.004) { g[i] = 0; } } }
  };

  Player.prototype.samples = function (max) {
    var have = Math.min(64, this.hotN), out = [];
    if (!have) { return out; }
    var take = Math.min(max, have);
    for (var i = 0; i < take; i++) {
      var back = Math.round((i * (have - 1)) / Math.max(1, take - 1));
      out.push(this.ring[(this.ringP - have + back) & 63]);
    }
    return out;
  };

  Player.prototype.done = function () { return this.pos >= this.run.len; };


  /* Put a run back together on the page's side from the pieces the worker
     transferred, so a recorded run looks the same whoever produced it. */
  function assemble(parts, algo) {
    return {
      algo: algo, id: algo.id, n: parts.init.length,
      buf: parts.buf, len: parts.len, over: parts.over, auxLen: parts.auxLen,
      init: parts.init, final: parts.final,
      cmp: parts.cmp, swaps: parts.swaps, writes: parts.writes,
      reads: parts.reads, peak: parts.peak, ms: parts.ms,
      maxKey: parts.maxKey || 1, target: parts.target,
      problem: parts.problem || null, stable: parts.stable
    };
  }

  /* ---------- custom algorithms ----------
     A sort the reader wrote, against exactly the recorder the built in ones
     use. It is compiled with new Function, so it can do anything the page
     itself can, which is why the page runs it in a worker: an endless loop
     there is a terminated worker and a message rather than a dead tab. */
  function define(desc) {
    var body = desc.src;
    var fn = new Function("n", "R", '"use strict";\n' + body);
    var d = {
      id: desc.id, name: desc.name, group: "custom", custom: true, src: body,
      stable: null, space: "measured below", best: "?", avg: "?", worst: "?",
      view: desc.view || "bars",
      shows: "whatever you told it to show",
      note: desc.note || "Your own sort, recorded and counted the same way as every other one on this page.",
      predict: function (n) { return 24 * n * Math.max(1, log2(n)) + 64 * n; },
      run: function (r) { fn(r.n, r); }
    };
    BY_ID[d.id] = d;
    return d;
  }
  function forget(id) { if (BY_ID[id] && BY_ID[id].custom) { delete BY_ID[id]; } }

  /* The biggest array this algorithm can be asked for before the tape stops
     being something a browser should be holding. Bubble sort at four
     thousand is thirty million operations; merge sort at forty thousand is
     six. One control, two very different ceilings, and the page says which
     one it hit rather than silently clamping. */
  function sizeFor(id, n, budget) {
    var a = BY_ID[id];
    n = Math.max(2, Math.min(MAX_N, n | 0));
    if (!a) { return n; }
    budget = budget || 9000000;
    if (a.predict) {
      var lo = 2, hi = n;
      if (a.predict(n) > budget) {
        while (lo < hi) {
          var mid = (lo + hi + 1) >> 1;
          if (a.predict(mid) <= budget) { lo = mid; } else { hi = mid - 1; }
        }
        n = lo;
      }
    }
    return fitSize(id, n);
  }

  /* Is it stable? For the built in ones that is a declared fact. For one
     somebody just wrote it is a question, and the comparator indirection
     means it can simply be asked: pack a serial number into the low bits of
     every value, compare only the top bits, and see whether equal keys came
     out in the order they went in. */
  function probeStable(algoId, seed) {
    var m = 96, i, keys = [], vals = [];
    var rnd = rng(seed || 7);
    for (i = 0; i < m; i++) { keys.push(1 + ((rnd() * 8) | 0)); }
    var n = fitSize(algoId, m);
    for (i = 0; i < n; i++) { vals.push((keys[i] << 12) | i); }
    var key = function (v) { return v >>> 12; };
    var r;
    try { r = record(vals, algoId, { seed: seed || 7, key: key, limit: 4000000 }); }
    catch (e) { return null; }
    for (i = 1; i < n; i++) {
      if (key(r.final[i]) < key(r.final[i - 1])) { return null; }
      if (key(r.final[i]) === key(r.final[i - 1]) && (r.final[i] & 4095) < (r.final[i - 1] & 4095)) { return false; }
    }
    return true;
  }

  /* Did it work? Sorted, and still holding the same values it was given. */
  function checkRun(run) {
    var n = run.n, i;
    for (i = 1; i < n; i++) { if (run.final[i] < run.final[i - 1]) { return "it did not come out sorted"; } }
    var a = Int32Array.from(run.init).sort(), b = Int32Array.from(run.final).sort();
    for (i = 0; i < n; i++) { if (a[i] !== b[i]) { return "it lost or duplicated a value"; } }
    return null;
  }

  /* ---------- the worker side ----------
     sortlab.js is its own worker. The page makes a Blob whose whole body is
     an importScripts of this file, so there is one copy of the engine and
     one file to keep in step. */
  function serveWorker(scope) {
    scope.onmessage = function (e) {
      var m = e.data, out = { id: m.id, ok: false };
      try {
        var algoId = m.algo;
        if (m.src != null) { algoId = "custom:" + m.name; define({ id: algoId, name: m.name, src: m.src }); }
        var run = record(m.values, algoId, { seed: m.seed, limit: m.limit || 0 });
        out.ok = true;
        out.buf = run.buf ? run.buf.subarray(0, run.len) : new Uint32Array(0);
        out.len = run.len; out.over = run.over; out.auxLen = run.auxLen;
        out.init = run.init; out.final = run.final; out.target = run.target;
        out.cmp = run.cmp; out.swaps = run.swaps; out.writes = run.writes;
        out.reads = run.reads; out.peak = run.peak; out.ms = run.ms; out.maxKey = run.maxKey;
        if (m.src != null) {
          out.problem = checkRun(run);
          out.stable = out.problem ? null : probeStable(algoId, m.seed);
        }
        var buf = new Uint32Array(out.buf.length);
        buf.set(out.buf); out.buf = buf;
        scope.postMessage(out, [out.buf.buffer, out.init.buffer, out.final.buffer, out.target.buffer]);
        return;
      } catch (err) {
        out.error = String(err && err.message ? err.message : err);
      }
      scope.postMessage(out);
    };
  }
  if (typeof importScripts === "function" && typeof document === "undefined") { serveWorker(SORTLAB_HOST); }

  return {
    ALGOS: ALGOS, GROUPS: GROUPS, VIEWS: VIEWS, DISTS: DISTS,
    byId: function (id) { return BY_ID[id]; },
    makeArray: makeArray, fitSize: fitSize, sizeFor: sizeFor, record: record,
    define: define, forget: forget, probeStable: probeStable, check: checkRun,
    assemble: assemble,
    player: function (run) { return new Player(run); },
    MARKS: { PIVOT: M_PIVOT, LO: M_LO, HI: M_HI, MID: M_MID, HEAP: M_HEAP,
             P2: M_P2, SORTED: M_SORTED, CUR: M_CUR },
    PHASES: { RUN: P_RUN, GAP: P_GAP, DIGIT: P_DIGIT, BUCKETS: P_BUCKETS,
              MODE: P_MODE, LAYER: P_LAYER, PASS: P_PASS, DEPTH: P_DEPTH, MEM: P_MEM },
    NB: NB, MAX_OPS: MAX_OPS, MAX_N: MAX_N
  };
})();
