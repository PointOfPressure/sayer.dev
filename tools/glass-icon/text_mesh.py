"""The word as a mesh for the homepage's own renderer (assets/js/orrery.js).

    ~/opt/blender-4.5.14-linux-x64/blender -b -P text_mesh.py -- OUT.bin [TEXT]

Geist Bold, extruded and bevelled, triangulated, centred and scaled to a width
of 1 with the reading face towards +z. Written as one small binary: two
uint32 counts (vertices, indices), int16 positions (times 32767, so +-1 is the
range and the word, width 1, sits in +-0.5), int8 normals (times 127), padded to
four bytes, then uint16 indices. The renderer reads both as normalised. Normals are the shading normals Blender computes with smooth by angle,
so the bevel is round and the faces stay flat.
"""
import bpy, bmesh, sys, os, struct, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "text.bin")
TEXT = argv[1] if len(argv) > 1 else "Apps"
HERE = os.path.dirname(os.path.abspath(__file__))

bpy.ops.wm.read_factory_settings(use_empty=True)
cu = bpy.data.curves.new("t", "FONT")
cu.body = TEXT
cu.font = bpy.data.fonts.load(os.path.join(HERE, "Geist-Bold.ttf"))
cu.align_x = "CENTER"; cu.align_y = "CENTER"
cu.space_character = 1.06
cu.extrude = 0.075
cu.bevel_depth = 0.012
cu.bevel_resolution = 2
cu.resolution_u = 6
ob = bpy.data.objects.new("t", cu)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
bpy.ops.object.convert(target="MESH")
ob = bpy.context.view_layer.objects.active
me = ob.data
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(me); bm.free()
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))

# bounds -> centre and width 1
xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
cx, cy, cz = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (min(zs) + max(zs)) / 2
k = 1 / (max(xs) - min(xs))

# one vertex per distinct (position, shading normal): corners take their normal
# from the face they belong to, which keeps flat faces flat and the bevel round
me.calc_loop_triangles()
key, pos, nrm, idx = {}, [], [], []
for tri in me.loop_triangles:
    for li in tri.loops:
        lp = me.loops[li]; v = me.vertices[lp.vertex_index].co
        n = tri.split_normals[list(tri.loops).index(li)]
        p = ((v.x - cx) * k, (v.y - cy) * k, (v.z - cz) * k)
        kk = (round(p[0], 5), round(p[1], 5), round(p[2], 5), round(n[0], 3), round(n[1], 3), round(n[2], 3))
        if kk not in key:
            key[kk] = len(pos); pos.append(p); nrm.append((n[0], n[1], n[2]))
        idx.append(key[kk])
assert len(pos) < 65536, len(pos)
with open(OUT, "wb") as f:
    f.write(struct.pack("<II", len(pos), len(idx)))
    q = lambda v, m: max(-m, min(m, int(round(v * m))))
    for p in pos: f.write(struct.pack("<3h", *[q(c, 32767) for c in p]))
    for n in nrm: f.write(struct.pack("<3b", *[q(c, 127) for c in n]))
    pad = (-(8 + len(pos) * 9)) % 4
    f.write(b"\0" * pad)
    f.write(struct.pack("<%dH" % len(idx), *idx))
print("wrote", OUT, len(pos), "vertices", len(idx) // 3, "triangles",
      "height", round((max(ys) - min(ys)) * k, 4), "depth", round((max(zs) - min(zs)) * k, 4))
