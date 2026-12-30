import { Room, C, ARENA, widthOf } from './livewire/sim.js';
C.ORB_DENSITY *= 2.2;
const NICE = { solid: 1, stripes: 1, dashed: 1, twin: 1, pulse: 1, fade: 1, comet: 1 };
let gone = [];      // bits that left since the last message: [id, x, y, hue, who ate it, or 0 when its time was up]
let room, odd = false, last = 0, on = true, star = null, cx = 2500, cy = 2500, since = 0; const HW = 275, HH = 172;
function tick() {
  const t = performance.now(), dt = Math.min(.1, (t - last) / 1000); last = t; if (!on) return;
  room.update(dt); since += dt; odd = !odd;
  const live = room.snakes.filter(s => s.alive);
  // follow one line like the game's spectate does; when it dies, move on to the longest
  if (!star || !star.alive || (since > 22 && live.length > 2)) { star = live.filter(s => s !== star).sort((a, b) => b.len - a.len)[0] || star; since = 0; }
  if (star && star.head) { const k = 1 - Math.exp(-dt * 2.4); cx += (star.head.x - cx) * k; cy += (star.head.y - cy) * k; }
  cx = Math.max(ARENA.lo + 275, Math.min(ARENA.hi - 275, cx)); cy = Math.max(ARENA.lo + 180, Math.min(ARENA.hi - 180, cy)); if (odd) return;
  const L = [], near = (x0, y0, x1, y1) => Math.max(x0, x1) > cx - HW && Math.min(x0, x1) < cx + HW && Math.max(y0, y1) > cy - HH && Math.min(y0, y1) < cy + HH;
  for (const s of live) {
    let prev = s.head, hit = false; for (let i = s.pts.length - 1; i >= 0 && !hit; i--) { hit = near(prev.x, prev.y, s.pts[i].x, s.pts[i].y); prev = s.pts[i]; }
    if (hit) L.push({ id: s.id, hue: s.hue, hue2: s.hue2, skin: NICE[s.skin] ? s.skin : 'solid', len: s.len, w: widthOf(s.len), dir: s.dir, sp: s.speed, h: { x: s.head.x, y: s.head.y }, pts: s.pts.map(p => ({ x: p.x, y: p.y })), E: Math.max(0, Math.min(100, (s.speed - C.BASE) / (C.MAX_SPEED - C.BASE) * 100)) });
  }
  const O = []; for (const o of room.orbs.values()) if (Math.abs(o.x - cx) < HW && Math.abs(o.y - cy) < HH) O.push(o.x, o.y, o.hue, o.id);
  const E = gone; gone = [];
  postMessage({ cx, cy, lo: ARENA.lo, hi: ARENA.hi, L, O, E });
}
onmessage = e => { if (e.data.start) { room = new Room({ bots: 14, size: 950, warm: 25 }); const take = room.removeOrb;
    room.removeOrb = o => {
      if (room.orbs.has(o.id) && Math.abs(o.x - cx) < HW && Math.abs(o.y - cy) < HH) { let by = 0, d = (C.MAGNET_R + 14) ** 2; for (const s of room.snakes) if (s.alive) { const q = (s.head.x - o.x) ** 2 + (s.head.y - o.y) ** 2; if (q < d) { d = q; by = s.id; } } gone.push(o.id, o.x, o.y, o.hue, by); }
      return take.call(room, o);
    };
    last = performance.now(); setInterval(tick, 1000 / 60); } else on = e.data.on; };