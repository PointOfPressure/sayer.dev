import * as THREE from 'three';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import game from './pub/game.json';
import presses from './pub/presses.json';
import meta from './pub/calc.json';
import outlines from './pub/outlines.json';
import pages from './tiles.json';
import { drawSkin, rgb, setCull } from './livewire/skins.js';
import { drawHeadShape } from './livewire/heads.js';

const $ = s => document.querySelector(s), canvas = $('#scene'), label = $('#label'), q = new URLSearchParams(location.search);
let R; try { R = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false }); } catch (e) { location.replace('/A'); throw e; }
{ const g = R.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); if (/swiftshader|llvmpipe|softpipe|basic render/i.test(n) && !q.has('test')) location.replace('/A'); }     // drawing this without a graphics chip would crawl
R.toneMapping = THREE.NeutralToneMapping; R.setClearColor(0); R.info.autoReset = false; R.autoClear = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 4, 140);
const VH = 23, CZ = VH / 2 / Math.tan(THREE.MathUtils.degToRad(14));   // 23 cm of world from top to bottom at z = 0
const loader = new THREE.TextureLoader(), jobs = [], ANI = Math.min(8, R.capabilities.getMaxAnisotropy());
const again = async (f, n = 5) => { for (let i = 0; ; i++) try { return await f(); } catch (e) { if (i === n) throw e; await new Promise(r => setTimeout(r, 300 * 2 ** i)); } };   // a file that fails is asked for again
const tex = u => { const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANI; jobs.push(again(() => loader.loadAsync('/f3/' + u)).then(x => { t.image = x.image; t.needsUpdate = true; R.initTexture(t); }, () => {})); return t; };
const unzip = u => again(() => fetch(u).then(async r => { if (!r.ok) throw new Error(u); return window.DecompressionStream ? new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : gunzipSync(new Uint8Array(await r.arrayBuffer())).buffer; }));   // iPhones before iOS 16.4 can't unpack by themselves
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), smooth = u => u * u * (3 - 2 * u), mix = (a, b, u) => a + (b - a) * u;

/* ---------- light: the strips and softboxes the calculator was filmed with ---------- */
{
  const s = new THREE.Scene(), box = (x, y, z, w, h, p) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(p, p, p), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(-20, 4, -8, 5, 34, 26); box(20, 7, -8, 5, 34, 30); box(0, 30, -6, 26, 7, 16); box(-20, 14, 24, 5, 22, 5); box(12, 26, 20, 12, 8, 7); box(0, -26, 8, 24, 4, 2);
  s.add(new THREE.Mesh(new THREE.SphereGeometry(60), new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.BackSide })));
  const g = new THREE.PMREMGenerator(R); scene.environment = g.fromScene(s, .012).texture; g.dispose();
}
const sun = new THREE.DirectionalLight(0xffffff, 2.7); sun.position.set(5, 26, 24); scene.add(sun);

let VW = canvas.clientWidth || innerWidth;
const coarse = matchMedia('(hover: none)').matches, isTall = () => VW < 760 || VW / innerHeight < .8; let tall = isTall();
/* tall screens (phones): m is where a thing floats in the pile, o where it stands on its own stop; x and y in cm of the 23 from top to bottom */
const TALL = {
  casio: { m: [.2, -.9, 2, [-.12, -.22, .05], .6], o: [.1, 3.35, 0, [-.1, -.3, .04], .435, 0] },
  tint: { m: [-3.3, 3.9, 1, [.8, .5, 0], .56], o: [0, 3.15, 0, [.56, .42, 0], 1.02, .7] },
  wh: { m: [2.9, 7.6, -5, [.1, -.26, .04], .4], o: [0, 3.7, 0, [.05, -.2, .02], .55, 1] },
  ws: { m: [-1.1, 5.3, -4, [.04, .3, -.04], .44], o: [0, 3.5, 0, [.04, -.16, .015], .56, 1] },
  rooq: { m: [2.3, -6.6, 1, [-.72, -.3, .2], .5], o: [0, 3.6, 0, [-.62, -.14, .12], .69, 1] },
  sunset: { m: [2.4, 3.6, -6, [.16, -.34, .03], .42], o: [0, 3.2, 0, [.1, -.2, .02], .425, 0] },
  livewire: { m: [-2.2, -8.0, 0, [-.9, .28, -.12], .46], o: [0, 3.6, 0, [-.52, -.14, .07], .62, 1] },
  work: { m: [3.7, -1.3, -6, [-.1, -.3, -.1], .36], o: [0, 3.3, 0, [-.16, -.17, .04], .93, .5] },
  site: { m: [-2.7, -3.9, 4, [.16, 0, .12], .78], o: [0, 3.5, 0, [.12, 0, .1], 1.28, .5] },
  metal: { m: [3.6, 8.5, -3, [-.95, 0, .78], .46], o: [-1.75, 3.5, 0, [-1.0, 0, .78], 1.04, .5] },
};
/* ---------- things ----------
   x y z rot: where it floats among the others.  on: where it stands when the page is scrolled to it (x is a share of half the width). */
const things = [];
function thing(o) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner); scene.add(g);
  const t = { g, inner, dim: { value: 1 }, focus: 0, w: 0, open: 0, seed: things.length * 1.7, inv: new THREE.Matrix4(), ...o }; things.push(t); return t;
}
const skins = new Map();
function skin(m, t, key = '', more) {        // everything fades with its thing, so the one under the cursor stands out
  m.onBeforeCompile = s => { s.uniforms.uDim = t.dim; s.fragmentShader = 'uniform float uDim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb *= uDim;'); if (more) more(s); };
  m.customProgramCacheKey = () => key; return m;
}
const std = (t, o, key, more) => skin(new THREE.MeshStandardMaterial(o), t, key, more);
const flat = (t, o, key, more) => skin(new THREE.MeshBasicMaterial({ toneMapped: false, ...o }), t, key, more);
const SHARP = `vec2 sx = dFdx(vMapUv), sy = dFdy(vMapUv); vec4 sharp = .25 * (texture2D(map, vMapUv + sx * .125 + sy * .375, -1.1) + texture2D(map, vMapUv - sx * .125 - sy * .375, -1.1) + texture2D(map, vMapUv + sx * .375 - sy * .125, -1.1) + texture2D(map, vMapUv - sx * .375 + sy * .125, -1.1)); diffuseColor *= sharp;`;
const still = o => { o.matrixAutoUpdate = false; o.updateMatrix(); return o; };

/* ---------- Casio Unlocked: the real model, running CG100+ ---------- */
const calc = thing({ id: 'casio', x: .03, y: .25, z: 1.4, rot: [-.14, -.26, .055], gain: [.26, .42], box: [8.8, 18.8, 1.8], from: [0, -26, 14, -1.1], on: { x: .37, y: 0, z: 3, rot: [-.1, -.32, .05], s: 1.02 } });
// its screen: 957 real CG100+ frames, unpacked here a few changed rows at a time. No video: hardware decoding takes some graphics drivers down
const film = { t: 0, f: -1, o: 0 }, px = new Uint8Array(396 * 224 * 4).fill(255);
for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = 0;
const vt = new THREE.DataTexture(px, 396, 224, THREE.RGBAFormat); vt.colorSpace = THREE.SRGBColorSpace; vt.minFilter = THREE.LinearMipmapLinearFilter; vt.magFilter = THREE.LinearFilter; vt.generateMipmaps = true; vt.anisotropy = ANI; vt.needsUpdate = true;
jobs.push(unzip('/f3/screen.gzb').then(b => { film.data = new DataView(b); film.pal = new Uint8Array(b, 6, 768); film.n = film.data.getUint16(0, true); film.bytes = new Uint8Array(b); }));
function play(dt) {
  if (!film.data) return;
  film.t += dt; const len = film.n / 30; if (film.t >= len) { film.t %= len; film.f = -1; }
  const to = Math.min(film.n - 1, Math.floor(film.t * 30)); if (to === film.f) return; if (to < film.f) film.f = -1; if (film.f < 0) film.o = 774;
  const { data, bytes, pal } = film; let ch = 0;
  while (film.f < to) {
    film.f++; let rows = data.getUint16(film.o, true); film.o += 2; ch += rows;
    while (rows--) { const y = bytes[film.o], x = data.getUint16(film.o + 1, true), w = data.getUint16(film.o + 3, true); film.o += 5; let p = ((223 - y) * 396 + x) * 4; for (let i = 0; i < w; i++, p += 4) { const c = bytes[film.o++] * 3; px[p] = pal[c]; px[p + 1] = pal[c + 1]; px[p + 2] = pal[c + 2]; } }
  }
  if (ch) vt.needsUpdate = true;
}
const press = { value: new Float32Array(meta.keys.length) };
jobs.push(unzip('/f3/calc.gzb').then(buf => {
  const ink = { value: tex('ink.webp') }, LOOK = {   // colour, roughness, metal
    'face': [.021, .021, .022, .46, 0], 'glass': [.001, .001, .001, .05, 0], 'glass line': [.05, .05, .05, .3, 0], 'key alpha': [.88, .24, .007, .3, 0], 'key shift': [.022, .52, .33, .3, 0], 'key white': [.62, .61, .635, .3, 0], 'key dark': [.0125, .0125, .013, .28, 0],
    'pit': [.0035, .0035, .0035, .55, 0], 'shell': [.0172, .0172, .017, .38, 0], 'steel': [.42, .42, .43, .3, 1] };
  const all = [...meta.groups, ...meta.inst.map(([s, x, y, key, mat]) => ({ ...meta.shapes[s], x, y, key, mat }))];      // each key shape is stored once and stamped out
  let V = 0, I = 0; for (const g of all) { V += g.v; I += g.i; }
  const p = new Float32Array(V * 3), n = new Int8Array(V * 4), c = new Float32Array(V * 3), k = new Float32Array(V * 3), ix = new Uint32Array(I); let v0 = 0, i0 = 0;
  for (const g of all) {
    const dv = new DataView(buf, g.vo, g.v * 12), L = LOOK[g.mat], src = new Uint32Array(buf.slice(g.io, g.io + g.i * 4));
    for (let i = 0, o = 0; i < g.v; i++, o += 12) { const a = v0 + i; for (let j = 0; j < 3; j++) { p[a * 3 + j] = dv.getInt16(o + j * 2, true) / 3276.7; n[a * 4 + j] = dv.getInt8(o + 8 + j); c[a * 3 + j] = L[j]; } if (g.key !== undefined) { p[a * 3] += g.x; p[a * 3 + 1] += g.y; } k[a * 3] = g.key !== undefined ? g.key : dv.getInt16(o + 6, true); k[a * 3 + 1] = L[3]; k[a * 3 + 2] = L[4]; }
    for (let i = 0; i < g.i; i++) ix[i0 + i] = src[i] + v0; v0 += g.v; i0 += g.i;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(n, 4, true)); geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); geo.setAttribute('aKey', new THREE.BufferAttribute(k, 3)); geo.setIndex(new THREE.BufferAttribute(ix, 1));
  const m = std(calc, { vertexColors: true, roughness: 1, metalness: 1 }, 'calc', s => {
    s.uniforms.uInk = ink; s.uniforms.uPress = press;
    s.vertexShader = 'attribute vec3 aKey; uniform float uPress[49]; varying vec2 vP; varying vec3 vL;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n if (aKey.x > -.5) transformed.z -= .1 * uPress[int(aKey.x + .5)]; vP = vec2((position.x / .01020882 + 431.) / 862., (position.y / .01020882 + 920.) / 1840.); vL = vec3(normal.z, aKey.yz);');
    s.fragmentShader = 'uniform sampler2D uInk; varying vec2 vP; varying vec3 vL;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n vec4 ik = texture2D(uInk, vP); diffuseColor.rgb = mix(diffuseColor.rgb, ik.rgb, ik.a * step(.5, vL.x));').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vL.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vL.z;');
  });
  calc.inner.add(still(new THREE.Mesh(geo, m)));
  const U = 8.8 / 862, w = 721.4 * U * .985, scr = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 396 * 224), std(calc, { color: 0, roughness: .06, emissive: 0xffffff, emissiveMap: vt, emissiveIntensity: 1.15, envMapIntensity: .8 }, 'screen', s => { s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'vec2 tx = vEmissiveMapUv * vec2(396., 224.), sm = floor(tx + .5); totalEmissiveRadiance *= texture2D(emissiveMap, (sm + clamp((tx - sm) / max(fwidth(tx), vec2(1e-4)), -.5, .5)) / vec2(396., 224.)).rgb;'); }));
  scr.position.set(0, 500 * U, .79); calc.inner.add(still(scr));
}));
const down = press.value;
calc.tick = dt => { play(dt); const t = film.t; down.fill(0); for (const [a, n] of presses) { const x = t - a + .03; if (x > 0 && x < .32) { const d = Math.min(1, x / .035) * (1 - clamp((x - .12) / .16)); if (d > down[n]) down[n] = d; } } };

/* ---------- Tint: a piece of a real Tint world, cut out of the valley on its own front page (isle.py). Textures CC BY-SA 4.0, see the credit in the page ---------- */
const tint = thing({ id: 'tint', big: 1.18, x: -.4, y: 6.75, z: 3, rot: [.86, .5, 0], gain: [.3, .6], box: [7.4, 6.4, 7.4], from: [-20, 26, 6, -1.6], on: { x: .37, y: 0, z: 6, rot: [.6, .42, 0], s: 2.1 } });
jobs.push(unzip('/f3/isle.gzb').then(buf => {
  const [n, tl, N, h] = new Uint16Array(buf, 0, 4), s = new Uint8Array(buf, 8, n * 8), a = new Uint8Array(n * 4), b = new Uint8Array(n * 4); for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { a[i * 4 + j] = s[j * n + i]; b[i * 4 + j] = s[(j + 4) * n + i]; }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('a', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('b', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = n;
  const t = new THREE.DataArrayTexture(new Uint8Array(buf, 8 + n * 8, tl * 1024), 16, 16, tl); t.format = THREE.RGBAFormat; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = ANI; t.needsUpdate = true;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { map: { value: t }, uDim: tint.dim, uDay: tint.day = { value: 0 }, uC: { value: new THREE.Vector3(N / 2, h * .5, N / 2) }, uK: { value: 8 / 50 } }, vertexShader: `attribute vec4 a, b; uniform vec3 uC; uniform float uK; varying vec3 vT; varying vec2 vL; varying float vS;
void main() {
  float u = position.x, v = position.y, d = a.w, y = v * b.w / 16.; vec3 p;
  if (d < .5) { p = vec3(1., y, 1. - u); vS = .66; } else if (d < 1.5) { p = vec3(0., y, u); vS = .66; } else if (d < 2.5) { p = vec3(u, b.w / 16., 1. - v); vS = 1.; } else if (d < 3.5) { p = vec3(u, 0., v); vS = .5; }
  else if (d < 4.5) { p = vec3(u, y, 1.); vS = .82; } else if (d < 5.5) { p = vec3(1. - u, y, 0.); vS = .82; } else { float w = d > 7.5 ? 1. - u : u; p = vec3(w, v, mod(d, 2.) > .5 ? 1. - w : w); vS = .95; }
  float k = u + 2. * v, ao = mod(floor(b.y / pow(4., k)), 4.) / 3.; vL = vec2(mix(.42, 1., ao), b.z / 255.); vT = vec3(u, d > 1.5 && d < 3.5 ? v : y, b.x);
  p = (a.xyz + p - uC) * uK; gl_Position = projectionMatrix * modelViewMatrix * vec4(-p.x, p.y, -p.z, 1.);
}`, fragmentShader: `precision highp sampler2DArray; uniform sampler2DArray map; uniform float uDim, uDay; varying vec3 vT; varying vec2 vL; varying float vS;
void main() {
  vec4 c = texture(map, vec3(vT.xy, floor(vT.z + .5))); if (c.a < .4) discard;
  vec3 sky = mix(vec3(.54, .60, .72), vec3(.50, .47, .62), uDay), sun = mix(vec3(.80, .74, .60), vec3(1.05, .62, .34), uDay);
  gl_FragColor = vec4(min(c.rgb * (sky * vS * vL.x + sun * vL.y * mix(.75, 1., vL.x)), 1.) * uDim, 1.);
}` })); m.frustumCulled = false; tint.inner.add(still(m));
}));
{ let T = 0; tint.tick = dt => { T += dt; if (tint.day) tint.day.value = .5 - .5 * Math.cos(T * .22); }; }

/* ---------- Web Horizon: a browser window with the real game in it, and its mark cut out of solid blocks in front ---------- */
const wh = thing({ id: 'wh', big: .62, x: .31, y: 1.5, z: -1, rot: [.08, -.26, .04], gain: [.2, .32], box: [17.6, 12, 4], from: [22, 28, 4, -1.2], on: { x: .335, y: .5, z: 7, rot: [.04, -.28, .02], s: 1.02 } });
{
  const two = { value: tex('wh2.webp') }, turn = { value: 0 }; let T = 0;      // a shader pack, then the Create mod: real Horizon screenshots, credited in the page
  const slab = new THREE.Mesh(new RoundedBoxGeometry(17.6, 10.7, .34, 2, .14), std(wh, { color: 0x15161c, roughness: .4 }, 'std')); slab.position.z = -.18; wh.inner.add(still(slab));
  wh.inner.add(still(new THREE.Mesh(new THREE.PlaneGeometry(17.4, 17.4 * 769 / 1280), flat(wh, { map: tex('wh.webp') }, 'whwin', s => { s.uniforms.uMap2 = two; s.uniforms.uTo = turn; s.fragmentShader = 'uniform sampler2D uMap2; uniform float uTo;\n' + s.fragmentShader.replace('#include <map_fragment>', SHARP.replace('diffuseColor *= sharp;', 'diffuseColor *= mix(sharp, texture2D(uMap2, vMapUv, -.8), uTo);')); }))));
  const half = s => { s.vertexShader = 'varying float vY;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vY = position.y;'); s.fragmentShader = 'varying float vY;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vY > 0. ? 1. : .17;'); };
  const mark = new THREE.Group(), solid = pts => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x - 10.6, 7.5 - y))), { depth: 2, bevelEnabled: true, bevelSize: .07, bevelThickness: .07, bevelSegments: 1 }); g.translate(.07, 0, 0); return g; }, box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const F = 10.4 * .27, m = 5.2, W = [[0, 3], [2, 3], [F + .32, 9.6], [m - 1, 3], [m + 1, 3], [10.4 - F - .32, 9.6], [8.4, 3], [10.4, 3], [10.4 - F + 1.04, 12], [10.4 - F - 1.04, 12], [m, 6.6], [F + 1.04, 12], [F - 1.04, 12]];
  mark.add(new THREE.Mesh(mergeGeometries([W, box(12.1, 3, 2, 9), box(18.1, 3, 2, 9)].map(solid)), std(wh, { color: 0xecedf3, roughness: .34 }, 'whmark', half)));
  const bar = new THREE.Mesh(new THREE.BoxGeometry(10.2, 1, 2.7), flat(wh, { color: 0x9a86ff }, 'whbar', s => { s.vertexShader = 'varying vec3 vN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vN = normal;'); s.fragmentShader = 'varying vec3 vN;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vN.z > .5 ? 1. : vN.y > .5 ? 1.18 : .5;'); })); bar.position.set(5.5, 0, 1); mark.add(bar);
  mark.scale.setScalar(.4); mark.position.set(4.9, -4.2, 1.5); wh.inner.add(mark);
  wh.tick = dt => { mark.position.z = 1.5 + wh.open * 1.3; T = (T + dt) % 13; turn.value = smooth(clamp((T - 5.5) / 1.1)) - smooth(clamp((T - 11.9) / 1.1)); };
}

/* ---------- WStudio: a real window, taken apart and at work: it types the program, builds it, and the console opens and prints ---------- */
const ws = thing({ id: 'ws', x: -.55, y: 1.35, z: -6, rot: [.04, .36, -.03], gain: [.18, .28], box: [17.5, 11, 3], from: [-34, 6, 6, 1.2], on: { x: .35, y: 0, z: 7, rot: [.03, -.26, .02], s: 1.1 } });
{
  const W = 17.4, u = W / 1440, parts = [], spread = { value: .7 }, go = { uSpread: spread, uT: { value: 0 }, uType: { value: new THREE.Vector2(20, 111) }, uRows: { value: new THREE.Vector2(5, 10) }, uPop: { value: 1 }, uCaret: { value: 0 } }; ws.spread = spread; let id = 5;
  const layer = (x, y, w, h, z, ax, ay, k) => {           // ax ay k: its corner and scale in the 2048 sheet
    const g = new THREE.BoxGeometry(w * u, h * u, .07), uv = g.attributes.uv, nn = g.attributes.normal, a = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) { const f = nn.getZ(i) > .5; a[i * 3] = z; a[i * 3 + 1] = f ? 0 : 1; a[i * 3 + 2] = id; uv.setXY(i, (ax + uv.getX(i) * w * k) / 2048, 1 - (ay + (1 - uv.getY(i)) * h * k) / 2048); }
    g.setAttribute('aL', new THREE.BufferAttribute(a, 3)); g.translate((x + w / 2 - 720) * u, (450 - y - h / 2) * u, 0); parts.push(g); id--;
  };
  const K = 2048 / 1440, part = (x, y, w, h, z) => layer(x, y, w, h, z, x * K, y * K, K);
  layer(470, 330, 796, 446, 2.3, 0, 1300, 1132 / 796); part(1104, 70, 334, 402, 1.15); part(4, 676, 1092, 196, 1); part(1104, 478, 334, 394, .8); part(4, 70, 1092, 602, .55); part(0, 0, 1440, 900, 0);
  // ids: 5 console, 4 solution, 3 output, 2 properties, 1 editor, 0 the window they came out of. Numbers below are pixels of the sheet, measured off it
  const CX = ((470 + 398) - 720) * u, CY = (450 - (330 + 223)) * u, hole = (x, y, w, h) => `p.x > ${(x * K).toFixed(1)} && p.x < ${((x + w) * K).toFixed(1)} && p.y > ${(y * K).toFixed(1)} && p.y < ${((y + h) * K).toFixed(1)}`;
  const mesh = new THREE.Mesh(mergeGeometries(parts), flat(ws, { map: tex('wsatlas.webp') }, 'ws', s => {
    Object.assign(s.uniforms, go);
    s.vertexShader = 'attribute vec3 aL; uniform float uSpread, uT, uPop; varying float vSide, vId;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
 vSide = aL.y; vId = aL.z; float lift = aL.x * uSpread;
 if (vId > 4.5) { transformed.xy = mix(vec2(${CX.toFixed(3)}, ${CY.toFixed(3)}), transformed.xy, .55 + .45 * uPop); lift *= uPop; }
 if (vId > .5) lift += sin(uT * .9 + vId * 1.9) * .09;
 transformed.z += lift;`);
    s.fragmentShader = 'uniform vec2 uType, uRows; uniform float uPop, uCaret; varying float vSide, vId;\n' + s.fragmentShader.replace('#include <map_fragment>', SHARP + `
 if (vId > 4.5 && uPop < .02) discard;
 vec2 p = vec2(vMapUv.x, 1. - vMapUv.y) * 2048.;
 if (vId < .5) { if (${[[4, 70, 1092, 602], [4, 676, 1092, 196], [1104, 70, 334, 402], [1104, 478, 334, 394]].map(r => '(' + hole(...r) + ')').join(' || ')}) diffuseColor.rgb = vec3(.0024, .0022, .004); }      // each part leaves an empty bay, not a copy of itself
 else if (vId < 1.5) {
  vec3 blank = vec3(.0130); if (uType.x < 19.5 && p.y > 618. && p.y < 652. && ((p.x > 7.5 && p.x < 40.) || (p.x > 1528. && p.x < 1552.))) diffuseColor.rgb = blank;
  if (p.x > 40. && p.x < 1530. && p.y > 163.3 && p.y < 648.) { float row = floor((p.y - 163.3) / 24.17) + 1., mid = 163.3 + (row - .5) * 24.17; bool here = abs(row - uType.x) < .5;
   if (row > uType.x || (here && p.x > uType.y) || (row > 19.5 && uType.x < 19.5)) diffuseColor.rgb = blank;
   if (here && uCaret > .5 && p.x > uType.y && p.x < uType.y + 2.6 && abs(p.y - mid) < 10.5) diffuseColor.rgb = vec3(.86); }
  if (uType.x < 19.5 && p.x > 1220. && p.x < 1318. && p.y > 915. && p.y < 946.) diffuseColor.rgb = vec3(.0168);
 }
 else if (vId > 2.5 && vId < 3.5) { if (p.x > 12. && p.x < 1540. && p.y > 1036. && p.y < 1200. && floor((p.y - 1036.) / 21.25) >= uRows.x) diffuseColor.rgb = vec3(.0137); }
 else if (vId > 4.5) { if (p.x > 3. && p.x < 1128. && p.y > 1337. && p.y < 1920. && floor((p.y - 1336.6) / 22.65) >= uRows.y) diffuseColor.rgb = vec3(.0037); }
 if (vSide > .5) diffuseColor.rgb = vec3(.09, .07, .2);`);
  }));
  ws.inner.add(still(mesh));
  // where each line of the program starts and ends, one letter being 11.35 wide
  const LINES = [[111, 393], [111, 111], [111, 291], [111, 485], [111, 553], [111, 439], [111, 111], [111, 475], [111, 123], [156, 462], [156, 314], [156, 600], [201, 428], [111, 123], [111, 111], [111, 769], [111, 555], [156, 1042], [111, 769], [111, 111]], LETTER = 11.35;
  const at = []; let sum = 0; for (const [a, b] of LINES) { at.push(sum); sum += Math.round((b - a) / LETTER) + 3; }
  const TYPE = 6.4, BUILD = TYPE + .7, OPEN = BUILD + 1.5, SHUT = OPEN + 6.2, LOOP = SHUT + 1.3, spring = x => x <= 0 ? 0 : 1 - Math.exp(-7 * x) * Math.cos(9 * x);
  let T = OPEN + 2.2;                // it is first seen with the program already running
  ws.tick = dt => {
    spread.value = .7 + ws.open * .9; go.uT.value += dt; T = (T + dt) % LOOP;
    // typed in bursts, the way hands do it; afterwards it is deleted from the bottom up
    const x = clamp(T / TYPE), burst = x < 1 ? clamp(x + .012 * Math.sin(x * 41) + .006 * Math.sin(x * 97)) : 1, done = T > SHUT + .45 ? 1 - smooth(clamp((T - SHUT - .45) / .7)) : burst, n = done * sum; let i = LINES.length - 1; while (i && at[i] > n) i--;
    go.uType.value.set(i + 1, done >= 1 ? 111 : Math.min(LINES[i][1], LINES[i][0] + Math.floor(n - at[i]) * LETTER) + 2); go.uCaret.value = T < TYPE || T > SHUT || (T * 1.9) % 1 < .55 ? 1 : 0;
    go.uRows.value.set(T < BUILD ? 0 : T > SHUT + .45 ? 0 : Math.floor((T - BUILD) / .24) + 1, T < OPEN + .45 ? 0 : Math.floor((T - OPEN - .45) / .13) + 1);
    go.uPop.value = T < SHUT ? spring(T - OPEN) : 1 - smooth(clamp((T - SHUT) / .35));
  };
}
/* ---------- Rooq: Morphy's opera game, played over and over ---------- */
const rooq = thing({ id: 'rooq', x: .575, y: -4.35, z: 1, rot: [-.72, -.34, .2], gain: [.24, .4], box: [11, 11, 2], from: [30, -20, 10, -1.4], on: { x: .37, y: .1, z: 11, rot: [-.62, -.18, .14], s: 1.14 } });
{
  const Q = 1.3, M = new THREE.Matrix4(), S = new THREE.Vector3(), q0 = new THREE.Quaternion(), V = new THREE.Vector3();
  const base = new THREE.Mesh(new RoundedBoxGeometry(Q * 8 + .5, Q * 8 + .5, .5, 2, .12), std(rooq, { color: 0x2a1a10, roughness: .3 }, 'std')); base.position.z = -.27; rooq.inner.add(still(base));
  const bc = document.createElement('canvas'); bc.width = bc.height = 512; { const x = bc.getContext('2d'); for (let i = 0; i < 64; i++) { x.fillStyle = (i + (i >> 3)) % 2 ? '#906447' : '#e3ceaf'; x.fillRect(i % 8 * 64, (i >> 3) * 64, 64, 64); } }
  const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = ANI;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(Q * 8, Q * 8), std(rooq, { map: bt, roughness: .4, envMapIntensity: .5 }, 'std')); top.position.z = .03; rooq.inner.add(still(top));
  const KIND = 'PNBRQK', back = 'RNBQKBNR', start = [], TH = .34;
  const pos = s => [(s.charCodeAt(0) - 97 - 3.5) * Q, (+s[1] - 4.5) * Q];
  for (let f = 0; f < 8; f++) for (const [c, r, k] of [[0, 1, back[f]], [0, 2, 'P'], [1, 8, back[f]], [1, 7, 'P']]) start.push({ c, k, s: 'abcdefgh'[f] + r });
  // the sides: each piece's own outline, cut thick. One mesh per kind and colour
  const kinds = outlines.map((o, i) => { const sh = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x * Q * .97, y * Q * .97))), g = new THREE.ExtrudeGeometry(sh, { depth: TH - .01, bevelEnabled: false }); const w = i < 6, m = new THREE.InstancedMesh(g, std(rooq, { color: w ? 0xb9b2a6 : 0x1b1a19, roughness: .5, envMapIntensity: .7 }, 'std'), start.filter(p => p.c === (w ? 0 : 1) && p.k === KIND[i % 6]).length); m.frustumCulled = false; rooq.inner.add(still(m)); return m; });
  const seen = new Array(12).fill(0); for (const p of start) { p.m = p.c * 6 + KIND.indexOf(p.k); p.n = seen[p.m]++; }
  const geo = new THREE.PlaneGeometry(Q * .98, Q * .98), cell = new Float32Array(64); start.forEach((p, i) => { cell[i * 2] = KIND.indexOf(p.k); cell[i * 2 + 1] = 1 - p.c; }); geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 2));
  const im = new THREE.InstancedMesh(geo, flat(rooq, { map: tex('pieces.webp'), alphaTest: .5 }, 'piece', s => { s.vertexShader = 'attribute vec2 aCell;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv = (uv + aCell) / vec2(6., 2.);'); }), 32); im.frustumCulled = false; rooq.inner.add(still(im));
  const sc = document.createElement('canvas'); sc.width = sc.height = 64; { const x = sc.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 31); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); }
  const sh = new THREE.InstancedMesh(new THREE.PlaneGeometry(Q, Q), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }), 32); sh.frustumCulled = false; rooq.inner.add(still(sh));
  let P, ply, clock, dirty = true;
  const reset = () => { P = start.map(p => { const [x, y] = pos(p.s); return { ...p, x, y, z: 0, size: 1 }; }); ply = 0; clock = -.6; dirty = true; }; reset();
  const go = (p, to, up) => { const [x, y] = pos(to); p.a = { x0: p.x, y0: p.y, x, y, t: 0, up }; p.s = to; };
  rooq.tick = dt => {
    clock += dt;
    if (ply < game.length && clock > .95) {
      clock = 0; const [a, b, fl] = game[ply++], m = P.find(p => !p.gone && p.s === a), v = P.find(p => !p.gone && p !== m && p.s === b);
      if (v) { v.gone = .0001; v.s = ''; } go(m, b, m.k === 'N' ? 1.7 : 1); if (fl.includes('q')) go(P.find(p => !p.gone && p.s === 'a' + a[1]), 'd' + a[1], 1.7);
    } else if (ply >= game.length && clock > 4) reset();
    if (!dirty && !P.some(p => p.a || (p.gone && p.gone < 1))) return; dirty = false;     // nothing moved: nothing to send
    P.forEach((p, i) => {
      if (p.a) { p.a.t = Math.min(1, p.a.t + dt / .5); const e = smooth(p.a.t); p.x = mix(p.a.x0, p.a.x, e); p.y = mix(p.a.y0, p.a.y, e); p.z = Math.sin(Math.PI * p.a.t) * p.a.up; if (p.a.t === 1) { p.z = 0; p.a = null; dirty = true; } }
      if (p.gone) { p.gone = Math.min(1, p.gone + dt / .45); p.z = p.gone * 3; p.size = 1 - p.gone; if (p.gone === 1) dirty = true; }
      const s = Math.max(.0001, p.size); S.set(s, s, 1);
      kinds[p.m].setMatrixAt(p.n, M.compose(V.set(p.x, p.y, .06 + p.z), q0, S)); im.setMatrixAt(i, M.compose(V.set(p.x, p.y, .06 + p.z + TH), q0, S)); sh.setMatrixAt(i, M.compose(V.set(p.x + p.z * .12, p.y - .08 - p.z * .12, .045), q0, S));
    });
    for (const m of kinds) m.instanceMatrix.needsUpdate = true; im.instanceMatrix.needsUpdate = sh.instanceMatrix.needsUpdate = true;
  };
}

/* ---------- Sunset: its own ClickGUI, on one sheet as the client draws it ---------- */
const sunset = thing({ id: 'sunset', x: .55, y: 3.1, z: -11, rot: [.2, -.38, .035], gain: [.14, .24], near: 4, pull: .3, box: [20, 18.1, .4], from: [30, 18, -10, -.9], on: { x: .375, y: -.4, z: 0, rot: [.18, -.34, .03], s: 1.06 } });
sunset.inner.add(still(new THREE.Mesh(new THREE.PlaneGeometry(20, 20 * 1758 / 1938), flat(sunset, { map: tex('gui.webp'), transparent: true }, 'sharp', s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', SHARP); }))));

/* Hovered or scrolled to, the picture gives way to the client's real ClickGUI, laid on the same plane: hover a module for what it does, click, right click, drag */
{
  const mesh = sunset.inner.children[0], root = $('#gui'), sg = $('#sg'), M = new THREE.Matrix4(), I = new THREE.Matrix4(), PX = 2, k = 20 / 881.78 * 1.42085 / PX, L = new THREE.Matrix4().set(k, 0, 0, -10 + 4 * 20 / 881.78, 0, -k, 0, 20 * 1758 / 1938 / 2 - 35.3 * 20 / 881.78, 0, 0, 1, 0, 0, 0, 0, 1); let on = false, asked = false, turned = 0;
  sunset.dom = () => {
    if (!asked && T > 2.2 && !coarse && !tall) { asked = true; const s = document.createElement('script'); s.src = '/f3/sunset-gui.js'; s.onload = () => { sunset.live = true; window.SUNSET_GUI.at = (x, y) => { const v = new THREE.Vector4(x, y, 0, 1), e = I.elements; const w = e[3] * x + e[7] * y + e[15]; return [(e[0] * x + e[4] * y + e[12]) / w / PX, (e[1] * x + e[5] * y + e[13]) / w / PX]; }; }; document.head.append(s); }
    const want = !coarse && !tall && !!sunset.live && sunset.show && (sunset.w > .9 || (sunset === hot && sunset.focus > .9)); if (want !== on) { on = want; sg.classList.toggle('on', on); mesh.visible = !on; turned = on ? 3 : 0; if (!on) overGui = false; } if (!on) return;
    sunset.g.updateMatrixWorld(true); cam.updateMatrixWorld(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(sunset.inner.matrixWorld).multiply(L);
    const e = M.elements, W = VW / 2, H2 = H / 2, c = []; for (const j of [0, 4, 12]) c.push([W * (e[j] + e[j + 3]), H2 * (e[j + 3] - e[j + 1]), e[j + 3]]); const [a, b, d] = c, z = d[2];
    if (turned && !--turned) { const u = document.elementFromPoint((ptr.x + 1) * W, (1 - ptr.y) * H2); overGui = !!(u && u.closest('#gui')); }
    root.style.transform = 'matrix3d(' + [a[0], a[1], 0, a[2], b[0], b[1], 0, b[2], 0, 0, 1, 0, d[0], d[1], 0, d[2]].map(v => +(v / z).toFixed(9)).join() + ')';
    I.set(a[0], b[0], 0, d[0], a[1], b[1], 0, d[1], 0, 0, 1, 0, a[2], b[2], 0, d[2]).invert();
  };
}

/* ---------- Livewire: the game itself. Its own bots play in a worker; its own renderer's shaders draw them on the slab ---------- */
const live = thing({ id: 'livewire', x: -.575, y: -7.1, z: 0, rot: [-.95, .3, -.12], gain: [.22, .4], box: [15.4, 9.24, 1.2], from: [-32, -18, 12, 1.2], on: { x: .345, y: .1, z: 10, rot: [-.56, -.17, .09], s: 1.04 } });
{
  // the frame is a real rounded, bevelled slab; the game is drawn inside it and its wires stand up off the floor
  const W = 480, Hh = 288, K = 15.4 / W, HX = W * K / 2, HY = Hh * K / 2, CR = 1.05, cw = { value: new THREE.Vector2(2500, 2500) }, ar = { value: new THREE.Vector2(0, 5000) }, k = { value: K };
  const U = { uDim: live.dim, uCam: cw, uAr: ar, uK: k }, lay = (z, g, l, h) => ({ ...U, uZ: { value: z }, uG: { value: g }, uL: { value: l }, uH: { value: h } });
  const EDGE = 'float edge(vec2 p) { vec2 q = abs(p) - vec2(' + HX.toFixed(3) + ', ' + HY.toFixed(3) + ') + ' + CR.toFixed(2) + '; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - ' + CR.toFixed(2) + '; }\n';
  const rr = new THREE.Shape(), ex = HX + .17, ey = HY + .17, er = CR + .17; rr.moveTo(-ex + er, -ey); rr.lineTo(ex - er, -ey); rr.absarc(ex - er, -ey + er, er, -Math.PI / 2, 0); rr.lineTo(ex, ey - er); rr.absarc(ex - er, ey - er, er, 0, Math.PI / 2); rr.lineTo(-ex + er, ey); rr.absarc(-ex + er, ey - er, er, Math.PI / 2, Math.PI); rr.lineTo(-ex, -ey + er); rr.absarc(-ex + er, -ey + er, er, Math.PI, Math.PI * 1.5);
  const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(rr, { depth: .3, bevelEnabled: true, bevelThickness: .12, bevelSize: .12, bevelSegments: 5, curveSegments: 20 }), std(live, { color: 0x1a2226, roughness: .34, metalness: .55, envMapIntensity: .9 }, 'std')); slab.position.z = -.43;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * K, Hh * K), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, vertexShader: 'varying vec2 wp, lp; uniform vec2 uCam; uniform float uK; void main() { lp = position.xy; wp = vec2(position.x, -position.y) / uK + uCam; gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, .012, 1.); }',
    fragmentShader: `varying vec2 wp, lp; uniform vec2 uAr; uniform float uDim;
${EDGE}float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float e = edge(lp), ea = fwidth(e); vec3 c = vec3(.008, .192, .224);
  if (!(wp.x < uAr.x || wp.y < uAr.x || wp.x > uAr.y || wp.y > uAr.y)) {
    vec2 cell = floor(wp / 20.8), f = mod(wp, 20.8) - 10.4; float aa = max(length(fwidth(wp)) * .7, .05), m = 1. - smoothstep(7. - aa, 7. + aa, length(f)), h = hash(cell);
    c = mix(vec3(0., .098, .137), h < .2 ? vec3(0., .133, .18) : h < .6 ? vec3(0., .122, .165) : vec3(0., .106, .153), m);
  }
  c *= mix(1., .42, smoothstep(-1.5, 0., e)); 
  gl_FragColor = vec4(c * uDim, clamp(.5 - e / ea, 0., 1.));
}` }));
  const N = 1800, mk = n => new THREE.InstancedBufferAttribute(new Float32Array(N * n), n).setUsage(THREE.DynamicDrawUsage), quad = new THREE.PlaneGeometry(2, 2);
  const max = { side: THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
  const cg = new THREE.InstancedBufferGeometry(); cg.index = quad.index; cg.setAttribute('position', quad.attributes.position); const I = [0, 1, 2, 3].map(i => { const a = mk(4); cg.setAttribute('i' + i, a); return a; });
  const CV = `attribute vec4 i0, i1, i2, i3; uniform vec2 uCam; uniform float uK, uZ, uG; varying vec2 vp, lp; varying vec4 vs, vm, vc, ve;
void main() {
  if (i1.x <= 0. && uG < .01) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float pad = i1.x + i1.y * 2. * min(uG * 4., 1.) + 1.; vec2 mn = min(i0.xy, i0.zw) - pad, mx = max(i0.xy, i0.zw) + pad; float fl = mod(i3.w, 4.);
  if (fl > .5) { vec2 u = i0.zw - i0.xy; float L = length(u); vec2 dir = L > 0. ? u / L : vec2(1., 0.); float ps = mod(fl, 2.) > .5 ? .05 : pad, pe = fl > 1.5 ? .05 : pad; vec2 A = i0.xy - dir * ps, B = i0.zw + dir * pe, sd = abs(vec2(-dir.y, dir.x)) * pad; mn = min(A, B) - sd; mx = max(A, B) + sd; }
  vec2 wp = mix(mn, mx, position.xy * .5 + .5); vp = wp; vs = i0; vm = i1; vc = i2; ve = i3; lp = (wp - uCam) * uK;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(lp.x, -lp.y, uZ, 1.);
}`, CF = `varying vec2 vp, lp; varying vec4 vs, vm, vc, ve; uniform float uDim, uG, uL, uH;
${EDGE}void main() {
  float mask = 1. - smoothstep(-.55, -.22, edge(lp)); if (mask <= 0.) discard;
  vec2 pa = vp - vs.xy, ba = vs.zw - vs.xy; float bb = dot(ba, ba), t = dot(pa, ba) / max(bb, 1e-5), L = sqrt(bb), fl = mod(ve.w, 4.);
  if (mod(fl, 2.) > .5 && L > 0. && t * L < -.02) discard; if (fl > 1.5 && L > 0. && (t - 1.) * L > .02) discard;
  float h = clamp(t, 0., 1.), d = length(pa - ba * h), aa = max(length(fwidth(vp)) * .5, .02), hw = max(vm.x, aa * .9), core = 1. - smoothstep(hw - aa, hw + aa, d);
  float g = vm.y > 0. ? exp(-max(d - hw, 0.) / vm.y * 2.2) * vc.a * uG : 0.; vec3 c = mix(vc.rgb, ve.rgb, h) * max(core * uL, g); float hot = vm.z * (1. - smoothstep(hw * .5 - aa, hw * .5 + aa, d)) * uH;
  gl_FragColor = vec4(mix(c, vec3(1.), hot * core) * vm.w * uDim * mask, 1.);
}`;
  // light on the floor first, then the wire itself a slice at a time, darker at the bottom, with the bright line along its top
  const caps = [[.02, .5, .2, 0], [.05, 0, .26, 0], [.08, 0, .32, 0], [.11, 0, .38, 0], [.14, 0, .45, 0], [.17, 0, .53, 0], [.2, 0, .62, 0], [.23, 0, .74, 0], [.26, .3, 1, 1]].map(([z, g, l, h], i) => { const m = new THREE.Mesh(cg, new THREE.ShaderMaterial({ uniforms: lay(z, g, l, h), ...max, vertexShader: CV, fragmentShader: CF })); m.renderOrder = 2 + i; m.frustumCulled = false; return m; });
  const bg = new THREE.InstancedBufferGeometry(); bg.index = quad.index; bg.setAttribute('position', quad.attributes.position); const b0 = mk(4), b1 = mk(4); bg.setAttribute('i0', b0); bg.setAttribute('i1', b1);
  const BV = 'attribute vec4 i0, i1; uniform vec2 uCam; uniform float uK, uZ; varying vec2 vq, lp; varying vec3 vh; void main() { vq = position.xy * 7.; vec2 vp = i0.xy + vq * i0.w; vh = i1.rgb; float s = sin(i0.z), c = cos(i0.z); lp = (vp - uCam) * uK; vq = mat2(c, -s, s, c) * vq; gl_Position = projectionMatrix * modelViewMatrix * vec4(lp.x, -lp.y, uZ, 1.); }', BF = `varying vec2 vq, lp; varying vec3 vh; uniform float uDim, uG;
${EDGE}float box(vec2 p, float b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
void main() {
  float mask = 1. - smoothstep(-.55, -.22, edge(lp)); if (mask <= 0.) discard; float r = length(vq); vec3 c;
  if (uG > .5) c = vh * .34 * smoothstep(7., 0., r);
  else { float aa = max(length(fwidth(vq)) * .5, .02), d = abs(box(vq, 2.62, 1.33)), ring = 1. - smoothstep(1.18 - aa, 1.18 + aa, d), lite = 1. - smoothstep(.3 - aa, .3 + aa, d); c = max(vh * ring, (vh * .3 + .68) * lite); }
  gl_FragColor = vec4(c * uDim * mask, 1.);
}`;
  const bits = [[.02, 1], [.2, 0]].map(([z, g], i) => { const m = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: lay(z, g, 1, 0), ...max, vertexShader: BV, fragmentShader: BF })); m.renderOrder = 1 + i * .5; m.frustumCulled = false; return m; });
  live.inner.add(still(slab), still(floor), ...bits.map(still), ...caps.map(still));
  let snap = null, got = 0, n = 0, m = 0, T = 0; const flying = [], FLY = .24;     // bits on their way into a head, as in the game: slowly at first, then fast, shrinking as they go
  const cap = (x0, y0, x1, y1, hw, glow, hot, alpha, r, g, b, gs, r2 = r, g2 = g, b2 = b, fl = 0) => { if (fl >= 4 || n >= N) return; const o = n++ * 4; I[0].array.set([x0, y0, x1, y1], o); I[1].array.set([hw, glow, hot, alpha], o); I[2].array.set([r, g, b, gs], o); I[3].array.set([r2, g2, b2, fl], o); };
  const wk = new Worker('/f3/lwworker.js'); wk.onerror = e => console.error('livewire', e.message); wk.onmessage = e => { snap = e.data; got = performance.now(); const E = snap.E; for (let i = 0; i < E.length; i += 5) flying.push({ id: E[i], x: E[i + 1], y: E[i + 2], hue: E[i + 3], by: E[i + 4], t: 0 }); }; wk.postMessage({ start: 1 });
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1], born = new Map(); let busy = true;
  live.rest = on => { if (on !== busy) { busy = on; wk.postMessage({ on }); } };
  live.tick = dt => {
    if (!snap) return; T += dt; n = m = 0; const age = Math.min(.06, (performance.now() - got) / 1000), c = cw.value, f = 1 - Math.exp(-dt * 14); c.x += (snap.cx - c.x) * (Math.abs(snap.cx - c.x) > 300 ? 1 : f); c.y += (snap.cy - c.y) * (Math.abs(snap.cy - c.y) > 300 ? 1 : f); ar.value.set(snap.lo, snap.hi);
    setCull(c.x - W / 2 - 12, c.y - Hh / 2 - 12, c.x + W / 2 + 12, c.y + Hh / 2 + 12, 1.5);
    for (const s of snap.L) {
      const h = { x: s.h.x + DX[s.dir] * s.sp * age, y: s.h.y + DY[s.dir] * s.sp * age }, w = s.w, Kk = 1 + .6 * (w / 2.5 - 1), A = { pts: s.pts, h, len: s.len, hue: s.hue, hue2: s.hue2, skin: s.skin, head: 'droplet', alpha: 1, E: s.E, id: s.id };
      drawSkin(A, w, T, true, cap); if (s.E > 5) { const q = rgb(s.hue, 55); cap(h.x, h.y, h.x, h.y, 0, (5 + 9 * Math.min(1, (s.E - 5) / 50)) * Kk * .5, 0, .9, q[0], q[1], q[2], 1); }
      const q = rgb(s.hue, 62); cap(h.x, h.y, h.x, h.y, 0, w * 2.4 + 5, 0, .85, q[0], q[1], q[2], 1); drawHeadShape('droplet', cap, A, w, Kk, T, true);
    }
    const bit = (x, y, hue, id, k, l) => { if (m >= N) return; const q = rgb(hue, 62), o = m++ * 4; b0.array.set([x, y, id * 2.4 + T * (id % 2 ? .5 : -.5), (1 - Math.sin(T * 3 + id) * .1) * k], o); b1.array.set([q[0] * l, q[1] * l, q[2] * l, 1], o); };
    const O = snap.O; for (let i = 0; i < O.length; i += 4) bit(O[i], O[i + 1], O[i + 2], O[i + 3], 1, 1);
    for (let i = flying.length - 1; i >= 0; i--) {
      const o = flying[i], s = o.by && snap.L.find(s => s.id === o.by); o.t += dt; const g = o.t / FLY; if (g >= 1 || (o.by && !s)) { flying.splice(i, 1); continue; }
      const e = g * g; if (!s) { bit(o.x, o.y, o.hue, o.id, 1 - .5 * e, 1 - g); continue; }      // its time was up: it fades where it is
      const hx = s.h.x + DX[s.dir] * s.sp * age, hy = s.h.y + DY[s.dir] * s.sp * age; bit(o.x + (hx - o.x) * e, o.y + (hy - o.y) * e, o.hue, o.id, 1 - .8 * e, 1);
    }
    cg.instanceCount = n; bg.instanceCount = m; for (const a of [...I, b0, b1]) { a.clearUpdateRanges(); a.addUpdateRange(0, (a === b0 || a === b1 ? m : n) * 4); a.needsUpdate = true; }
  };
}

/* ---------- My site: a globe of its pages ---------- */
const globe = thing({ id: 'site', big: 1.42, x: -.325, y: -6.35, z: 5, rot: [.16, 0, .12], gain: [.5, .9], ball: 3.1, box: [6.2, 6.2, 6.2], from: [-6, -22, 20, 4], on: { x: .38, y: 0, z: 4, rot: [.12, 0, .1], s: 3 } });
{
  const RAD = 3, ROWS = [[0, 8, 1], [28.4, 7, 1], [-28.4, 7, 1], [55.4, 5, .88], [-55.4, 5, .88]], parts = [], D = Math.PI / 180, spin = new THREE.Group(), popU = { value: new Float32Array(32) }, popV = new Float32Array(32); globe.inner.add(spin); globe.tiles = [];
  let id = 0; ROWS.forEach(([lat, n, z], r) => { for (let i = 0; i < n; i++, id++) {
    const lon = (i + r * .37) / n * Math.PI * 2, la = lat * D, C = new THREE.Vector3(Math.cos(la) * Math.sin(lon), Math.sin(la), Math.cos(la) * Math.cos(lon)), E = new THREE.Vector3(Math.cos(lon), 0, -Math.sin(lon)), N = new THREE.Vector3().crossVectors(C, E), g = new THREE.PlaneGeometry(2, 2, 10, 7), p = g.attributes.position, uv = g.attributes.uv, nn = g.attributes.normal, a = new Float32Array(p.count * 4), v = new THREE.Vector3();
    const hw = .372 * z, hh = hw / 1.6;
    for (let k = 0; k < p.count; k++) { v.copy(C).addScaledVector(E, p.getX(k) * hw).addScaledVector(N, p.getY(k) * hh).normalize(); a.set([id, uv.getX(k), uv.getY(k), 0], k * 4); p.setXYZ(k, v.x * RAD, v.y * RAD, v.z * RAD); nn.setXYZ(k, C.x, C.y, C.z); uv.setXY(k, (id % 8 + uv.getX(k)) / 8, 1 - (Math.floor(id / 8) + 1 - uv.getY(k)) / 4); }
    g.setAttribute('aT', new THREE.BufferAttribute(a, 4)); parts.push(g); globe.tiles.push({ C, E, N, hw, hh });
  } });
  const m = flat(globe, { map: tex('pages.webp'), side: THREE.DoubleSide, alphaToCoverage: true }, 'globe', s => { s.uniforms.uPop = popU;
    s.vertexShader = 'attribute vec4 aT; uniform float uPop[32]; varying vec3 vT;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float pu = uPop[int(aT.x + .5)]; vec3 pc = normal * ' + RAD.toFixed(1) + '; transformed = pc + (transformed - pc) * (1. + .2 * pu) + normal * .36 * pu; vT = vec3(aT.yz, 0.);');
    s.fragmentShader = 'varying vec3 vT;\n' + s.fragmentShader.replace('#include <map_fragment>', 'vec2 rp = abs(vT.xy - .5) * vec2(1.6, 1.) - vec2(.8, .5) + .12; float ed = length(max(rp, 0.)) + min(max(rp.x, rp.y), 0.), fw = fwidth(ed), cov = clamp(.5 + (.115 - ed) / fw, 0., 1.); if (cov <= 0.) discard;\n #include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09), smoothstep(.1 - fw, .1, ed)); diffuseColor.a = cov;\n if (!gl_FrontFacing) diffuseColor.rgb = diffuseColor.rgb * .05 + .006;'); });
  spin.add(still(new THREE.Mesh(mergeGeometries(parts), m)));
  const inv = new THREE.Matrix4(), rr = new THREE.Ray(), sp = new THREE.Sphere(new THREE.Vector3(), RAD), h = new THREE.Vector3(); let vel = .22; globe.tile = globe.pick = -1;
  // which page the pointer is on, once the globe is at the front
  globe.find = () => { rr.copy(ray.ray).applyMatrix4(inv.copy(spin.matrixWorld).invert()); if (!rr.intersectSphere(sp, h)) return -1; h.normalize(); return globe.tiles.findIndex(t => { const d = h.dot(t.C); if (d < .7) return false; return Math.abs(h.dot(t.E) / d) < t.hw && Math.abs(h.dot(t.N) / d) < t.hh; }); };
  globe.tick = dt => {
    const on = globe.w > .6 && (coarse ? globe.pick >= 0 : inside); let k = -1; if (coarse) { if (globe.w < .6) globe.pick = -1; k = globe.pick; } else if (on) { ray.setFromCamera(ptr, cam); k = globe.find(); }
    globe.tile = k;
    // a soft spring for each: quick to answer, slow to settle, and it goes back the same way
    const P = popU.value; for (let i = 0; i < 32; i++) { const to = i === k ? 1 : 0; if (P[i] === to && !popV[i]) continue; popV[i] += ((to - P[i]) * 70 - popV[i] * 14.5) * dt; P[i] += popV[i] * dt; if (Math.abs(P[i] - to) < .0005 && Math.abs(popV[i]) < .002) { P[i] = to; popV[i] = 0; } }
    if (flick.v) { vel = flick.v; flick.v = 0; } vel += ((on && k >= 0 ? .015 : .22) - vel) * (1 - Math.exp(-dt * 5)); spin.rotation.y += vel * dt;
  };
}

/* ---------- Workings: a question sheet out of the app, worked through in pencil and then marked ---------- */
const work = thing({ id: 'work', big: .61, x: .812, y: 2.3, z: -4, rot: [-.1, -.34, -.09], gain: [.24, .36], box: [9, 10.3, 1.6], from: [30, 12, 6, -1.4], on: { x: .345, y: .1, z: 7, rot: [-.2, -.27, .05], s: 1.62 } });
{
  const PW = 9, PH = 9 * 1182 / 1035, bend = (x, y) => .012 * x * x + 1.15 * smooth(clamp((x - y - 4.6) / 5.2)) ** 1.5;      // a slight bow, and the bottom corner lifts
  const leaf = curl => { const g = new THREE.PlaneGeometry(PW, PH, 24, 28), p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = bend(x, y) * curl, k = .95 - clamp((bend(x + .3, y - .3) - bend(x, y)) * curl * 1.5, 0, .42); p.setZ(i, z); c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  for (const [x, y, z, r, k] of [[.32, -.2, -.3, -.055, .5], [-.16, -.1, -.15, .035, .66]]) { const m = new THREE.Mesh(leaf(.5), flat(work, { color: new THREE.Color(k, k, k * 1.03), vertexColors: true, side: THREE.DoubleSide }, 'under')); m.position.set(x, y, z); m.rotation.z = r; work.inner.add(still(m)); }
  const now = { uAt: { value: new THREE.Vector2(9, 0) }, uMk: { value: 9 }, uAll: { value: 1 } };
  // the picture holds the sheet twice, blank on the left and finished on the right. Numbers are its pixels
  work.inner.add(still(new THREE.Mesh(leaf(1), flat(work, { map: tex('sheet.webp'), vertexColors: true, side: THREE.DoubleSide }, 'sheet', s => {
    Object.assign(s.uniforms, now);
    s.fragmentShader = 'uniform vec2 uAt; uniform float uMk, uAll;\n' + s.fragmentShader.replace('#include <map_fragment>', `vec2 half0 = vec2(vMapUv.x * .5, vMapUv.y), p = vec2(vMapUv.x * 1035., (1. - vMapUv.y) * 1182.);
 float row = p.y < 160. ? 9. : p.y < 378. ? 0. : p.y < 443. ? 1. : p.y < 508. ? 2. : p.y < 640. ? 3. : 4., mark = row > 8. ? 4. : row > 2.5 ? row - 1. : row;
 float on = p.x > 845. ? step(mark + .5, uMk) * step(.5, abs(row - 2.)) : row > 8. ? 0. : row < uAt.x - .5 ? 1. : row < uAt.x + .5 ? 1. - smoothstep(uAt.y - 5., uAt.y + 3., p.x) : 0.;
 vec4 a = texture2D(map, half0, -.9), b = texture2D(map, half0 + vec2(.5, 0.), -.9); diffuseColor *= mix(a, b, on * uAll);`);
  }))));
  const pen = new THREE.Group(), part = (r0, r1, h, y, o) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, 6), std(work, { roughness: .42, flatShading: true, ...o }, 'pen')); m.position.y = y + h / 2; pen.add(m); };
  part(.008, .05, .16, 0, { color: 0x17171c }); part(.05, .17, .42, .16, { color: 0xd9b382, roughness: .8 }); part(.17, .17, 3.5, .58, { color: 0x6a35d8 }); part(.18, .18, .32, 4.08, { color: 0xb9b9c2, metalness: 1, roughness: .3 }); part(.165, .15, .3, 4.4, { color: 0xe58aa0, roughness: .8 });
  pen.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(.5, .5, .7).normalize()); work.inner.add(pen);
  const ROWS = [[130, 486, 350], [130, 641, 415], [130, 628, 480], [130, 476, 545], [130, 548, 922]], SPEED = 330, HOP = .3, begin = []; let t0 = .7; for (const [a, b] of ROWS) { begin.push(t0); t0 += (b - a) / SPEED + HOP; }
  const DONE = t0 + .35, MARK = .32, HOLD = DONE + 6 * MARK + 5.2, LOOP = HOLD + .9, at = new THREE.Vector3(), to = new THREE.Vector3(); let T = DONE + 2.4, first = true;
  work.tick = dt => {
    T = (T + dt) % LOOP; let r = ROWS.length - 1; while (r > 0 && T < begin[r]) r--; const [a, b, y] = ROWS[r], x = Math.min(b, a + Math.max(0, T - begin[r]) * SPEED), busy = T > .4 && T < DONE - .35;
    now.uAt.value.set(T < begin[0] ? 0 : r, T < begin[0] ? 0 : x); now.uMk.value = T < DONE ? 0 : (T - DONE) / MARK; now.uAll.value = T > HOLD ? 1 - smooth(clamp((T - HOLD) / .7)) : 1;
    if (busy) { const k = x < b && T >= begin[r] ? 1 : 0, next = !k && r < ROWS.length - 1 && T > begin[r] ? ROWS[r + 1] : null, X = next ? next[0] : x, Y = (next ? next[2] : y) + k * Math.sin(T * 27) * 13; to.set((X / 1035 - .5) * PW, (.5 - Y / 1182) * PH, 0); to.z = bend(to.x, to.y) + .02 + (k ? 0 : .3); }
    else to.set(3.95, -2.05, 1.5 + Math.sin(T * 1.3) * .1);
    if (first) { at.copy(to); first = false; } else at.lerp(to, 1 - Math.exp(-dt * (busy ? 24 : 5))); pen.position.copy(at);
  };
}

/* ---------- The metal limit: its layers ---------- */
const metal = thing({ id: 'metal', x: .285, y: -8.6, z: -3, rot: [-.95, 0, .78], gain: [.4, .5], box: [4.4, 4.4, 4], from: [-8, 24, 0, 2], on: { x: .33, y: -.4, z: 4, rot: [-.98, 0, .78], s: 2.4 } });
{
  const M = new THREE.Matrix4(), m = new THREE.InstancedMesh(new RoundedBoxGeometry(4.2, 4.2, .16, 2, .06), std(metal, { roughness: .55, envMapIntensity: .4 }, 'plate', s => { s.vertexShader = 'varying vec3 vB;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vB = vec3(position.xy, normal.z);'); s.fragmentShader = 'varying vec3 vB;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'float ed = max(abs(vB.x), abs(vB.y)), wd = fwidth(ed) * .9 + .008; if (vB.z > .5) outgoingLight = mix(outgoingLight, vec3(.72), 1. - smoothstep(0., wd, abs(ed - 2.055))); #include <opaque_fragment>'.replace(' #include', '\n#include')); }), 7); m.frustumCulled = false; metal.inner.add(still(m));
  for (let i = 0; i < 7; i++) m.setColorAt(i, new THREE.Color(i ? 0x1b1b1f : 0xc85a04));
  const tags = [...document.querySelectorAll('#plates span')], v3 = new THREE.Vector3(); let shownT = -1;
  metal.tags = () => { const o = metal.show ? clamp((metal.w - .7) / .3) * (1 - clamp(metal.p * 9)) : 0; if (o !== shownT) { shownT = o; $('#plates').style.opacity = o; } if (!o) return; const d = metal.gap; tags.forEach((e, i) => { v3.set(2.1, -2.1, (i - 3) * d).applyMatrix4(metal.inner.matrixWorld).project(cam); e.style.transform = 'translate(' + ((v3.x + 1) / 2 * VW + (tall ? 9 : 18)).toFixed(1) + 'px,' + ((1 - v3.y) / 2 * H).toFixed(1) + 'px) translateY(-50%)'; }); };
  // on the way to the list each plate leaves the stack, turns to face you and lands as one of the first rows, which then shows in its place
  const rows = [...document.querySelectorAll('.stack .s')], head = $('#projects h2'), stack = $('.stack'), page = $('#projects'), name = $('body>header'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const A = new THREE.Matrix4(), B = new THREE.Matrix4(), P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), Q0 = new THREE.Quaternion(), S0 = new THREE.Vector3(), one = new THREE.Vector3(), PS = new THREE.Vector3(), QS = new THREE.Quaternion(), S1 = new THREE.Vector3(), up = new THREE.Vector3(), C0 = new THREE.Color(), C1 = new THREE.Color(0x030303), GREY = new THREE.Color(0x1b1b1f), HOT = new THREE.Color(0xc85a04);
  const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; let set = -1, T = 0; metal.p = 0;
  metal.land = p => {
    if (calm) p = p > 0 ? 1 : 0; metal.p = calm ? 0 : p; if (p === set) return; set = p;
    page.style.background = p < 1 ? 'transparent' : ''; stack.style.borderColor = p < .86 ? 'transparent' : ''; head.style.opacity = clamp((p - .12) / .3); head.style.transform = p < 1 ? 'translateY(' + (1 - ease(clamp((p - .05) / .5))) * 46 + 'px)' : ''; name.style.opacity = 1 - clamp((p - .3) / .3); name.style.pointerEvents = p > .5 ? 'none' : '';
    rows.forEach((e, r) => { e.style.opacity = r < 7 ? metal.seen(r, p) : clamp((p - .86 - (r - 7) * .012) / .08); });
  };
  metal.turn = p => ease(clamp((p - .03) / .5));                                       // the stack turns to face you, as one, into the first card
  metal.deal = (r, p) => r ? 1 - Math.pow(1 - clamp((p - .56 - r * .034) / .24), 3) : 1;   // then the rest slide out from under it
  metal.seen = (r, p) => r ? clamp((metal.deal(r, p) - .82) / .17) : clamp((p - .47) / .1);
  metal.tick = dt => {
    T += dt; const p = metal.p, d = metal.gap = .42 + .1 * Math.sin(T * 1.1) * (1 - metal.open * .7) + metal.open * .3;
    if (!p) { for (let i = 0; i < 7; i++) m.setMatrixAt(i, M.makeTranslation(0, 0, (i - 3) * d)); if (metal.lit) { metal.lit = false; for (let i = 0; i < 7; i++) m.setColorAt(i, i ? GREY : HOT); m.instanceColor.needsUpdate = true; } m.instanceMatrix.needsUpdate = true; return; }
    metal.lit = true; metal.g.updateMatrixWorld(true); cam.updateMatrixWorld(); B.copy(metal.inner.matrixWorld).invert(); metal.inner.matrixWorld.decompose(PS, QS, S0);
    const k = metal.turn(p), D0 = CZ - 2, b0 = rows[0].getBoundingClientRect(); Q0.copy(QS).slerp(cam.quaternion, k); up.set(0, 0, 1).applyQuaternion(Q0);
    for (let i = 0; i < 7; i++) {
      const r = 6 - i, j = metal.deal(r, p), b = r && j ? rows[r].getBoundingClientRect() : b0, t = mix(b0.top, b.top, j), h = mix(b0.height, b.height, j), off = (i - 3) * mix(d * S0.x, .09, k), D = D0 - (i - 3) * .09, px = VH / H * D / CZ;
      P1.set((b0.left + b0.width / 2 - VW / 2) * px, (H / 2 - t - h / 2) * px, -D0 + Math.sin(Math.PI * k) * 3.5).applyMatrix4(cam.matrixWorld);
      one.set(b0.width * px / 4.2, h * px / 4.2, .12); const landed = metal.seen(r, p) >= 1;
      m.setMatrixAt(i, A.compose(P0.copy(PS).lerp(P1, k).addScaledVector(up, off), Q0, landed ? P1.set(0, 0, 0) : S1.copy(S0).lerp(one, k)).premultiply(B));
      m.setColorAt(i, C0.copy(i ? GREY : HOT).lerp(C1, i ? clamp((k - .35) / .6) : clamp((j - .25) / .6)));
    }
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
  };
}

/* ---------- the page: every project has a section of its own; scrolling to it brings its thing to the front ---------- */
const secs = [...document.querySelectorAll('#tour section')], tour = secs.map(s => things.find(t => t.id === s.dataset.id)), info = secs.map(s => s.firstElementChild), list = $('#projects');
secs.forEach((s, i) => { const t = tour[i]; t.url = s.querySelector('a.go').href; t.name = s.dataset.name; t.line = s.querySelector('p').textContent; t.c = s.style.getPropertyValue('--c'); });
let H = innerHeight, tops = [], secH = 1, listTop = 1e9, sy = scrollY;
const measure = () => { H = coarse ? canvas.clientHeight || innerHeight : innerHeight; tops = secs.map(s => s.offsetTop); secH = secs[0].offsetHeight; listTop = list.offsetTop; };

/* ---------- the cursor: drawn by the system from our own picture, so it never lags. Black with a white edge, the other way round on anything you can click ---------- */
const root = document.documentElement, ARROW = 'M5.2 4.2 25.6 11.7C26.7 12.1 26.6 13.6 25.5 13.9L17 16.4C16.7 16.5 16.5 16.7 16.4 17L13.9 25.5C13.6 26.6 12.1 26.7 11.7 25.6L4.2 5.2C4 4.6 4.6 4 5.2 4.2Z';
const arrow = on => { const svg = s => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + 32 * s + '" height="' + 32 * s + '" viewBox="0 0 32 32"><filter id="f" x="-30%" y="-30%" width="170%" height="170%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-opacity=".55"/></filter><path filter="url(#f)" d="' + ARROW + '" fill="' + (on ? '#fff' : '#0b0b0c') + '" stroke="' + (on ? '#0b0b0c' : '#fff') + '" stroke-width="' + (on ? 1.2 : 1.5) + '" stroke-linejoin="round"/></svg>') + '")'; return 'image-set(' + svg(1) + ' 1x,' + svg(2) + ' 2x) 4 4, '; };
const CUR = arrow(false) + 'default', HAND = arrow(true) + 'pointer', point = c => { root.style.setProperty('--cur', c ? HAND : CUR); }; root.style.setProperty('--hand', HAND); point(null);

/* ---------- the scrollbar: a stop for each project ---------- */
const rail = $('#rail'), thumb = rail.querySelector('i'), tip = rail.querySelector('b'), stops = [], ticks = []; let railH = 1, grab = false;
const spot = i => i < -1 ? 0 : i < 0 ? H * .78 : i < secs.length ? tops[i] + secH * .17 : listTop;
[-2, -1, ...secs.keys(), secs.length].forEach(i => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', i < -1 ? 'Sayer' : i < 0 ? 'Everything' : i < secs.length ? tour[i].name : 'Projects'); b.onclick = () => scrollTo(0, spot(i)); rail.append(b); stops.push([i, b]); });
const layRail = () => { railH = rail.clientHeight; stops.forEach(([, b], k) => { b.style.top = k / (stops.length - 1) * railH + 'px'; }); }, along = y => { let k = 0; while (k < stops.length - 2 && y > spot(stops[k + 1][0])) k++; const a = spot(stops[k][0]), z = spot(stops[k + 1][0]); return (k + clamp((y - a) / Math.max(1, z - a))) / (stops.length - 1); }, back = u => { const f = clamp(u) * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(f)); return mix(spot(stops[k][0]), spot(stops[k + 1][0]), f - k); };
rail.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; grab = true; rail.setPointerCapture(e.pointerId); drag(e); e.preventDefault(); });
const drag = e => { if (grab) scrollTo(0, back((e.clientY - rail.getBoundingClientRect().top) / railH)); }; rail.addEventListener('pointermove', drag); rail.addEventListener('pointerup', () => { grab = false; }); rail.addEventListener('pointercancel', () => { grab = false; });
// a ruler with a long mark for each stop. Marks reach out towards where you are and towards the cursor, and the name follows the cursor
for (let j = 0; j <= (stops.length - 1) * 4; j++) { const e = document.createElement('s'); e.style.top = j / (stops.length - 1) * 25 + '%'; rail.prepend(e); ticks.push(e); }
let near = -2, py = 0, pt = 0, pv = 0, pon = false, was2 = '', named = -1;
rail.addEventListener('pointermove', e => { pt = clamp(e.clientY - rail.getBoundingClientRect().top, 0, railH); if (!pon) { pon = true; if (pv < .02) py = pt; } }); rail.addEventListener('pointerleave', () => { if (!grab) pon = false; }); rail.addEventListener('pointerup', e => { if (!rail.matches(':hover')) pon = false; });
function slide(y) {
  if (tall) return; const a = along(y) * railH; py += (pt - py) * .28; pv += ((pon ? 1 : 0) - pv) * .16; if (pv < .004) pv = 0;
  const key = a.toFixed(1) + '|' + py.toFixed(1) + '|' + pv.toFixed(2) + '|' + railH; if (key === was2) return; was2 = key;
  thumb.style.transform = 'translateY(' + a.toFixed(2) + 'px)';
  ticks.forEach((e, j) => { const u = j / (ticks.length - 1) * railH, d = (u - a) / 24, p = (u - py) / 30, k = Math.max(Math.exp(-d * d), pv * .85 * Math.exp(-p * p)), w = j % 4 ? 7 : 15; e.style.transform = 'scaleX(' + ((w + (34 - w) * .8 * k) / 34).toFixed(3) + ')'; e.style.opacity = ((j % 4 ? .26 : .62) + (j % 4 ? .5 : .38) * k).toFixed(3); });
  const m = Math.round(py / railH * (stops.length - 1)); if (m !== named && stops[m]) { named = m; tip.textContent = stops[m][1].getAttribute('aria-label'); } tip.style.opacity = pv.toFixed(2); tip.style.transform = 'translate(' + ((1 - pv) * 8).toFixed(1) + 'px,' + py.toFixed(1) + 'px)';
  let k = 0, d = 1e9; for (const [i] of stops) { const q = Math.abs(spot(i) - y); if (q < d) { d = q; k = i; } } if (k !== near) { near = k; rail.style.setProperty('--c', tour[k] ? tour[k].c : '#fff'); for (const [i, b] of stops) b.classList.toggle('on', i === k); }
}

/* ---------- the project list: the one you're on slides open ---------- */
{
  const S = [...document.querySelectorAll('.stack .s')], o = S.map((_, i) => +!i), v = S.map(() => 0); let cur = 0, on = false, t0 = 0;
  const step = now => { const dt = Math.min(.033, (now - t0) / 1000 || .016); t0 = now; let busy = false; for (let i = 0; i < S.length; i++) { const to = i === cur ? 1 : 0; if (o[i] === to && !v[i]) continue; v[i] += ((to - o[i]) * 170 - v[i] * 26) * dt; o[i] += v[i] * dt; if (Math.abs(to - o[i]) < .002 && Math.abs(v[i]) < .02) { o[i] = to; v[i] = 0; } else busy = true; S[i].style.setProperty('--o', o[i].toFixed(4)); } if (busy) requestAnimationFrame(step); else on = false; };
  const open = i => { if (i === cur) return; S[cur].classList.remove('on'); cur = i; S[i].classList.add('on'); if (!on) { on = true; t0 = performance.now(); requestAnimationFrame(step); } };
  S.forEach((e, i) => { e.addEventListener('pointerenter', () => open(i)); e.addEventListener('focusin', () => open(i)); });
}

/* ---------- pointer ---------- */
const ptr = new THREE.Vector2(), soft = new THREE.Vector2(), ray = new THREE.Raycaster(), lr = new THREE.Ray(), bx = new THREE.Box3(), hp = new THREE.Vector3(); let inside = false, hot = null, moved = true, overGui = false;
let tx = 0, down0 = null; const flick = { v: 0 };
addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; tx = e.clientX; down0 = [e.clientX, e.clientY]; }, { passive: true });
addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') ptr.set(0, 0); }, { passive: true }); addEventListener('pointercancel', e => { if (e.pointerType !== 'mouse') ptr.set(0, 0); }, { passive: true });
addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') { flick.v = (e.clientX - tx) / VW * 26; tx = e.clientX; if (down0) ptr.set(clamp((e.clientX - down0[0]) / VW * 2.4, -1, 1), 0); return; } ptr.set(e.clientX / VW * 2 - 1, 1 - e.clientY / innerHeight * 2); inside = !e.target.closest('body>header,a,#projects,#rail'); overGui = !!e.target.closest('#gui'); moved = true; }, { passive: true });
document.addEventListener('pointerleave', () => { inside = false; ptr.set(0, 0); });
function tapped(e) {
  if (e.target.closest('a,button,#projects,body>header')) return; const keep = ptr.clone(); ptr.set(e.clientX / VW * 2 - 1, 1 - e.clientY / H * 2); ray.setFromCamera(ptr, cam);
  if (globe.w > .6) { const k = globe.find(); if (k >= 0 && k === globe.tile) location.href = SITE + pages[k][0] + '/'; globe.pick = globe.tile = k; }
  else if (s0 < .3 && I > .9) { overGui = false; const t = pick(); if (t) scrollTo({ top: spot(tour.indexOf(t)), behavior: 'smooth' }); }
  ptr.copy(keep);
}
const SITE = 'https://sayer.pages.dev/';
const visit = (e, blank) => { if (coarse) return tapped(e); if (e.composedPath().includes($('#gui'))) return; const pg = globe.w > .6 && globe.tile >= 0 ? pages[globe.tile] : null; if (pg && !e.target.closest('a,body>header,#projects,#rail')) { const u = SITE + pg[0] + '/'; if (blank || e.ctrlKey || e.metaKey) open(u, '_blank'); else location.href = u; return; } if (!hot || e.target.closest('a,body>header,#projects,#gui,#rail')) return; if (blank || e.ctrlKey || e.metaKey) open(hot.url, '_blank'); else location.href = hot.url; };
addEventListener('click', e => visit(e)); addEventListener('auxclick', e => { if (e.button === 1) visit(e, true); });

/* ---------- where a link goes: a small card over the cursor instead of the browser's strip in the corner. The address is only set aside while a mouse is on the link ---------- */
if (!coarse) {
  const card = $('#where'); let link = null, lang = null, w = 0;     // lang: a language icon, which gets its name in the same card
  const back = () => { if (link) { link.setAttribute('href', link.dataset.h); link = null; card.classList.remove('on'); } };
  const move = e => { if (!link && !lang) return; const h = card.offsetHeight, y = e.clientY - h - 14; card.style.transform = 'translate(' + clamp(e.clientX - w / 2, 10, innerWidth - w - 10).toFixed(1) + 'px,' + (y < 8 ? e.clientY + 30 : y).toFixed(1) + 'px)'; };
  addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return; const l = e.target.closest && e.target.closest('img[src*="/lang-"]');
    if (l !== lang) { if (lang) card.classList.remove('on'); lang = l; if (l) { back(); card.textContent = l.alt; w = card.offsetWidth; card.classList.add('on'); move(e); return; } }
    const a = e.target.closest && e.target.closest('a'); if (a === link) return; back(); if (!a || !a.hasAttribute('href') || a.getAttribute('href')[0] === '#') return;
    link = a; a.dataset.h = a.getAttribute('href'); card.textContent = a.href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); a.removeAttribute('href'); w = card.offsetWidth; card.classList.add('on'); move(e);
  });
  addEventListener('pointermove', move, { passive: true }); document.addEventListener('pointerleave', () => { back(); lang = null; card.classList.remove('on'); }); addEventListener('blur', back); addEventListener('pagehide', back); addEventListener('scroll', () => card.classList.remove('on'), { passive: true }); addEventListener('pointermove', () => { if (link || lang) card.classList.add('on'); }, { passive: true });
  // the right button gets the real link back, so its menu is the usual one
  addEventListener('mousedown', e => { if (e.button === 2) back(); else if (e.button === 1 && link) e.preventDefault(); }, true);
  const visitLink = (e, blank) => { const a = e.target.closest('a'); if (!a || a !== link) return; e.preventDefault(); const u = new URL(a.dataset.h, location.href).href; if (blank || e.ctrlKey || e.metaKey || e.shiftKey) window.open(u, '_blank', 'noopener'); else { back(); location.href = u; } };
  addEventListener('click', e => visitLink(e), true); addEventListener('auxclick', e => { if (e.button === 1) visitLink(e, true); }, true);
}

/* ---------- size, and a pixel ratio the machine can hold ---------- */
var from, I; let half = 20, ratio = +q.get('ratio') || Math.min(devicePixelRatio || 1, coarse ? 2 : 1.5, Math.max(1, Math.sqrt(4.2e6 / (VW * innerHeight)))), sum = 0, seen = 0, bad = 0, good = 0, best = 1 / 60; const top = ratio; const lock = q.has('ratio');
let wide = 0; var lift = 0; function size(e) { VW = canvas.clientWidth || innerWidth; if (e && coarse && wide === VW) return; wide = VW; tall = isTall(); lift = coarse && tall ? (1 - Math.min(1, innerHeight / (canvas.clientHeight || innerHeight))) * VH * .36 : 0; document.documentElement.classList.toggle('tall', tall); const ch = coarse ? canvas.clientHeight || innerHeight : innerHeight; R.setPixelRatio(ratio); R.setSize(VW, ch, false); cam.aspect = VW / ch; cam.updateProjectionMatrix(); half = VH / 2 * cam.aspect; measure(); layRail(); if (from) place(); }
addEventListener('resize', size); size(); new ResizeObserver(() => size(1)).observe(canvas); addEventListener('pageshow', () => size(1)); document.fonts.ready.then(() => { measure(); layRail(); });

/* ---------- the opening: the name and the line stay until you scroll; scrolling flies everything in, and back out ---------- */
const h1 = $('body>header h1'), nav = $('body>header nav'), line = $('#line'), cue = $('#cue'); from = null; I = 0; let was = -1;
const place = () => { const t = h1.style.transform; h1.style.transform = 'none'; const r = h1.getBoundingClientRect(); h1.style.transform = t; from = { x: VW / 2 - (r.left + r.width / 2), y: H * (tall ? .36 : .4) - (r.top + r.height / 2), s: Math.min(3.4, VW * .74 / r.width) - 1 }; was = -1; };
function opening(s) {
  cue.style.opacity = Math.min(clamp(1 - s * 5), Math.max(clamp(1 - sy / H * 9), clamp((sy / (H * .55) - .95) * 20))); cue.style.transform = 'translate(-50%,' + (Math.sin(T * 3.2) * 4).toFixed(1) + 'px)';
  I = clamp(sy / (H * .55)); if (I === was) return; was = I;
  const k = Math.pow(1 - I, 2.2); h1.style.transform = k ? 'translate(' + from.x * k + 'px,' + from.y * k + 'px) scale(' + (1 + from.s * k) + ')' : ''; line.style.opacity = clamp(1 - I * 2.6); line.style.transform = 'translate(-50%,' + -I * 60 + 'px)'; line.style.visibility = I > .45 ? 'hidden' : ''; nav.style.opacity = clamp((I - .55) / .35); nav.style.pointerEvents = I > .6 ? '' : 'none'; canvas.style.visibility = I ? '' : 'hidden';
}

/* ---------- each frame ---------- */
for (const t of things.slice()) if (!tour.includes(t)) { scene.remove(t.g); things.splice(things.indexOf(t), 1); }   // an older copy of the page may not know the newest one
const order = things.slice(); for (const t of things) t.show = true;
const ez = u => 1 - Math.pow(1 - u, 4); let last = 0, T = 0, n = 0, shown = null;
let s0 = 0;                        // by where things rest, not by what happens to be raised right now
function pick() {
  if (overGui) return sunset;
  ray.setFromCamera(ptr, cam); let d = 1e9, f = null;
  for (const t of things) { if (!t.g.visible || t.dim.value < .1) continue; lr.copy(ray.ray).applyMatrix4(t.inv.copy(t.inner.matrixWorld).invert()); bx.min.set(-t.box[0] / 2, -t.box[1] / 2, -t.box[2] / 2); bx.max.set(t.box[0] / 2, t.box[1] / 2, t.box[2] / 2); if (t.ball ? lr.intersectSphere(new THREE.Sphere(new THREE.Vector3(), t.ball), hp) : lr.intersectBox(bx, hp)) { const z = s0 > .3 ? -t.w : -t.z; if (z < d) { d = z; f = t; } } }
  return f;
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000; last = now; const dt = clamp(raw, 0, .05);
  sy += (scrollY - sy) * (1 - Math.exp(-dt * 10)); if (Math.abs(scrollY - sy) < .3) sy = scrollY;
  slide(sy); if (sy >= listTop - 2) { metal.land(1); live.rest(false); if (sunset.dom && $('#sg').classList.contains('on')) $('#sg').classList.remove('on'); return; }                                    // the list covers it all: draw nothing
  T += dt; n++;
  // hold the screen's own rate; if this machine really can't, draw fewer pixels, and go back up when it can
  if (T > 4 && raw < .1 && !lock) { sum += raw; if (++seen === 90) { const a = sum / 90; best = Math.min(best, Math.max(a, 1 / 165)); if (a > Math.max(best * 1.3, .0145)) { if (++bad >= 2 && ratio > .65) { ratio = Math.max(.65, ratio - .12); size(); bad = 0; good = -6; } } else { bad = 0; if (++good >= 6 && ratio < top) { ratio = Math.min(top, ratio + .1); size(); good = -12; } } sum = seen = 0; } }
  const k = 1 - Math.exp(-dt * 5.5); soft.x += (ptr.x - soft.x) * k; soft.y += (ptr.y - soft.y) * k;
  cam.position.set(soft.x * 1.5, soft.y, CZ); cam.lookAt(soft.x * .35, soft.y * .25, 0);
  // where on the tour: 0 is everything together, then a project each, then the list
  const at = clamp((sy - tops[0] + H * .5) / secH + .5, 0, secs.length + 1), whole = Math.floor(at), s = whole + smooth(clamp((at - whole - .22) / .56)), away = Math.min(1, s); s0 = s;
  if (n % 3 === 0 && (moved || n % 12 === 0)) { const next = inside && I > .97 ? pick() : null; moved = false; if (next !== hot) { hot = next; point(hot ? hot.c : null); if (hot) { label.firstChild.textContent = hot.name; label.lastChild.textContent = hot.line; } } }
  opening(s); const lp = clamp((sy - listTop + H) / (H * .92)); metal.land(lp);
  const fit = Math.min(1, half / 19), kf = 1 - Math.exp(-dt * 7);
  for (let i = 0; i < tour.length; i++) {
    const t = tour[i], wi = clamp(1 - Math.abs(s - i - 1)), w = t.w = metal.p && t === metal ? 1 : wi, over = t === hot && s < .3 ? 1 : 0, seen = (wi > .5 ? (wi - .5) * 2 : 0) * (1 - clamp((sy - tops[i] - secH + H) / (H * (tall ? .26 : .17)))); info[i].style.opacity = seen; info[i].style.visibility = seen > .004 ? 'visible' : 'hidden';       // gone before it slides under the name
    const show = I > 0 && (away < .985 || w > .015); t.g.visible = t.show = show; if (t.rest) t.rest(show); if (!show) { t.focus = 0; continue; }
    const f = t.focus += (over - t.focus) * kf; t.open += (Math.max(over, w) - t.open) * kf;
    t.dim.value += ((hot && hot !== calc && !over && s < .3 ? .42 : 1) * Math.max(w, 1 - away * 1.15) - t.dim.value) * (s > 0 ? 1 : kf);
    const u = 1 - Math.pow(1 - clamp(I * 1.46 - i * .06), 2.4), v = 1 - u, TM = tall ? TALL[t.id].m : null, TO = tall ? TALL[t.id].o : null, bz = tall ? TM[2] : t.z, br = tall ? TM[3] : t.rot, c = 1 - bz / CZ, X = tall ? TM[0] : t.x * half * c, Y = tall ? TM[1] : t.y * c, o = tall ? { x: TO[0], y: TO[1] + lift, z: TO[2], rot: TO[3], s: TO[4] * (1 + (clamp(half / 5.1, 1, 1.3) - 1) * TO[5]) } : t.on, oc = 1 - o.z / CZ, fs = tall ? .55 : 1, out = away * 1.1, e = w;
    const zf = mix(bz, 15, f), fr = (CZ - zf) / (CZ - bz), px = mix(X * fr * (1 - f * .08) + (X + Math.sign(t.x) * 9) * out, tall ? o.x : o.x * half * oc, e), py = mix(Y * fr * (1 - f * (t.pull || .08)) + Y * out, o.y, e), pz = mix(zf - 16 * out, o.z, e);
    t.g.position.set(px + t.from[0] * v * fs, py + Math.sin(T * .7 + t.seed) * .16 * fs + t.from[1] * v * (tall ? .8 : 1), pz + t.from[2] * v); t.g.scale.setScalar(tall ? mix(TM[4], o.s, e) : fit * mix(fr * (1 + .1 * f) * (t.big || 1), o.s, e));
    const gx = t.gain[0] * (1 + f * .5), gy = t.gain[1] * (1 + f * .5), h = 1 - f * .45;
    t.inner.rotation.set(mix(br[0] * h, o.rot[0], e) - soft.y * gx + Math.sin(T * .53 + t.seed) * .025, mix(br[1] * h, o.rot[1], e) + soft.x * gy + Math.cos(T * .47 + t.seed) * .035 + t.from[3] * v + (1 - e) * out * .9 * Math.sign(t.x), mix(br[2] * h, o.rot[2], e));
    if (t.tick) t.tick(dt);
  }
  sunset.dom(); metal.tags(); const pg = globe.w > .6 && globe.tile >= 0 ? pages[globe.tile] : null; if (pg) { label.firstChild.textContent = pg[1]; label.lastChild.textContent = ''; point('#fff'); shown = pg; } else if (shown) { shown = null; if (hot) { label.firstChild.textContent = hot.name; label.lastChild.textContent = hot.line; } point(hot ? hot.c : null); }
  label.classList.toggle('on', !!pg || (!!hot && s < .3 && !overGui));
  if (pg && coarse) { label.style.transform = 'translate(' + (VW - label.offsetWidth) / 2 + 'px,' + (H * .055 + 70) + 'px)'; } else if (pg || (hot && s < .3)) { const w = label.offsetWidth, x = (ptr.x + 1) / 2 * VW, y = (1 - ptr.y) / 2 * H; label.style.transform = 'translate(' + Math.min(VW - w - 20, x + 20) + 'px,' + Math.min(H - label.offsetHeight - 16, y + 22) + 'px)'; }
  // each thing is drawn in a layer of its own, back to front, so none can cut into another; the one under the cursor goes last
  R.info.reset(); R.clear(); for (const t of things) t.key = t.z + (t.focus > .12 ? 100 : 0) + t.w * 200; order.sort((a, b) => a.key - b.key);
  for (const t of order) { if (!t.show) continue; for (const o of things) o.g.visible = o === t; R.clearDepth(); R.render(scene, cam); }
  for (const t of things) t.g.visible = t.show;
}
Promise.all(jobs).then(() => Promise.all(jobs)).then(async () => { play(0); await Promise.race([R.compileAsync(scene, cam), new Promise(r => setTimeout(r, 4000))]); document.body.classList.add('ready'); measure(); layRail(); sy = scrollY; document.body.classList.add('go'); place(); last = performance.now(); requestAnimationFrame(frame); }).catch(e => { console.error(e); location.replace('/A'); });
document.addEventListener('visibilitychange', () => { last = performance.now(); if (live.rest) live.rest(!document.hidden && live.show); });
if (q.has('at')) { const go = () => { const i = +q.get('at'); scrollTo(0, spot(i > secs.length ? secs.length : i - 1)); }; addEventListener('load', () => { const t = setInterval(() => { if (document.body.classList.contains('go')) { clearInterval(t); go(); setTimeout(go, 700); } }, 100); }); addEventListener('error', e => { document.title = 'ERR'; line.style.cssText += ';visibility:visible!important;opacity:1!important'; line.textContent = e.message; }); }
if (q.has('test')) window.__t = { things, film, R, get ratio() { return ratio; }, get T() { return T; } };
