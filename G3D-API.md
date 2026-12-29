# G3D — the 3D renderer (assets/js/g3d.js)

WebGL2, no dependencies. Polygons with a depth buffer. Verified working.
Load with: `<script src="/assets/js/g3d.js"></script>`

## Setup
```js
var r = G3D.create(canvasEl);        // null if WebGL2 is unavailable — handle it
r.resize();                          // call each frame; sizes to CSS box at DPR<=1.75
r.camera([x,y,z], [lookAtX,y,z], 40);// eye, target, fov degrees
r.clear(0.008, 0.008, 0.011);        // near-black
```

## Meshes (build once, reuse — they cache their VAO on first draw)
```js
G3D.box(w, h, d)                     // flat-shaded cuboid
G3D.radial(rBottom, rTop, h, seg)    // cylinder / cone / truncated cone, SMOOTH normals
G3D.sphere(r, seg)                   // smooth normals
```
`seg` defaults to 20. Use 20–28 for anything the player looks at closely.

## Drawing
```js
r.draw(mesh, [x,y,z], rotY, scale, [cr,cg,cb], glow, alpha);
```
- `scale` is a number or `[sx,sy,sz]`
- colour components are 0..1
- `glow` 0..1 adds emissive (use for cores, projectiles, hit flashes)
- `alpha` < 1 for ghosts/range indicators (depth test is on, blending is standard)

## Picking (click-to-place)
```js
var p = r.pick(evt.clientX, evt.clientY);   // -> [x, 0, z] on the ground plane, or null
```

## Shading
One directional key + fill + specular + a fresnel rim, so solids read as cut glass
and match the glass objects elsewhere on the site. You control only colour/glow/alpha.

## Smoothness — this matters
The user explicitly asked for it to feel as smooth as the floating glass icons.
- Drive ALL motion from a delta time, never from frame counts.
- Interpolate: enemies move along the path continuously, turrets rotate toward their
  target over time rather than snapping, projectiles travel rather than teleporting.
- Add gentle idle motion (a slow bob/rotation on tower cores) so the board is alive.
- Keep the draw call count sane (a few hundred max) and build meshes once, outside the loop.
