/* Effects baked into the audio, for a phone.

   An iPhone plays the mix's HLS itself, and WebKit hands a Web Audio graph
   silence for an element doing that; the graph would also be suspended the
   moment the screen locked. So on a phone the effects are not applied live.
   This file fetches the same ten-second AAC segments, decodes them
   (WebCodecs), runs them through the same chain the desktop page builds
   live (bass shelf, low-pass, reverb send, swung panner, limiter) in an
   OfflineAudioContext, encodes the result again (WebCodecs, AAC where the
   phone has it, Opus otherwise) and appends it to a ManagedMediaSource on
   the page's own <audio> element. The element plays it the way it plays the
   stream, so it is still the hardware's audio and the lock screen's.

   Joins: every batch is rendered with five seconds of the audio before it,
   so the reverb tail, the filters and the limiter are already where they
   would be in one long render, and the encoder is one encoder across
   batches, so its frames run on through every join. A new encoder starts
   only on a jump or when the effects change.

   Speed and pitch stay the element's own, as everywhere else.

   Loaded by /breakcore/ and /personal/ only on a device that needs it. */
(function(){
'use strict';
var MS = window.ManagedMediaSource || window.MediaSource;
var MANAGED = !!window.ManagedMediaSource;

var PRE = 5;              // seconds of context rendered and thrown away before each batch
var FIRST = 4;            // the first batch after a jump: small, so the sound comes back fast
var SECOND = 10;          // the one after that
var BATCH = 30;           // every batch after those
var AHEAD = 180;          // seconds kept ready while the page is on screen
var AHEAD_HIDDEN = 900;   // and while it is not (screen locked): as much as is cheap
var BEHIND = 30;          // seconds kept behind the playhead
var BITRATE = 192000;
var XF = 1024;            // samples each batch renders past its end, to cross-fade into the next

/* ---------- boxes ---------- */
function bytes(a){ return a instanceof Uint8Array ? a : new Uint8Array(a); }
function u32(n){ return [n>>>24&255, n>>>16&255, n>>>8&255, n&255]; }
function u16(n){ return [n>>>8&255, n&255]; }
function u64(n){ var hi=Math.floor(n/4294967296); return u32(hi).concat(u32(n>>>0)); }
function ascii(s){ var o=[]; for(var i=0;i<s.length;i++) o.push(s.charCodeAt(i)); return o; }
function cat(list){
  var n=0, i; for(i=0;i<list.length;i++) n+=list[i].length;
  var o=new Uint8Array(n), at=0;
  for(i=0;i<list.length;i++){ o.set(list[i], at); at+=list[i].length; }
  return o;
}
function box(type){
  var parts=[]; for(var i=1;i<arguments.length;i++) parts.push(bytes(arguments[i]));
  var body=cat(parts), o=new Uint8Array(8+body.length);
  o.set(u32(o.length)); o.set(ascii(type), 4); o.set(body, 8);
  return o;
}
function full(type, ver, flags){
  var rest=[].slice.call(arguments, 3);
  return box.apply(null, [type, [ver, flags>>>16&255, flags>>>8&255, flags&255]].concat(rest));
}
var MATRIX=[].concat(u32(0x10000),u32(0),u32(0),u32(0),u32(0x10000),u32(0),u32(0),u32(0),u32(0x40000000));
function zeros(n){ return new Array(n).fill(0); }

function esds(asc){
  var dsi=[5, asc.length].concat([].slice.call(asc));
  var dcd=[4, 13+dsi.length, 0x40, 0x15, 0,0,0].concat(u32(BITRATE), u32(BITRATE), dsi);
  var es=[3, 3+dcd.length+3].concat(u16(1), [0], dcd, [6,1,2]);
  return full('esds', 0, 0, es);
}
function dOps(head, ch, rate){
  /* the encoder's OpusHead is little-endian; dOps is the same fields, big-endian */
  var pre=312, gain=0;
  if(head && head.length>=19 && String.fromCharCode.apply(null, head.subarray(0,8))==='OpusHead'){
    pre=head[10]|head[11]<<8; gain=head[16]|head[17]<<8;
  }
  return box('dOps', [0, ch].concat(u16(pre), u32(rate), u16(gain), [0]));
}
function initSegment(codec, rate, ch, desc){
  var entry = codec==='opus'
    ? box('Opus', zeros(6), u16(1), zeros(8), u16(ch), u16(16), zeros(4), u32(48000*65536 >>> 0), dOps(desc, ch, rate))
    : box('mp4a', zeros(6), u16(1), zeros(8), u16(ch), u16(16), zeros(4), u32(rate*65536 >>> 0), esds(desc));
  var stbl=box('stbl', full('stsd',0,0,u32(1),entry), full('stts',0,0,u32(0)),
    full('stsc',0,0,u32(0)), full('stsz',0,0,u32(0),u32(0)), full('stco',0,0,u32(0)));
  var minf=box('minf', full('smhd',0,0,[0,0,0,0]),
    box('dinf', full('dref',0,0,u32(1), full('url ',0,1))), stbl);
  var mdia=box('mdia', full('mdhd',0,0,u32(0),u32(0),u32(rate),u32(0),[0x55,0xc4,0,0]),
    full('hdlr',0,0,u32(0),ascii('soun'),zeros(12),ascii('SoundHandler'),[0]), minf);
  var trak=box('trak', full('tkhd',0,3,u32(0),u32(0),u32(1),u32(0),u32(0),zeros(8),u16(0),u16(0),u16(0x100),u16(0),MATRIX,u32(0),u32(0)), mdia);
  var mvhd=full('mvhd',0,0,u32(0),u32(0),u32(1000),u32(0),u32(0x10000),u16(0x100),zeros(10),MATRIX,zeros(24),u32(2));
  var mvex=box('mvex', full('trex',0,0,u32(1),u32(1),u32(0),u32(0),u32(0)));
  return cat([box('ftyp', ascii('isom'), u32(0), ascii('isomiso6mp41')), box('moov', mvhd, trak, mvex)]);
}
var seqNo=0;
function fragment(start, frames){
  var n=frames.length, trun=[].concat(u32(n), u32(0)), i;
  for(i=0;i<n;i++) trun=trun.concat(u32(frames[i].dur), u32(frames[i].data.length));
  var traf=function(off){
    var t=trun.slice(); t.splice(4, 4, u32(off)[0], u32(off)[1], u32(off)[2], u32(off)[3]);
    return box('traf', full('tfhd',0,0x020000,u32(1)), full('tfdt',1,0,u64(start)), full('trun',0,0x301,t));
  };
  var moof=box('moof', full('mfhd',0,0,u32(++seqNo)), traf(0));
  moof=box('moof', full('mfhd',0,0,u32(seqNo)), traf(moof.length+8));
  var data=cat(frames.map(function(f){ return f.data; }));
  return cat([moof, box('mdat', data)]);
}

/* ---------- reading the stream ---------- */
function rd32(d,o){ return (d[o]<<24|d[o+1]<<16|d[o+2]<<8|d[o+3])>>>0; }
function kids(d, o, e, fn){
  while(o+8<=e){ var sz=rd32(d,o), t=String.fromCharCode(d[o+4],d[o+5],d[o+6],d[o+7]);
    if(sz<8) break; fn(t, o, o+sz); o+=sz; }
}
function find(d, o, e, path){
  var hit=null;
  kids(d, o, e, function(t, a, b){
    if(hit || t!==path[0]) return;
    hit = path.length===1 ? [a, b] : find(d, a+8, b, path.slice(1));
  });
  return hit;
}
function parseInit(d){
  var rate=44100, ch=2, asc=null, dur=1024;
  var mdhd=find(d,0,d.length,['moov','trak','mdia','mdhd']);
  if(mdhd) rate=rd32(d, mdhd[0]+8+4+(d[mdhd[0]+8]===1?16:8));
  var stsd=find(d,0,d.length,['moov','trak','mdia','minf','stbl','stsd']);
  if(stsd){
    var e=stsd[0]+16;                       // the first sample entry
    ch=(d[e+24]<<8)|d[e+25];
    /* the AudioSpecificConfig is the payload of the esds' tag 5 */
    var es=find(d, e+36, stsd[1], ['esds']);
    if(es) asc=descriptor(d, es[0]+12, es[1], 5);
  }
  var trex=find(d,0,d.length,['moov','mvex','trex']);
  if(trex) dur=rd32(d, trex[0]+20) || 1024;
  return { rate: rate, ch: ch||2, asc: asc, dur: dur };
}
function descriptor(d, o, e, want){
  while(o<e){
    var tag=d[o++], len=0, b;
    do { b=d[o++]; len=(len<<7)|(b&127); } while(b&128);
    if(tag===want) return d.slice(o, o+len);
    if(tag===3){ o+=3; continue; }          // ES_ID and flags, then its children
    if(tag===4){ o+=13; continue; }         // the decoder config's fixed part, then its children
    o+=len;
  }
  return null;
}
function parseSegment(d, defDur){
  var out=[];
  kids(d, 0, d.length, function(t, mo, me){
    if(t!=='moof') return;
    var tf=find(d, mo+8, me, ['traf']); if(!tf) return;
    var base=mo, dDur=defDur, dSize=0, start=0;
    kids(d, tf[0]+8, tf[1], function(t2, a){
      var fl=rd32(d, a+8)&0xffffff, p=a+16;
      if(t2==='tfhd'){
        if(fl&1){ base=rd32(d,p)*4294967296+rd32(d,p+4); p+=8; }
        if(fl&2) p+=4;
        if(fl&8){ dDur=rd32(d,p); p+=4; }
        if(fl&0x10){ dSize=rd32(d,p); p+=4; }
      } else if(t2==='tfdt'){
        start = d[a+8]===1 ? rd32(d,a+12)*4294967296+rd32(d,a+16) : rd32(d,a+12);
      }
    });
    kids(d, tf[0]+8, tf[1], function(t2, a){
      if(t2!=='trun') return;
      var fl=rd32(d, a+8)&0xffffff, n=rd32(d, a+12), p=a+16, off=0;
      if(fl&1){ off=rd32(d,p)|0; p+=4; }
      if(fl&4) p+=4;
      var at=base+off, ts=start;
      for(var i=0;i<n;i++){
        var du=dDur, sz=dSize;
        if(fl&0x100){ du=rd32(d,p); p+=4; }
        if(fl&0x200){ sz=rd32(d,p); p+=4; }
        if(fl&0x400) p+=4;
        if(fl&0x800) p+=4;
        out.push({ ts: ts, dur: du, data: d.subarray(at, at+sz) });
        at+=sz; ts+=du;
      }
      start=ts;
    });
  });
  return out;
}

/* ---------- the effects, as the desktop page builds them ---------- */
var IR={};
function impulse(ctx, secs, decay){
  /* seeded, so every batch hears the same room; Math.random() would give
     each batch a different one and the tails would not meet */
  var rate=ctx.sampleRate, key=rate+':'+secs+':'+decay;
  var len=Math.floor(rate*secs), pre=Math.floor(rate*0.025), b=ctx.createBuffer(2, len, rate);
  if(!IR[key]){
    var s=0x9e3779b9>>>0, chans=[];
    for(var c=0;c<2;c++){
      var d=new Float32Array(len);
      for(var i=pre;i<len;i++){
        s^=s<<13; s>>>=0; s^=s>>>17; s^=s<<5; s>>>=0;
        d[i]=(s/4294967296*2-1)*Math.pow(1-(i-pre)/(len-pre), decay);
      }
      chans.push(d);
    }
    IR[key]=chans;
  }
  for(var k=0;k<2;k++) b.getChannelData(k).set(IR[key][k]);
  return b;
}
function chain(ctx, fx, tStart, secs){
  var bass=ctx.createBiquadFilter(); bass.type='lowshelf'; bass.frequency.value=110; bass.gain.value=fx.bass*14;
  var lp=ctx.createBiquadFilter(); lp.type='lowpass'; lp.Q.value=0.6;
  lp.frequency.value=Math.min(22000, ctx.sampleRate/2-50)*Math.pow(380/22000, fx.muffle);
  var dry=ctx.createGain(), sum=ctx.createGain(), out=sum;
  dry.gain.value=1-fx.reverb*0.4;
  bass.connect(lp); lp.connect(dry); dry.connect(sum);
  if(fx.reverb>0){
    var wet=ctx.createGain(), conv=ctx.createConvolver();
    conv.buffer=impulse(ctx, 3.4, 2.8); wet.gain.value=fx.reverb*1.1;
    lp.connect(conv); conv.connect(wet); wet.connect(sum);
  }
  if(fx.pan>0 && ctx.createStereoPanner){
    /* the 8D swing is a 0.12 Hz sine; written out against the mix's own
       clock, so a batch picks it up exactly where the last one left it */
    var pan=ctx.createStereoPanner(), steps=Math.max(2, Math.ceil(secs*40)), curve=new Float32Array(steps);
    for(var i=0;i<steps;i++) curve[i]=fx.pan*Math.sin(2*Math.PI*0.12*(tStart+i*secs/(steps-1)));
    pan.pan.value=curve[0];
    pan.pan.setValueCurveAtTime(curve, 0, secs);
    sum.connect(pan); out=pan;
  }
  var lim=ctx.createDynamicsCompressor();
  lim.threshold.value=-1; lim.knee.value=0; lim.ratio.value=20;
  lim.attack.value=0.002; lim.release.value=0.2;
  out.connect(lim); lim.connect(ctx.destination);
  return bass;
}

/* ---------- what this device can do ---------- */
var probed=null;
function probe(){
  if(probed) return probed;
  probed=(function(){
    if(!MS || !window.AudioEncoder || !window.AudioDecoder || !window.OfflineAudioContext || !window.AudioData)
      return Promise.resolve(null);
    return AudioDecoder.isConfigSupported({ codec:'mp4a.40.2', sampleRate:44100, numberOfChannels:2 }).then(function(r){
      if(!r.supported) return null;
      var ways=[['mp4a.40.2',44100,'audio/mp4; codecs="mp4a.40.2"'],['opus',48000,'audio/mp4; codecs="opus"']];
      if(window.BCBakeForce) ways=ways.filter(function(w){ return w[0]===window.BCBakeForce; });
      function next(i){
        if(i>=ways.length) return null;
        var w=ways[i];
        if(!MS.isTypeSupported(w[2])) return next(i+1);
        var cfg={ codec:w[0], sampleRate:w[1], numberOfChannels:2, bitrate:BITRATE };
        return AudioEncoder.isConfigSupported(cfg).then(function(r){
          return r.supported ? { codec:w[0], rate:w[1], mime:w[2] } : next(i+1);
        }, function(){ return next(i+1); });
      }
      return next(0);
    }).catch(function(){ return null; });
  })();
  return probed;
}

/* ---------- one baked deck ---------- */
function Baker(o){
  this.el=o.el; this.url=o.src; this.total=o.total; this.fx=Object.assign({}, o.fx);
  this.onfail=o.onfail||function(){}; this.way=o.way;
  this.gen=0; this.g=null; this.busy=false; this.dead=false;
  this.ops=[]; this.opBusy=false; this.segs=null; this.cache={};
  var self=this;
  this.tick=function(){ self.pump(); };
  this.onSeek=function(){ self.seeking(); };
}
Baker.prototype.start=function(t){
  var self=this, el=this.el;
  this.prevRemote=el.disableRemotePlayback;
  /* ManagedMediaSource will not open on an element AirPlay could take */
  try{ el.disableRemotePlayback=true; }catch(e){}
  var ms=new MS(); this.ms=ms;
  return Promise.all([
    this.index(),
    new Promise(function(res){
      ms.addEventListener('sourceopen', res, { once:true });
      if(MANAGED && 'srcObject' in el){ try{ el.srcObject=ms; } catch(e){ self.objUrl=URL.createObjectURL(ms); el.src=self.objUrl; } }
      else { self.objUrl=URL.createObjectURL(ms); el.src=self.objUrl; }
    })
  ]).then(function(){
    if(self.dead) return;
    ms.duration=self.total;
    var sb=ms.addSourceBuffer(self.way.mime); self.sb=sb;
    sb.addEventListener('updateend', function(){ self.opBusy=false; self.runOps(); });
    sb.addEventListener('error', function(){ self.fail(new Error('source buffer error')); });
    if(MANAGED) sb.addEventListener('bufferedchange', function(){ self.evicted(); });
    self.onErr=function(){ self.fail(new Error('media error '+(el.error && el.error.code))); };
    el.addEventListener('error', self.onErr);
    el.addEventListener('timeupdate', self.tick);
    el.addEventListener('seeking', self.onSeek);
    document.addEventListener('visibilitychange', self.tick);
    /* with the screen locked a phone may hold back timeupdate; this does not wait for it */
    self.beat=setInterval(self.tick, 5000);
    if(MANAGED) ms.addEventListener('startstreaming', self.tick);
    el.addEventListener('loadedmetadata', function(){ try{ if(Math.abs(el.currentTime-t)>0.3) el.currentTime=t; }catch(e){} }, { once:true });
    self.restart(t, true);
  }).catch(function(e){ self.fail(e); });
};
Baker.prototype.index=function(){
  var self=this;
  return fetch(this.url).then(function(r){ if(!r.ok) throw new Error('playlist '+r.status); return r.text(); }).then(function(txt){
    var base=self.url.replace(/[^/]*$/, ''), segs=[], at=0, dur=0, init=null;
    txt.split(/\r?\n/).forEach(function(l){
      var m=/^#EXT-X-MAP:.*URI="([^"]+)"/.exec(l);
      if(m){ init=base+m[1]; return; }
      m=/^#EXTINF:([\d.]+)/.exec(l);
      if(m){ dur=+m[1]; return; }
      if(l && l[0]!=='#'){ segs.push({ url: base+l, t: at, d: dur }); at+=dur; }
    });
    if(!init || !segs.length) throw new Error('no segments');
    self.segs=segs;
    return fetch(init).then(function(r){ return r.arrayBuffer(); }).then(function(b){
      self.src=parseInit(new Uint8Array(b));
      if(!self.src.asc) throw new Error('no AudioSpecificConfig');
      self.src.codec='mp4a.40.'+(self.src.asc[0]>>3);
    });
  });
};
Baker.prototype.segAt=function(t){
  var s=this.segs, lo=0, hi=s.length-1;
  while(lo<hi){ var mid=(lo+hi+1)>>1; if(s[mid].t<=t) lo=mid; else hi=mid-1; }
  return lo;
};
Baker.prototype.seg=function(k){
  var c=this.cache;
  if(!c[k]) c[k]=fetch(this.segs[k].url).then(function(r){
    if(!r.ok) throw new Error('segment '+r.status); return r.arrayBuffer(); })
    .then(function(b){ return new Uint8Array(b); });
  /* a batch reuses the segment before it for context, and nothing older */
  var keys=Object.keys(c);
  if(keys.length>6) keys.map(Number).sort(function(a,b){ return a-b; }).slice(0, keys.length-6)
    .forEach(function(x){ if(x!==k) delete c[x]; });
  return c[k].catch(function(e){ delete c[k]; throw e; });
};

/* The source, decoded by one decoder for as long as a run lasts. The mix's
   AAC uses noise substitution, which a decoder fills from its own random
   generator, so two decoders never agree sample for sample: a batch decoded
   afresh would switch noise at every join. One decoder, fed segment after
   segment, gives the same audio a continuous play would. It keeps a few
   seconds behind what it has been asked for, as the next batch's context. */
Baker.prototype.feeder=function(t){
  var src=this.src, k=this.segAt(t);
  if(k>0 && t-this.segs[k].t<0.2) k--;          // a fresh decoder's first frame is not to be trusted
  var f={ k:k, pieces:[], front:-1, fedEnd:-1, err:null, wake:null };
  f.dec=new AudioDecoder({
    output: function(ad){
      try{
        var n=ad.numberOfFrames, L=new Float32Array(n), R=new Float32Array(n);
        place(ad, 0, n, L, R);
        var at=Math.round(ad.timestamp*src.rate/1e6);
        f.pieces.push({ at:at, n:n, L:L, R:R });
        f.front=Math.max(f.front, at+n);
      }catch(e){ f.err=e; }
      ad.close();
      if(f.wake) f.wake();
    },
    error: function(e){ f.err=e; if(f.wake) f.wake(); }
  });
  f.dec.configure({ codec: src.codec, sampleRate: src.rate, numberOfChannels: src.ch, description: src.asc });
  return f;
};
/* decoded up to source sample `upto`, then [a, upto) as two planar arrays */
Baker.prototype.decoded=function(f, a, upto){
  var self=this, src=this.src, idle=0;
  function feed(){
    var k=f.k++;
    return self.seg(k).then(function(d){
      if(f.dead) throw new Error('stopped');
      parseSegment(d, src.dur).forEach(function(fr){
        f.dec.decode(new EncodedAudioChunk({ type:'key', timestamp: Math.round(fr.ts*1e6/src.rate),
          duration: Math.round(fr.dur*1e6/src.rate), data: fr.data }));
        f.fedEnd=fr.ts+fr.dur;
      });
    });
  }
  function loop(){
    if(f.err) throw f.err;
    if(f.dead) throw new Error('stopped');
    if(f.front>=upto) return;
    var more=f.k<self.segs.length;
    /* a decoder may hold a frame or two back until it sees the next one */
    if(more && (f.fedEnd<upto+4096 || idle>1)){ idle=0; return feed().then(loop); }
    if(!more && f.dec.decodeQueueSize===0 && idle>1){
      return f.dec.flush().then(function(){ f.front=Math.max(f.front, upto); }).then(loop);
    }
    var was=f.front;
    return new Promise(function(res){ f.wake=res; setTimeout(res, 300); })
      .then(function(){ f.wake=null; idle = f.front===was ? idle+1 : 0; }).then(loop);
  }
  return Promise.resolve().then(loop).then(function(){
    var len=upto-a, L=new Float32Array(len), R=new Float32Array(len);
    f.pieces.forEach(function(p){
      var s0=Math.max(a, p.at), s1=Math.min(upto, p.at+p.n);
      if(s1<=s0) return;
      L.set(p.L.subarray(s0-p.at, s1-p.at), s0-a);
      R.set(p.R.subarray(s0-p.at, s1-p.at), s0-a);
    });
    return { L:L, R:R };
  });
};
Baker.prototype.forget=function(f, before){
  f.pieces=f.pieces.filter(function(p){ return p.at+p.n>before; });
};
function place(ad, at, n, L, R){
  var ch=ad.numberOfChannels, tmp=new Float32Array(ad.numberOfFrames);
  try{
    ad.copyTo(tmp, { planeIndex:0, format:'f32-planar' }); L.set(tmp.subarray(0, n), at);
    if(ch>1) ad.copyTo(tmp, { planeIndex:1, format:'f32-planar' });
    R.set(tmp.subarray(0, n), at);          // a mono source plays in both ears
    return;
  }catch(e){ /* the decoder's own layout, read by hand below */ }
  var f=ad.format, i, c;
  if(/planar/.test(f)){
    for(c=0;c<Math.min(ch,2);c++){
      var size=ad.allocationSize({ planeIndex:c }), buf=new ArrayBuffer(size);
      ad.copyTo(buf, { planeIndex:c });
      var v=/^f32/.test(f) ? new Float32Array(buf) : /^s16/.test(f) ? new Int16Array(buf) : /^s32/.test(f) ? new Int32Array(buf) : new Uint8Array(buf);
      var dst=c===0?L:R, sc=/^f32/.test(f)?1:/^s16/.test(f)?1/32768:/^s32/.test(f)?1/2147483648:1/128;
      for(i=0;i<n;i++) dst[at+i]=/^u8/.test(f) ? (v[i]-128)*sc : v[i]*sc;
    }
    if(ch===1) R.set(L.subarray(at, at+n), at);
    return;
  }
  var all=new ArrayBuffer(ad.allocationSize({ planeIndex:0 })); ad.copyTo(all, { planeIndex:0 });
  var w=/^f32/.test(f) ? new Float32Array(all) : /^s16/.test(f) ? new Int16Array(all) : new Int32Array(all);
  var s=/^f32/.test(f)?1:/^s16/.test(f)?1/32768:1/2147483648;
  for(i=0;i<n;i++){ L[at+i]=w[i*ch]*s; R[at+i]=w[i*ch+(ch>1?1:0)]*s; }
}

/* render [n0, n1) at the output rate, with PRE seconds of context before it */
Baker.prototype.render=function(n0, n1, g){
  var self=this, R=this.way.rate, SR=this.src.rate, fx=Object.assign({}, this.fx);
  var nx=Math.min(n1+XF, Math.round(this.total*R));
  var t0=n0/R, tA=Math.max(0, t0-PRE), t1=nx/R;
  if(!g.feed) g.feed=this.feeder(tA);
  var f=g.feed;
  var a=Math.max(0, Math.floor(tA*SR)-1), b=Math.min(Math.ceil(t1*SR)+64, Math.round(this.total*SR));
  return this.decoded(f, a, b).then(function(d){
    /* the next batch starts at n1 and wants PRE seconds before it */
    self.forget(f, Math.floor((n1/R-PRE)*SR)-4096);
    var nA=Math.round(tA*R), len=nx-nA;
    var ctx=new OfflineAudioContext(2, len, R);
    var buf=ctx.createBuffer(2, d.L.length, SR);
    buf.getChannelData(0).set(d.L); buf.getChannelData(1).set(d.R);
    var node=ctx.createBufferSource(); node.buffer=buf;
    node.connect(chain(ctx, fx, nA/R, len/R));
    node.start(0, (nA/R*SR-a)/SR);
    return ctx.startRendering();
  }).then(function(out){
    var skip=n0-Math.round(tA*R), n=n1-n0, x=nx-n1, L=out.getChannelData(0), Rt=out.getChannelData(1);
    var pcm=[L.slice(skip, skip+n), Rt.slice(skip, skip+n)];
    /* the last batch rendered a little past where this one starts: fade from
       it, so two renders of the same audio meet without a step even where
       they differ in the last bits (WebKit's convolver does, slightly) */
    if(g.tail && g.tailAt===n0){
      var m=Math.min(g.tail[0].length, n);
      for(var i=0;i<m;i++){ var w=(i+0.5)/m;
        pcm[0][i]=pcm[0][i]*w+g.tail[0][i]*(1-w); pcm[1][i]=pcm[1][i]*w+g.tail[1][i]*(1-w); }
    }
    g.tail=[L.slice(skip+n, skip+n+x), Rt.slice(skip+n, skip+n+x)]; g.tailAt=n1;
    return pcm;
  });
};

/* where the playhead is, or is about to be: before the element has its
   metadata its clock says 0 whatever it has been asked for */
Baker.prototype.now=function(){
  var el=this.el;
  return el.readyState<1 ? (this.target||0) : (el.currentTime||0);
};
Baker.prototype.restart=function(t, first){
  if(this.dead) return;
  this.target=t;
  var R=this.way.rate, self=this;
  var n=Math.max(0, Math.min(Math.round(t*R), Math.round(this.total*R)));
  var old=this.g, el=this.el, cur=el.currentTime||0, keep=!first && this.sb && t>cur+0.05 && t-cur<2;
  if(keep && old && old.fdur && n>old.start){
    /* on a frame of the old audio, so cutting it there leaves no gap */
    n=old.start+Math.ceil((n-old.start)/old.fdur)*old.fdur;
    t=n/R;
  }
  if(old) this.closeEnc(old);
  var g={ id: ++this.gen, start: n, next: n, pend: n, frames: [], init: null, sampleAt: n, done: false, floor: 0 };
  this.g=g;
  this.ops=this.ops.filter(function(op){ return op.g===g.id; });
  if(!first && this.sb){
    var end=this.ms.duration||this.total;
    if(keep){
      g.floor=Math.max(0, cur-1);
      /* the effects changed under a playing record: keep what is about to be
         heard, replace everything after it */
      this.ops.unshift({ g:g.id, remove:[t, end] }, { g:g.id, remove:[0, Math.max(0, cur-1)] });
    } else {
      this.ops.unshift({ g:g.id, remove:[0, end] });
    }
  }
  g.enc=new AudioEncoder({
    output: function(chunk, meta){ self.encoded(g, chunk, meta); },
    error: function(e){ if(g===self.g) self.fail(e); }
  });
  var cfg={ codec:this.way.codec, sampleRate:R, numberOfChannels:2, bitrate:BITRATE };
  if(this.way.codec==='mp4a.40.2') cfg.aac={ format:'aac' };
  g.enc.configure(cfg);
  this.runOps();
  this.pump();
};
Baker.prototype.closeEnc=function(g){
  try{ if(g.enc && g.enc.state!=='closed') g.enc.close(); }catch(e){}
  if(g.feed){ g.feed.dead=true; g.feed.pieces=[]; try{ if(g.feed.dec.state!=='closed') g.feed.dec.close(); }catch(e){} }
};

Baker.prototype.encoded=function(g, chunk, meta){
  if(g!==this.g || this.dead) return;
  if(!g.init){
    var desc=meta && meta.decoderConfig && meta.decoderConfig.description;
    if(this.way.codec!=='opus' && !desc){
      /* no AudioSpecificConfig given: AAC-LC at this rate, two channels */
      var fi=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000].indexOf(this.way.rate);
      desc=new Uint8Array([(2<<3)|(fi>>1), ((fi&1)<<7)|(2<<3)]);
    }
    if(desc && !(desc instanceof Uint8Array)) desc=new Uint8Array(desc.buffer ? desc.buffer.slice(desc.byteOffset, desc.byteOffset+desc.byteLength) : desc);
    g.init=initSegment(this.way.codec, this.way.rate, 2, desc);
    this.ops.push({ g:g.id, data:g.init });
  }
  var data=new Uint8Array(chunk.byteLength); chunk.copyTo(data);
  /* an AAC-LC frame is 1024 samples whatever the encoder says (WebKit's
     reports the length of the AudioData it was given); an Opus packet is
     2.5 to 60 ms */
  var dur=1024;
  if(this.way.codec==='opus'){
    dur=Math.round((chunk.duration||0)*this.way.rate/1e6);
    if(!(dur>=120 && dur<=2880)) dur=960;
  }
  g.frames.push({ data:data, dur:dur });
  g.fdur=g.fdur||dur;
  g.queued=(g.queued||0)+dur;
  /* a fragment every second or so: small enough to be playable soon */
  if(g.queued>=this.way.rate) this.flushFrames(g);
};
Baker.prototype.flushFrames=function(g){
  if(!g.frames.length) return;
  var frag=fragment(g.sampleAt, g.frames);
  g.frames.forEach(function(f){ g.sampleAt+=f.dur; });
  g.frames=[]; g.queued=0;
  if(window.BCBakeDebug && BCBakeDebug.onfrag) BCBakeDebug.onfrag(g.id, frag, g.init);
  this.ops.push({ g:g.id, data:frag });
  this.runOps();
};

Baker.prototype.runOps=function(){
  if(this.dead || this.opBusy || !this.sb || this.sb.updating || !this.ops.length) return;
  var op=this.ops[0], self=this;
  if(op.g!==this.g.id){ this.ops.shift(); return this.runOps(); }
  try{
    if(op.remove){
      this.ops.shift();
      if(op.remove[1]>op.remove[0]){ this.opBusy=true; this.sb.remove(op.remove[0], op.remove[1]); }
      else this.runOps();
      return;
    }
    if(op.end){
      this.ops.shift();
      if(this.ms.readyState==='open') this.ms.endOfStream();
      return;
    }
    this.opBusy=true;
    this.sb.appendBuffer(op.data);
    this.ops.shift();
  }catch(e){
    this.opBusy=false;
    if(e.name==='QuotaExceededError'){
      /* full: let go of what has been heard and try again shortly */
      var cur=this.el.currentTime;
      if(cur>2){ this.ops.unshift({ g:this.g.id, remove:[0, cur-2] }); }
      setTimeout(function(){ self.runOps(); }, 1000);
      return;
    }
    if(e.name==='InvalidStateError'){ setTimeout(function(){ self.runOps(); }, 200); return; }
    this.fail(e);
  }
};

Baker.prototype.ahead=function(){
  var el=this.el, b=this.sb && this.sb.buffered, t=el.currentTime, end=t;
  /* ranges a hair apart count as one */
  try{ for(var i=0;b && i<b.length;i++) if(b.start(i)<=end+0.15 && b.end(i)>end) end=b.end(i); }catch(e){}
  return end;
};
Baker.prototype.seeking=function(){
  if(this.dead || !this.g) return;
  var t=this.el.currentTime, g=this.g, R=this.way.rate;
  /* a jump inside what is ready, or what the batch now rendering will make, needs nothing */
  var ready=this.ahead();
  if(ready>t+0.5) return this.pump();
  var front=(this.busy ? g.pend : g.next)/R;
  if(t>=Math.max(g.start/R, g.floor)-0.05 && t<front-0.2) return this.pump();
  this.restart(t, false);
};
Baker.prototype.pump=function(){
  if(this.dead || this.busy || !this.g || !this.segs) return;
  var g=this.g, R=this.way.rate, total=Math.round(this.total*R), self=this;
  if(g.done) return;
  var cur=this.now();
  /* the buffer behind the playhead goes once it is well behind */
  try{
    var b=this.sb.buffered;
    if(b.length && cur-b.start(0)>BEHIND+15 && !this.ops.some(function(o){ return o.remove; })){
      g.floor=Math.max(g.floor, cur-BEHIND);
      this.ops.push({ g:g.id, remove:[0, cur-BEHIND] }); this.runOps();
    }
  }catch(e){}
  if(g.next>=total){
    g.done=true;
    g.enc.flush().then(function(){
      if(g!==self.g) return;
      self.flushFrames(g);
      self.ops.push({ g:g.id, end:true }); self.runOps();
    }).catch(function(){});
    return;
  }
  var want=document.hidden ? AHEAD_HIDDEN : AHEAD;
  if(g.next/R-cur>want) return;
  g.nth=(g.nth||0)+1;
  var n0=g.next, n1=Math.min(total, n0+Math.round((g.nth===1?FIRST:g.nth===2?SECOND:BATCH)*R));
  this.busy=true; g.pend=n1;
  this.render(n0, n1, g).then(function(pcm){
    self.busy=false;
    if(self.dead) return;
    if(g!==self.g) return self.pump();   // rendered for audio that is no longer wanted
    if(window.BCBakeDebug && BCBakeDebug.onpcm) BCBakeDebug.onpcm(g.id, n0, pcm);
    /* to the encoder a second at a time; it is the same encoder as the
       last batch, so its frames carry on across the join */
    for(var a=0;a<pcm[0].length;a+=R){
      var n=Math.min(R, pcm[0].length-a), data=new Float32Array(n*2);
      data.set(pcm[0].subarray(a, a+n), 0); data.set(pcm[1].subarray(a, a+n), n);
      var ad=new AudioData({ format:'f32-planar', sampleRate:R, numberOfFrames:n,
        numberOfChannels:2, timestamp:Math.round((n0+a)/R*1e6), data:data });
      g.enc.encode(ad); ad.close();
    }
    g.next=n1;
    /* push out whatever the encoder has finished with before the next batch */
    setTimeout(function(){ if(g===self.g) self.flushFrames(g); self.pump(); }, 0);
  }, function(e){
    self.busy=false;
    if(self.dead) return;
    if(g!==self.g) return self.pump();
    g.tries=(g.tries||0)+1;
    if(g.tries>4) return self.fail(e);
    setTimeout(function(){ self.pump(); }, 1000*g.tries);
  });
};
/* ManagedMediaSource drops buffered audio when memory is short. If what it
   dropped was ahead of the playhead, carry on from where the ready audio
   now ends. */
Baker.prototype.evicted=function(){
  var g=this.g, R=this.way.rate;
  if(this.dead || !g || this.ops.length || this.busy) return this.pump();
  var have=this.ahead(), made=g.sampleAt/R, cur=this.el.currentTime||0;
  if(made-have>2 && have>=cur && have<this.total-1) return this.restart(have, false);
  this.pump();
};
Baker.prototype.update=function(fx){
  var same=true;
  for(var k in fx) if(this.fx[k]!==fx[k]) same=false;
  if(same || this.dead) return;
  this.fx=Object.assign({}, fx);
  var self=this;
  /* a slider sends dozens of values a second; render for the one it stops on */
  clearTimeout(this.upd);
  this.upd=setTimeout(function(){
    if(self.dead || !self.g) return;
    var el=self.el, t=el.currentTime||0;
    self.restart(el.paused ? t : t+0.6*(el.playbackRate||1), false);
  }, 200);
};
Baker.prototype.fail=function(e){
  if(this.dead) return;
  if(window.console) console.warn('bake: '+(e && e.message || e));
  var cb=this.onfail; this.stop(); cb(e);
};
Baker.prototype.stop=function(){
  if(this.dead) return;
  this.dead=true; clearTimeout(this.upd); clearInterval(this.beat);
  var el=this.el;
  if(this.g) this.closeEnc(this.g);
  el.removeEventListener('timeupdate', this.tick);
  el.removeEventListener('seeking', this.onSeek);
  if(this.onErr) el.removeEventListener('error', this.onErr);
  document.removeEventListener('visibilitychange', this.tick);
  try{ if('srcObject' in el && el.srcObject) el.srcObject=null; }catch(e){}
  el.removeAttribute('src');
  if(this.objUrl){ URL.revokeObjectURL(this.objUrl); this.objUrl=null; }
  try{ el.disableRemotePlayback=!!this.prevRemote; }catch(e){}
  this.cache={}; this.ops=[]; this.sb=null; this.ms=null;
};

window.BCBake={
  probe: probe,
  create: function(o){ var b=new Baker(o); if(window.BCBakeDebug) BCBakeDebug.baker=b; return b; }
};
})();
