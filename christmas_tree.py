# =====================================================================
#  圣诞树场景生成脚本（Blender 4.x / 5.x）
#  用法：Blender 顶部切到 "Scripting" 工作区 → 新建(New) → 粘贴本文件
#        → 点 ▶ 运行(Run Script)。几秒后场景就搭好了。
#  然后按 F12 渲染（Cycles），就能看到发光效果。
#  ⚠ 运行会清空当前场景里的所有物体，请在新文件里运行。
# =====================================================================

import bpy
import bmesh
import math
import random
from mathutils import Vector, Matrix

# ---------------- 可以调的参数 ----------------
SEED       = 7       # 随机种子，换个数字就得到另一棵树
TUFTS      = 1800    # 树枝簇数量：越多越茂密（也越重）
LIGHTS     = 450     # 小灯泡数量
ORNAMENTS  = 90      # 彩球数量
LIGHT_GLOW = 25.0    # 灯泡亮度
TREE_BASE  = 0.40    # 树冠底部高度（米）
TREE_TOP   = 2.90    # 树冠顶部高度
TREE_R     = 1.15    # 树冠底部半径
# ---------------------------------------------

random.seed(SEED)
H = TREE_TOP - TREE_BASE


# ============ 工具函数 ============
def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras):
        for block in list(coll):
            if block.users == 0:
                coll.remove(block)


def get_collection(name):
    coll = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if coll.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(coll)
    return coll


def principled(name, color, metallic=0.0, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    mat.diffuse_color = (*color, 1.0)  # 实体模式下的显示颜色
    return mat


def emission(name, color, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    em.inputs["Strength"].default_value = strength
    links.new(em.outputs["Emission"], out.inputs["Surface"])
    mat.diffuse_color = (*color, 1.0)
    return mat


def bm_to_object(bm, name, mat, coll, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    coll.objects.link(obj)
    return obj


def tree_radius(z):
    """树冠在高度 z 处的半径（圆锥）"""
    return TREE_R * max(0.0, (TREE_TOP - z) / H)


def random_height():
    """按表面积均匀取高度（底部面积大，点也多）"""
    return TREE_TOP - H * math.sqrt(random.random())


def surface_point(z, push=0.0, depth_jitter=0.15):
    r = tree_radius(z)
    a = random.uniform(0, 2 * math.pi)
    rr = r * random.uniform(1.0 - depth_jitter, 1.0) + 0.06 + push
    return Vector((rr * math.cos(a), rr * math.sin(a), z))


def look_matrix(location, direction):
    rot = direction.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    return Matrix.Translation(location) @ rot


# ============ 开始搭场景 ============
clear_scene()
coll = get_collection("ChristmasTree")

# ---------- 材质 ----------
mat_needle  = principled("Needles", (0.02, 0.10, 0.025), roughness=0.75)
mat_inner   = principled("TreeInner", (0.008, 0.035, 0.01), roughness=0.9)
mat_trunk   = principled("Trunk", (0.12, 0.06, 0.03), roughness=0.9)
mat_bulb    = emission("FairyLights", (1.0, 0.72, 0.38), LIGHT_GLOW)
mat_star    = emission("Star", (1.0, 0.8, 0.45), 12.0)
ornament_mats = [
    principled("Orn_Red",    (0.55, 0.02, 0.02), metallic=0.6, roughness=0.25),
    principled("Orn_Gold",   (0.80, 0.55, 0.15), metallic=1.0, roughness=0.2),
    principled("Orn_Silver", (0.80, 0.80, 0.82), metallic=1.0, roughness=0.15),
    principled("Orn_Blue",   (0.03, 0.12, 0.45), metallic=0.6, roughness=0.25),
    principled("Orn_Pink",   (0.70, 0.30, 0.35), metallic=0.4, roughness=0.3),
]
mat_floor   = principled("Floor", (0.10, 0.05, 0.025), roughness=0.3)
mat_wall    = principled("Wall", (0.35, 0.30, 0.24), roughness=0.9)
mat_skirt   = principled("TreeSkirt", (0.45, 0.04, 0.04), roughness=0.8)
mat_ribbon  = principled("Ribbon", (0.80, 0.60, 0.20), metallic=0.8, roughness=0.3)
gift_mats = [
    principled("Gift_Red",   (0.50, 0.03, 0.03), roughness=0.5),
    principled("Gift_Green", (0.03, 0.25, 0.08), roughness=0.5),
    principled("Gift_White", (0.80, 0.78, 0.72), roughness=0.5),
    principled("Gift_Blue",  (0.05, 0.15, 0.45), roughness=0.5),
]

# ---------- 树干 ----------
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12,
                      radius1=0.09, radius2=0.07, depth=0.7,
                      matrix=Matrix.Translation((0, 0, 0.35)))
bm_to_object(bm, "Trunk", mat_trunk, coll)

# ---------- 树芯（填补树枝之间的空隙） ----------
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24,
                      radius1=TREE_R * 0.8, radius2=0.0, depth=H,
                      matrix=Matrix.Translation((0, 0, TREE_BASE + H / 2)))
bm_to_object(bm, "TreeInner", mat_inner, coll)

# ---------- 树枝簇：很多小圆锥朝外、略向下 ----------
bm = bmesh.new()
for _ in range(TUFTS):
    z = random_height()
    r = tree_radius(z)
    a = random.uniform(0, 2 * math.pi)
    start = Vector((0.5 * r * math.cos(a), 0.5 * r * math.sin(a), z))
    tilt = math.radians(random.uniform(10, 35))       # 往下垂的角度
    out = Vector((math.cos(a), math.sin(a), 0)) * math.cos(tilt)
    out.z = -math.sin(tilt)
    out.normalize()
    length = 0.55 * r + 0.15
    thick = 0.05 + 0.06 * (r / TREE_R)
    M = look_matrix(start + out * (length / 2), out)
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=5,
                          radius1=thick, radius2=0.004, depth=length, matrix=M)
bm_to_object(bm, "Branches", mat_needle, coll)

# ---------- 小灯泡 ----------
bm = bmesh.new()
for _ in range(LIGHTS):
    p = surface_point(random_height(), push=-0.02, depth_jitter=0.25)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.018,
                               matrix=Matrix.Translation(p))
bm_to_object(bm, "FairyLights", mat_bulb, coll, smooth=True)

# ---------- 彩球（按颜色分组成几个物体） ----------
groups = [bmesh.new() for _ in ornament_mats]
for _ in range(ORNAMENTS):
    z = random_height()
    if z > TREE_TOP - 0.15:
        continue
    p = surface_point(z, push=0.0, depth_jitter=0.2)
    size = random.uniform(0.04, 0.07)
    bmesh.ops.create_uvsphere(random.choice(groups), u_segments=14, v_segments=9,
                              radius=size, matrix=Matrix.Translation(p))
for i, (g, m) in enumerate(zip(groups, ornament_mats)):
    bm_to_object(g, f"Ornaments_{m.name[4:]}", m, coll, smooth=True)

# ---------- 树顶星星 ----------
bm = bmesh.new()
outer, inner, n = 0.18, 0.075, 5
ring = []
for i in range(n * 2):
    ang = math.pi / 2 + i * math.pi / n
    rad = outer if i % 2 == 0 else inner
    ring.append(bm.verts.new((rad * math.cos(ang), 0, rad * math.sin(ang))))
front = bm.verts.new((0, -0.045, 0))
back = bm.verts.new((0, 0.045, 0))
for i in range(n * 2):
    v1, v2 = ring[i], ring[(i + 1) % (n * 2)]
    bm.faces.new((front, v2, v1))
    bm.faces.new((back, v1, v2))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
star = bm_to_object(bm, "Star", mat_star, coll)
star.location = (0, 0, TREE_TOP + 0.12)

# ---------- 树裙 ----------
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=48,
                      radius1=1.25, radius2=1.25, depth=0.02,
                      matrix=Matrix.Translation((0, 0, 0.01)))
bm_to_object(bm, "TreeSkirt", mat_skirt, coll)

# ---------- 礼物盒 ----------
def gift(x, y, sx, sy, sz, rot, mat):
    base = Matrix.Translation((x, y, 0.02 + sz / 2)) @ Matrix.Rotation(rot, 4, 'Z')
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=base @ Matrix.Diagonal((sx, sy, sz, 1)))
    bm_to_object(bm, f"Gift_{mat.name}", mat, coll)
    bm = bmesh.new()  # 十字丝带
    w = 0.025
    bmesh.ops.create_cube(bm, size=1.0, matrix=base @ Matrix.Diagonal((sx + 0.004, w, sz + 0.004, 1)))
    bmesh.ops.create_cube(bm, size=1.0, matrix=base @ Matrix.Diagonal((w, sy + 0.004, sz + 0.004, 1)))
    bm_to_object(bm, "Ribbon", mat_ribbon, coll)

gift(-0.55, -0.55, 0.30, 0.25, 0.22, 0.3, gift_mats[0])
gift(-0.15, -0.80, 0.22, 0.22, 0.16, -0.2, gift_mats[2])
gift(0.30, -0.70, 0.35, 0.28, 0.18, 0.1, gift_mats[1])
gift(0.70, -0.35, 0.25, 0.25, 0.30, 0.6, gift_mats[3])
gift(-0.85, -0.10, 0.20, 0.30, 0.14, -0.5, gift_mats[2])
gift(0.05, -0.45, 0.18, 0.18, 0.26, 0.9, gift_mats[0])

# ---------- 房间：地板 + 两面墙 ----------
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=6)
bm_to_object(bm, "Floor", mat_floor, coll)

for name, loc, rot in [("WallBack", (0, 3, 3), (math.pi / 2, 0, 0)),
                       ("WallLeft", (-3.5, 0, 3), (math.pi / 2, 0, math.pi / 2))]:
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=6)
    w = bm_to_object(bm, name, mat_wall, coll)
    w.location, w.rotation_euler = loc, rot

# ---------- 灯光：树内暖光 + 很弱的补光 ----------
def add_point(name, loc, energy, color, radius=0.3):
    ld = bpy.data.lights.new(name, 'POINT')
    ld.energy, ld.color = energy, color
    ld.shadow_soft_size = radius
    lo = bpy.data.objects.new(name, ld)
    lo.location = loc
    coll.objects.link(lo)

for i, z in enumerate([0.8, 1.4, 2.0, 2.5]):
    add_point(f"TreeGlow_{i}", (0, 0, z), 120 - i * 20, (1.0, 0.7, 0.4), 0.6)
add_point("FrontGlow", (0, -1.6, 1.4), 40, (1.0, 0.75, 0.5), 1.0)   # 把树正面照亮一点
add_point("Fill", (2.0, -3.0, 2.5), 15, (0.6, 0.7, 1.0), 1.5)        # 冷色补光

# ---------- 世界背景：很暗 ----------
world = bpy.context.scene.world or bpy.data.worlds.new("World")
bpy.context.scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs["Color"].default_value = (0.004, 0.004, 0.006, 1)
    bg.inputs["Strength"].default_value = 1.0

# ---------- 相机：低角度仰拍，和照片一样 ----------
cam_data = bpy.data.cameras.new("Camera")
cam_data.lens = 24
cam = bpy.data.objects.new("Camera", cam_data)
coll.objects.link(cam)
cam.location = Vector((0.3, -4.6, 0.35))
target = Vector((0, 0, 1.55))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
bpy.context.scene.camera = cam

# ---------- 渲染设置 ----------
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 128
scene.cycles.use_denoising = True
scene.render.resolution_x = 1080
scene.render.resolution_y = 1080
try:
    scene.view_settings.view_transform = 'AgX'
except TypeError:
    scene.view_settings.view_transform = 'Filmic'
scene.view_settings.exposure = 0.3

# 灯泡光晕（合成器 Glare）。不同 Blender 版本的 API 不一样，失败就跳过。
try:
    scene.use_nodes = True
    tree = scene.node_tree
    rl = tree.nodes.get("Render Layers")
    comp = tree.nodes.get("Composite")
    glare = tree.nodes.new("CompositorNodeGlare")
    try:
        glare.glare_type = 'BLOOM'
    except TypeError:
        glare.glare_type = 'FOG_GLOW'
    glare.quality = 'HIGH'
    glare.threshold = 1.0
    glare.size = 8
    tree.links.new(rl.outputs["Image"], glare.inputs["Image"])
    tree.links.new(glare.outputs["Image"], comp.inputs["Image"])
    print("✓ 已添加光晕效果")
except Exception as e:
    print("（跳过光晕效果：这个版本的 Blender 需要手动在合成器里加 Glare 节点）", e)

print("✓ 圣诞树场景完成！按 F12 渲染。")
