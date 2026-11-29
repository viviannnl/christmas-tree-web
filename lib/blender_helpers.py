# blender_helpers.py: version-safe building blocks (Blender 4.0 to 5.x)
import bpy, bmesh, math, random
from mathutils import Vector, Matrix

V = bpy.app.version

# ---------- color ----------
def srgb_to_linear(c):
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

def hex_color(h):
    """'#c8102e' (sRGB, as measured from the reference) -> linear RGB for Blender"""
    h = h.lstrip('#')
    return srgb_to_linear([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

def kelvin(k):
    """Color temperature -> linear RGB (Tanner Helland approximation)"""
    t = k / 100
    r = 1.0 if t <= 66 else 1.292936186 * (t - 60) ** -0.1332047592
    g = 0.390081579 * math.log(t) - 0.631841443 if t <= 66 else 1.129890861 * (t - 60) ** -0.0755148492
    b = 1.0 if t >= 66 else (0.0 if t <= 19 else 0.543206789 * math.log(t - 10) - 1.196254089)
    return srgb_to_linear([min(1, max(0, x)) for x in (r, g, b)])

# ---------- scene ----------
def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights,
                 bpy.data.cameras, bpy.data.images, bpy.data.curves):
        for b in list(coll):
            if b.users == 0:
                coll.remove(b)

def collection(name, parent=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    parent = parent or bpy.context.scene.collection
    if c.name not in parent.children:
        parent.children.link(c)
    return c

def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj)
    return obj

# ---------- materials ----------
_ALIASES = {  # 4.0 renamed many Principled inputs; accept both
    "Emission Color": ["Emission Color", "Emission"],
    "Subsurface Weight": ["Subsurface Weight", "Subsurface"],
    "Specular IOR Level": ["Specular IOR Level", "Specular"],
    "Coat Weight": ["Coat Weight", "Clearcoat"],
    "Coat Roughness": ["Coat Roughness", "Clearcoat Roughness"],
    "Transmission Weight": ["Transmission Weight", "Transmission"],
    "Sheen Weight": ["Sheen Weight", "Sheen"],
}

def _tree(mat):
    try:
        mat.use_nodes = True  # deprecated no-op in 5.x, required in 4.x
    except Exception:
        pass
    nt = mat.node_tree
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) \
        or nt.nodes.new('ShaderNodeOutputMaterial')
    return nt, out

def set_input(node, name, value):
    for n in _ALIASES.get(name, [name]):
        if n in node.inputs:
            node.inputs[n].default_value = value
            return True
    print(f"[warn] input '{name}' not found on {node.name}")
    return False

def pbr(name, color, roughness=0.5, metallic=0.0, inputs=None):
    """color: linear RGB tuple (use hex_color() for measured colors)"""
    mat = bpy.data.materials.new(name)
    nt, out = _tree(mat)
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
        nt.links.new(bsdf.outputs[0], out.inputs['Surface'])
    set_input(bsdf, "Base Color", (*color, 1))
    set_input(bsdf, "Roughness", roughness)
    set_input(bsdf, "Metallic", metallic)
    for k, v in (inputs or {}).items():
        set_input(bsdf, k, v)
    mat.diffuse_color = (*color, 1)  # solid-view color
    return mat

def emissive(name, color, strength):
    mat = bpy.data.materials.new(name)
    nt, out = _tree(mat)
    for n in [n for n in nt.nodes if n != out]:
        nt.nodes.remove(n)
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (*color, 1)
    em.inputs['Strength'].default_value = strength
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    mat.diffuse_color = (*color, 1)
    return mat

def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)

# ---------- geometry ----------
def mesh_from_bmesh(bm, name, mat=None, coll=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if mat:
        me.materials.append(mat)
    return link(bpy.data.objects.new(name, me), coll)

def bevel(obj, width=0.004, segments=2):
    """Nothing real has a perfectly sharp edge; this is the cheapest realism win."""
    m = obj.modifiers.new("Bevel", 'BEVEL')
    m.width, m.segments, m.limit_method = width, segments, 'ANGLE'
    return m

def orient(location, direction):
    """Matrix placing local +Z along `direction` at `location`"""
    return Matrix.Translation(location) @ Vector(direction).to_track_quat('Z', 'Y').to_matrix().to_4x4()

# ---------- camera ----------
def fov_to_lens(hfov_deg, sensor=36.0):
    return sensor / (2 * math.tan(math.radians(hfov_deg) / 2))

def camera(location, target, lens=35.0, sensor=36.0, dof_target=None, fstop=2.8):
    cd = bpy.data.cameras.new("Camera")
    cd.lens, cd.sensor_width = lens, sensor
    cam = link(bpy.data.objects.new("Camera", cd))
    cam.location = Vector(location)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    if dof_target is not None:
        cd.dof.use_dof = True
        cd.dof.focus_distance = (Vector(dof_target) - cam.location).length
        cd.dof.aperture_fstop = fstop
    bpy.context.scene.camera = cam
    return cam

def reference_overlay(cam, image_path, alpha=0.5):
    """Show the reference through the camera view, so the user can nudge the framing"""
    img = bpy.data.images.load(image_path, check_existing=True)
    cam.data.show_background_images = True
    bg = cam.data.background_images.new()
    bg.image, bg.alpha = img, alpha

# ---------- lights / world ----------
def light(kind, location, energy, temp_k=5500, size=0.5, target=None, coll=None):
    """kind: 'POINT' | 'SUN' | 'SPOT' | 'AREA'. energy: W (sun: W/m2, ~3-10 daylight)"""
    ld = bpy.data.lights.new(f"{kind.title()}Light", kind)
    ld.energy, ld.color = energy, kelvin(temp_k)
    if kind == 'AREA':
        ld.size = size
    elif kind in ('POINT', 'SPOT'):
        ld.shadow_soft_size = size
    elif kind == 'SUN':
        ld.angle = math.radians(size)
    lo = link(bpy.data.objects.new(ld.name, ld), coll)
    lo.location = Vector(location)
    if target is not None:
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat('-Z', 'Y').to_euler()
    return lo

def _world():
    w = bpy.context.scene.world or bpy.data.worlds.new("World")
    bpy.context.scene.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    return w

def world_color(color, strength=1.0):
    w = _world()
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (*color, 1)
    bg.inputs['Strength'].default_value = strength

def world_hdri(path, strength=1.0, rotation_deg=0.0):
    w = _world()
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    env = nt.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(path, check_existing=True)
    mapping = nt.nodes.new('ShaderNodeMapping')
    coord = nt.nodes.new('ShaderNodeTexCoord')
    mapping.inputs['Rotation'].default_value[2] = math.radians(rotation_deg)
    nt.links.new(coord.outputs['Generated'], mapping.inputs['Vector'])
    nt.links.new(mapping.outputs['Vector'], env.inputs['Vector'])
    nt.links.new(env.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = strength

# ---------- render ----------
def render_setup(engine='CYCLES', samples=128, resolution=(1920, 1080), exposure=0.0, try_gpu=True):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = resolution
    sc.render.resolution_percentage = 100
    if engine == 'EEVEE':
        sc.render.engine = 'BLENDER_EEVEE_NEXT' if (4, 2, 0) <= V < (5, 0, 0) else 'BLENDER_EEVEE'
        sc.eevee.taa_render_samples = samples
    else:
        sc.render.engine = 'CYCLES'
        sc.cycles.samples = samples
        sc.cycles.use_denoising = True
        if try_gpu:
            _enable_gpu(sc)
    for vt in ('AgX', 'Filmic'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    sc.view_settings.exposure = exposure

def _enable_gpu(sc):
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
    except KeyError:
        return
    for dev in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = dev
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type != 'CPU']
            if gpus:
                for d in prefs.devices:
                    d.use = True
                sc.cycles.device = 'GPU'
                print("[render] GPU:", dev)
                return
        except Exception:
            continue
    print("[render] CPU")

def glare(threshold=1.0):
    """Bloom on emissive parts. Compositor API changed in 5.0; skips gracefully if it fails."""
    sc = bpy.context.scene
    try:
        if V >= (5, 0, 0):
            ng = bpy.data.node_groups.new("Compositing", 'CompositorNodeTree')
            ng.interface.new_socket("Image", in_out='OUTPUT', socket_type='NodeSocketColor')
            sc.compositing_node_group = ng
            rl = ng.nodes.new('CompositorNodeRLayers')
            out = ng.nodes.new('NodeGroupOutput')
        else:
            sc.use_nodes = True
            ng = sc.node_tree
            rl = next((n for n in ng.nodes if n.type == 'R_LAYERS'), None) or ng.nodes.new('CompositorNodeRLayers')
            out = next((n for n in ng.nodes if n.type == 'COMPOSITE'), None) or ng.nodes.new('CompositorNodeComposite')
        g = ng.nodes.new('CompositorNodeGlare')
        for attr, val in (("glare_type", 'BLOOM'), ("glare_type", 'FOG_GLOW'), ("threshold", threshold)):
            try:
                setattr(g, attr, val)
                if attr == "glare_type":
                    break
            except Exception:
                continue
        if "Threshold" in g.inputs:
            g.inputs["Threshold"].default_value = threshold
        ng.links.new(rl.outputs['Image'], g.inputs['Image'])
        ng.links.new(g.outputs['Image'], out.inputs[0])
        return True
    except Exception as e:
        print("[glare] skipped:", e)
        return False

def render_to(path, resolution=None, samples=None):
    sc = bpy.context.scene
    if resolution:
        sc.render.resolution_x, sc.render.resolution_y = resolution
    if samples:
        if sc.render.engine == 'CYCLES':
            sc.cycles.samples = samples
        else:
            sc.eevee.taa_render_samples = samples
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("[render] ->", path)

def save_blend(path):
    bpy.ops.wm.save_as_mainfile(filepath=path)
