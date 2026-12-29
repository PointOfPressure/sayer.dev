/* The radio's bytebeat station, as one AudioWorklet processor.

   A bytebeat is one expression over a sample counter. Run it at eight
   kilohertz, take the low byte, and the arithmetic itself is the music: the
   carries and the shifts make bars, the periods of the shift terms make
   sections, and because the counter is a thirty two bit number at eight
   kilohertz the whole thing takes six days to come back round. Nothing is
   stored and nothing is fetched, so the station costs no bytes at all.

   Six expressions, each running for four minutes and crossfading into the
   next over four seconds. Both voices run through the fade rather than one
   being restarted, so the join is a join and not a cut. The counters never
   reset, so tuning back to this station an hour later does not land on the
   same bar.

   The expressions are written out as functions rather than compiled from
   strings: an AudioWorklet has no need of eval, and the page shows the text
   beside the name, which is the only reason the source is carried at all.

   What comes out of an eight kilohertz square-edged byte stream is loud,
   aliased and sitting on a DC step. Three things fix that and nothing else
   is done to it: the counter is stepped at the real rate so no resampler is
   needed, a one pole high pass at 20 Hz takes the step out, and a one pole
   low pass at 4 kHz takes the worst of the fold-back off the top. The level
   is trimmed to sit near the rest of the dial rather than eight decibels
   over it. */
(function () {
  "use strict";

  var RATE = 8000;          /* the sample rate a bytebeat is written for */
  var HOLD = 240;           /* seconds on one expression */
  var FADE = 4;             /* seconds of crossfade between two of them */

  /* Each entry is the expression and its source. These are the well known
     ones, from the 2011 bytebeat threads onwards; they are arithmetic, not
     recordings, and there is nothing in them to license. */
  var TUNES = [
    { src: "t*(((t>>12)|(t>>8))&(63&(t>>4)))",
      fn: function (t) { return t * (((t >> 12) | (t >> 8)) & (63 & (t >> 4))); } },
    { src: "t*((t>>9|t>>13)&25&t>>6)",
      fn: function (t) { return t * ((t >> 9 | t >> 13) & 25 & t >> 6); } },
    { src: "(t*(t>>5|t>>8))>>(t>>16&1)",
      fn: function (t) { return (t * (t >> 5 | t >> 8)) >> (t >> 16 & 1); } },
    { src: "t*5&(t>>7)|t*3&(t*4>>10)",
      fn: function (t) { return t * 5 & (t >> 7) | t * 3 & (t * 4 >> 10); } },
    { src: "(t>>7|t|t>>6)*10+4*(t&t>>13|t>>6)",
      fn: function (t) { return (t >> 7 | t | t >> 6) * 10 + 4 * (t & t >> 13 | t >> 6); } },
    { src: "(t>>6|t|t>>(t>>16))*10+((t>>11)&7)",
      fn: function (t) { return (t >> 6 | t | t >> (t >> 16)) * 10 + ((t >> 11) & 7); } }
  ];

  function Voice(i, t0) { this.i = i; this.t = t0 >>> 0; this.acc = 0; }
  Voice.prototype.next = function (step) {
    /* the counter advances by the ratio of the two rates, so the same
       expression sounds the same on a 44100 machine and a 48000 one */
    this.acc += step;
    while (this.acc >= 1) { this.acc -= 1; this.t = (this.t + 1) >>> 0; }
    return ((TUNES[this.i].fn(this.t) & 255) - 128) / 128;
  };

  function Byte(opts) {
    var o = (opts && opts.processorOptions) || {};
    this.fs = (typeof sampleRate === "number" ? sampleRate : 48000);
    this.step = RATE / this.fs;
    /* where on the six a listener lands first is theirs, not everyone's */
    var seed = (o.seed >>> 0) || 1;
    this.a = new Voice(seed % TUNES.length, (seed * 2654435761) >>> 0);
    this.b = null;
    this.held = 0;
    this.fade = -1;
    this.hp1 = 0; this.hpY = 0; this.lp = 0;
    this.hpK = Math.exp(-2 * Math.PI * 20 / this.fs);
    this.lpK = Math.exp(-2 * Math.PI * 4000 / this.fs);
    this.gain = Math.pow(10, -13 / 20);
    this.running = true;
    this.said = -1;
  }

  Byte.prototype.handle = function (m) {
    if (m && m.t === "stop") { this.running = false; }
  };

  Byte.prototype.render = function (L, R, n) {
    var i, x, hold = this.held, fs = this.fs;
    for (i = 0; i < n; i++) {
      x = this.a.next(this.step);
      if (this.b) {
        var k = this.fade / (FADE * fs);
        if (k >= 1) { this.a = this.b; this.b = null; this.fade = -1; x = this.a.next(0); }
        else {
          /* equal power, so the middle of the join is not a dip */
          var y = this.b.next(this.step);
          x = x * Math.cos(k * Math.PI / 2) + y * Math.sin(k * Math.PI / 2);
          this.fade++;
        }
      }
      /* one pole high pass: the byte stream sits on a step, and a step is a
         thump in anything with a woofer */
      this.hpY = this.hpK * (this.hpY + x - this.hp1);
      this.hp1 = x;
      this.lp += (this.hpY - this.lp) * (1 - this.lpK);
      var v = this.lp * this.gain;
      v = v < -1 ? -1 : v > 1 ? 1 : v;
      L[i] = v; R[i] = v;
      hold++;
    }
    this.held = hold;
    if (!this.b && this.held > HOLD * fs) {
      this.held = 0;
      this.b = new Voice((this.a.i + 1) % TUNES.length, this.a.t);
      this.fade = 0;
    }
  };

  Byte.prototype.process = function (inputs, outputs) {
    var out = outputs[0];
    if (!out || !out.length) { return this.running; }
    var L = out[0], R = out.length > 1 ? out[1] : out[0];
    this.render(L, R, L.length);
    var shown = this.b ? this.b.i : this.a.i;
    if (shown !== this.said) {
      this.said = shown;
      this.port.postMessage({ t: "tune", i: shown, src: TUNES[shown].src });
    }
    return this.running;
  };

  if (typeof globalThis !== "undefined") { globalThis.ByteBeat = { TUNES: TUNES, Byte: Byte }; }

  if (typeof registerProcessor === "function") {
    var P = class extends AudioWorkletProcessor {
      constructor(opts) {
        super();
        Byte.call(this, opts);
        var self = this;
        this.port.onmessage = function (e) { self.handle(e.data); };
      }
    };
    P.prototype.handle = Byte.prototype.handle;
    P.prototype.render = Byte.prototype.render;
    P.prototype.process = Byte.prototype.process;
    registerProcessor("sayer-bytebeat", P);
  }
})();
