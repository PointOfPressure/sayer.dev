"""A word in the same glass as the site icon, for a page heading, in Cycles.

    ~/opt/blender-4.5.14-linux-x64/blender -b -P glass_word.py -- OUT.png 2400 900 256

TEXT in the environment is the word (Apps by default). The film is
transparent and so is the glass to the film, so the PNG carries alpha and the
word sits over whatever the page draws behind it: only the glass's own
reflections and edges are opaque.

Built from glass_s.py; what follows is that script's note.

For the Apps heading (23 Oct 2026): DEPTH=0.05 BEVEL=0.006 ENV=1.3 KEY=20 DENS=0.6, 2400 900 256.

The defaults are the look picked on 21 Oct 2026 (pick-2048.png, about 2.5 min
on the 1660 Super). ROT, ENV, KEY and SAT in the environment override them.
The site icons are this scaled down with Lanczos into src/static.

Black to the camera, a studio everywhere else: the glass has something to
reflect and refract, and the background stays the icon's pure black. AgX
rolls highlights off instead of clipping them to flat white.
"""
import bpy, math, sys, os
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0] if argv else "glass_s.png")
W = int(argv[1]) if len(argv) > 1 else 2400
H = int(argv[2]) if len(argv) > 2 else 900
SAMPLES = int(argv[3]) if len(argv) > 3 else 256
TEXT = os.environ.get("TEXT", "Apps")
HERE = os.path.dirname(os.path.abspath(__file__))
# Geist Bold (OFL, Vercel), not Inter: Inter has an ink trap where a bowl meets
# its stem, and through clear glass that notch showed as the letter cutting
# into itself. Geist joins its strokes clean.
FONT = os.environ.get("FONT", os.path.join(HERE, "Geist-Bold.ttf"))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- the S ----------
curve = bpy.data.curves.new("S", "FONT")
curve.body = TEXT
curve.font = bpy.data.fonts.load(FONT)
curve.align_x = "CENTER"
curve.align_y = "CENTER"
curve.extrude = float(os.environ.get("DEPTH", "0.08"))
# a word needs air between its letters once it has depth, or they cut into each other
curve.space_character = 1.1
# a small bevel: the edges stay crisp but are round enough to catch a line of light
curve.bevel_depth = float(os.environ.get("BEVEL", "0.014"))
curve.bevel_resolution = 8
curve.resolution_u = 48
s = bpy.data.objects.new("S", curve)
scene.collection.objects.link(s)
bpy.context.view_layer.objects.active = s
s.select_set(True)
bpy.ops.object.convert(target="MESH")
s = bpy.context.view_layer.objects.active
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
s.rotation_euler = (math.radians(90), 0, math.radians(-7))
bpy.ops.object.transform_apply(rotation=True)
# centre it on its bounds
bb = [s.matrix_world @ Vector(c) for c in s.bound_box]
mid = sum(bb, Vector()) / 8
s.location -= mid

glass = bpy.data.materials.new("glass")
glass.use_nodes = True
nt = glass.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
outp = nt.nodes.new("ShaderNodeOutputMaterial")
bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
bsdf.inputs["Base Color"].default_value = (0.97, 0.985, 1.0, 1)
bsdf.inputs["Roughness"].default_value = 0.0
bsdf.inputs["IOR"].default_value = 1.5
bsdf.inputs["Transmission Weight"].default_value = 1.0
nt.links.new(bsdf.outputs["BSDF"], outp.inputs["Surface"])
# real glass is faintly green-blue where it is thick; absorption gives that
vol = nt.nodes.new("ShaderNodeVolumeAbsorption")
vol.inputs["Color"].default_value = (0.80, 0.93, 0.95, 1)
vol.inputs["Density"].default_value = float(os.environ.get("DENS", "2.2"))
nt.links.new(vol.outputs["Volume"], outp.inputs["Volume"])
s.data.materials.append(glass)

# ---------- the world: black to the camera, a studio to everything else ----------
world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
wt = world.node_tree
for n in list(wt.nodes):
    wt.nodes.remove(n)
wout = wt.nodes.new("ShaderNodeOutputWorld")
env = wt.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load(os.path.join(HERE, "studio.hdr"))
mapn = wt.nodes.new("ShaderNodeMapping")
mapn.inputs["Rotation"].default_value = (0, 0, math.radians(float(os.environ.get("ROT", "200"))))
coord = wt.nodes.new("ShaderNodeTexCoord")
wt.links.new(coord.outputs["Generated"], mapn.inputs["Vector"])
wt.links.new(mapn.outputs["Vector"], env.inputs["Vector"])
bg = wt.nodes.new("ShaderNodeBackground")
bg.inputs["Strength"].default_value = float(os.environ.get("ENV", "0.2"))
# neutral: a red prop in the studio photo showed up as a red fleck in the glass
hs = wt.nodes.new("ShaderNodeHueSaturation")
hs.inputs["Saturation"].default_value = float(os.environ.get("SAT", "1"))
wt.links.new(env.outputs["Color"], hs.inputs["Color"])
wt.links.new(hs.outputs["Color"], bg.inputs["Color"])
black = wt.nodes.new("ShaderNodeBackground")
black.inputs["Color"].default_value = (0, 0, 0, 1)
lp = wt.nodes.new("ShaderNodeLightPath")
mix = wt.nodes.new("ShaderNodeMixShader")
wt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
wt.links.new(bg.outputs["Background"], mix.inputs[1])
wt.links.new(black.outputs["Background"], mix.inputs[2])
wt.links.new(mix.outputs["Shader"], wout.inputs["Surface"])

# ---------- softboxes: long thin lights for the streaks product glass shows ----------
def softbox(name, loc, rot, size, strength):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)], [], [(0, 1, 2, 3)])
    ob = bpy.data.objects.new(name, me)
    ob.location = loc
    ob.rotation_euler = rot
    ob.scale = (size[0], size[1], 1)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree
    for x in list(n.nodes):
        n.nodes.remove(x)
    o = n.nodes.new("ShaderNodeOutputMaterial")
    e = n.nodes.new("ShaderNodeEmission")
    e.inputs["Strength"].default_value = strength
    # Bright in the middle and gone at the rim, like a diffused studio
    # softbox. A panel lit edge to edge mirrors in the flat face of the S
    # as a block with a ruler-straight edge.
    tc = n.nodes.new("ShaderNodeTexCoord")
    mp = n.nodes.new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (-1, -1, 0)
    mp.inputs["Scale"].default_value = (2, 2, 1)
    gr = n.nodes.new("ShaderNodeTexGradient")
    gr.gradient_type = "SPHERICAL"
    pw = n.nodes.new("ShaderNodeMath")
    pw.operation = "POWER"
    pw.inputs[1].default_value = 1.6
    mu = n.nodes.new("ShaderNodeMath")
    mu.operation = "MULTIPLY"
    mu.inputs[1].default_value = strength
    n.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    n.links.new(mp.outputs["Vector"], gr.inputs["Vector"])
    n.links.new(gr.outputs["Fac"], pw.inputs[0])
    n.links.new(pw.outputs["Value"], mu.inputs[0])
    n.links.new(mu.outputs["Value"], e.inputs["Strength"])
    n.links.new(e.outputs["Emission"], o.inputs["Surface"])
    me.materials.append(m)
    ob.visible_camera = False
    # reflections only: seen through the glass, a flat panel drew a hard seam
    # straight down the front face
    ob.visible_transmission = False
    scene.collection.objects.link(ob)
    return ob

def aim(ob, target=(0, 0, 0)):
    d = Vector(target) - ob.location
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()

for name, loc, size, k in [
    ("key",  (-2.2, -1.6, 0.6), (0.35, 3.2), float(os.environ.get("KEY", "9"))),   # tall strip, front left
    ("rim",  (2.4, 1.2, 0.3),  (0.25, 3.2), 7.0),    # tall strip, back right
    ("top",  (0.3, -0.6, 2.6), (2.4, 0.5), 4.0),     # wide strip overhead
    ("fill", (1.8, -2.4, -0.4), (0.6, 1.6), 1.6),    # weak, front right
]:
    aim(softbox(name, loc, (0, 0, 0), size, k))

# ---------- camera ----------
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 85
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = (0.25, -14.0, 0.9)   # far back: little perspective across a long word
aim(cam)
# frame the S with room to spare: nothing of it may touch the edge
dims = s.dimensions
dist = (cam.location - Vector((0, 0, 0))).length
# the word fills about 86% of the width, or 80% of the height if that is tighter
span = max(dims.x / 0.86, dims.z / 0.80 * W / H)
cam_data.sensor_fit = "HORIZONTAL"
cam_data.angle = 2 * math.atan(span / 2 / dist)

# ---------- render ----------
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "CUDA"
prefs.get_devices()
for d in prefs.devices:
    d.use = True
scene.cycles.device = "GPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.max_bounces = 48
scene.cycles.transmission_bounces = 48
scene.cycles.glossy_bounces = 24
scene.cycles.transparent_max_bounces = 48
scene.cycles.volume_bounces = 4
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.cycles.blur_glossy = 0.0
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.film_transparent = True
scene.cycles.film_transparent_glass = True
scene.render.resolution_percentage = 100
scene.render.filter_size = 1.2
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_depth = "16"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("wrote", OUT)
