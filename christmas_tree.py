# =====================================================================
#  圣诞场景生成脚本（Blender 4.x / 5.x）：香槟金 + 象牙白的圣诞树，奶油色客厅，窗外是粉色雪夜巴黎
#
#  命令行（推荐，在项目文件夹里运行）：
#     blender -b --python christmas_tree.py -- --render=renders/iter_01.png --preview   # 快速预览渲染
#     blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb # 生成 + 导出网页用的 glb
#  在 Blender 界面里：Scripting → Open 打开本文件（要从项目文件夹打开，才能找到 lib/）→ ▶ Run Script
#  ⚠ 运行会清空当前场景里的所有物体，请在新文件里运行。
#
#  坐标：Blender 里 Z 朝上，相机在 -Y 那边往 +Y 看。树在原点。窗户在后墙（+Y），窗外是街道。
#  名字很重要：网页（js/scene.js 和特效）靠物体名字找到灯泡、树枝、礼物、房间、街道
# =====================================================================

import bpy, bmesh, math, random, os, sys
from mathutils import Vector, Matrix


def _find_lib():
    cands = []
    try:
        cands.append(os.path.dirname(os.path.abspath(__file__)))
    except NameError:
        pass
    if bpy.data.filepath:
        cands.append(os.path.dirname(bpy.data.filepath))
    cands.append(os.getcwd())
    for c in cands:
        if os.path.exists(os.path.join(c, "lib", "blender_helpers.py")):
            return os.path.join(c, "lib")
    raise RuntimeError("找不到 lib/blender_helpers.py：请在项目文件夹里运行（cd 到项目文件夹，或者从项目文件夹打开这个脚本）")


sys.path.insert(0, _find_lib())
from blender_helpers import *  # noqa: E402,F403  （hex_color、pbr、emissive、camera、light、render_setup…）

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = "--preview" in ARGS
RENDER_TO = next((a.split("=", 1)[1] for a in ARGS if a.startswith("--render=")), None)
USE_GPU = "--cpu" not in ARGS   # 命令行加 --cpu 强制用 CPU 渲染（无界面模式下 Metal GPU 有时会卡住）

# ======================== 可以调的参数 ========================
SEED       = 7       # 随机种子，换个数字就得到另一棵树
TUFTS      = 1800    # 树枝簇数量：越多越茂密（也越重）
LIGHTS     = 900     # 暖白小灯数量（参考图里的灯非常密）
ORNAMENTS  = 140     # 彩球数量
BOWS       = 20      # 奶油色缎带大蝴蝶结数量
LIGHT_GLOW = 25.0    # 小灯亮度（Blender 渲染用；网页里的亮度在 js/effects/lights.js）
TREE_BASE  = 0.40    # 树冠底部高度（米）
TREE_TOP   = 2.90    # 树冠顶部高度
TREE_R     = 1.15    # 树冠底部半径

SHOW_ROOM  = False   # True = 也生成奶油色客厅和窗外的巴黎街道；False = 只要圣诞树、礼物和灯笼（现在用的）
ROOM_HALF  = 6.0     # 房间半宽（房间是 12 × 12 米）
ROOM_H     = 5.2     # 层高（巴黎老公寓的客厅很高）
WIN_X      = (-5.2, 1.4)   # 后墙落地窗的左右范围（米）
WIN_Z      = (0.15, 4.55)  # 落地窗的上下范围
STREET_Y   = 52.0    # 窗外对面那排楼的立面离树多远（米）：远一点才看得到天空
AVENUE_X   = (-17.0, -4.0) # 一条往远处延伸的大道（左右范围）：宽一点，透过窗户能看到远处和天空

# 颜色（sRGB 十六进制，来自参考图测量，见 NOTES.md）
C_NEEDLE   = "#1a3a26"   # 深绿松针
C_GOLD     = "#c9a46a"   # 香槟金（金属球）
C_PALEGOLD = "#e2c999"   # 浅金（缎面）
C_IVORY    = "#efe6d6"   # 象牙白（珍珠）
C_RIBBON   = "#ebdcc2"   # 奶油色缎带
C_WALL     = "#e0cbae"   # 奶油色墙
C_TRIM     = "#ebdcc5"   # 墙板线条、窗框
C_CURTAIN  = "#dcc4a4"   # 窗帘
C_MARBLE   = "#ece6dc"   # 大理石（壁炉、桌子、地板）
C_FUR      = "#efe9df"   # 白色毛毯（树裙）
C_FACADES  = ["#d9c2bb", "#e3cfc4", "#cdb6b3", "#dcc7bd", "#c9b2ad"]  # 巴黎建筑立面（粉灰 / 奶油）
C_ROOF     = "#7d8a93"   # 蓝灰色斜屋顶
C_DOME     = "#5f7f7a"   # 青绿色圆顶
C_SNOW     = "#ebe1de"   # 粉白色雪地
C_WINDOW   = "#ffcf8a"   # 窗户暖灯
C_PINK     = "#ffb3c6"   # 粉色行道树的灯
C_SKY      = "#3e5a63"   # 青绿色夜空
# ===============================================================

random.seed(SEED)
H = TREE_TOP - TREE_BASE
clear_scene()
C_TREE, C_GIFTS, C_ROOM, C_STREET, C_LIGHTS = (collection(n) for n in ("Tree", "Gifts", "Room", "Street", "Lights"))


# ============ 工具 ============
def obj_from(bm, name, mat, coll, smooth=False):
    return mesh_from_bmesh(bm, name, mat, coll, smooth)


def box(bm, center, size, rot=None):
    """在 bm 里加一个长方体（center、size 是 Vector / 三元组，rot 是 Matrix）"""
    M = Matrix.Translation(center)
    if rot is not None:
        M = M @ rot
    bmesh.ops.create_cube(bm, size=1.0, matrix=M @ Matrix.Diagonal((*size, 1)))


def frame_matrix(origin, x, y, z):
    """局部坐标系 → 世界坐标的矩阵（x/y/z 是三根互相垂直的单位向量）"""
    M = Matrix((x, y, z)).transposed().to_4x4()
    M.translation = origin
    return M


def band(bm, pts, sides, width):
    """一条缎带：沿着 pts 走，宽度方向是 sides（每个点一个单位向量）"""
    prev = None
    for p, s in zip(pts, sides):
        a, b = bm.verts.new(p - s * width / 2), bm.verts.new(p + s * width / 2)
        if prev:
            bm.faces.new((prev[0], prev[1], b, a))
        prev = (a, b)


def bow(bm, M, L, tails=True):
    """蝴蝶结（局部坐标：X 向右，Y 向上，Z 朝外）。L = 一边的圈有多宽（米）。
    两边各一个鼓起来的「圈」（实心、中间鼓、边缘往后卷，看起来像对折的缎带），中间一个结，下面两条飘带"""
    NT, NS = 24, 6
    for sgn in (-1, 1):
        rows = []
        for j in range(NS + 1):
            s_ = j / NS
            row = []
            for i in range(NT + 1):
                t = 2 * math.pi * i / NT
                x = sgn * L * (1 - math.cos(t)) / 2
                y = 0.36 * L * math.sin(t) + 0.2 * abs(x)
                z = 0.16 * L * math.sin(math.pi * s_) * (0.6 + 0.4 * math.sin(t / 2) ** 2) - 0.08 * L * s_ ** 3
                row.append(bm.verts.new(M @ Vector((x * s_, y * s_ + 0.03 * L * (1 - s_), z))))
            rows.append(row)
        for j in range(NS):
            for i in range(NT):
                bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
        if tails:  # 垂下来的飘带，末端稍微外撇、有点波浪
            pts, sides = [], []
            for k in range(9):
                u = k / 8
                p = Vector((sgn * (0.05 + 0.32 * u) * L, -1.45 * L * u, 0.05 * L * math.sin(u * math.pi * 2.2)))
                pts.append(M @ p)
                sides.append((M.to_3x3() @ Vector((1, 0.18 * sgn, 0.25))).normalized())
            band(bm, pts, sides, 0.36 * L)
    box(bm, M @ Vector((0, 0.02 * L, 0.1 * L)), (0.24 * L, 0.28 * L, 0.16 * L), M.to_3x3().to_4x4())   # 中间的结


def tree_radius(z):
    return TREE_R * max(0.0, (TREE_TOP - z) / H)


def random_height():
    return TREE_TOP - H * math.sqrt(random.random())


def surface_point(z, push=0.0, depth_jitter=0.15):
    r = tree_radius(z)
    a = random.uniform(0, 2 * math.pi)
    rr = r * random.uniform(1.0 - depth_jitter, 1.0) + 0.06 + push
    return Vector((rr * math.cos(a), rr * math.sin(a), z))


# ============ 材质 ============
mat_needle  = pbr("Needles", hex_color(C_NEEDLE), roughness=0.8)
mat_inner   = pbr("TreeInner", hex_color("#0c160e"), roughness=0.9)
mat_trunk   = pbr("Trunk", hex_color("#3b2a1c"), roughness=0.9)
mat_bulb    = emissive("FairyLights", kelvin(2700), LIGHT_GLOW)
mat_star    = emissive("Star", hex_color("#ffe3a8"), 14.0)
ornament_mats = [
    pbr("Orn_Gold",     hex_color(C_GOLD), roughness=0.22, metallic=1.0),
    pbr("Orn_PaleGold", hex_color(C_PALEGOLD), roughness=0.45, metallic=1.0),
    pbr("Orn_Ivory",    hex_color(C_IVORY), roughness=0.28, inputs={"Coat Weight": 0.6}),
    pbr("Orn_Champagne", hex_color("#d8c3a0"), roughness=0.15, metallic=1.0),
]
mat_ribbon  = pbr("Ribbon", hex_color(C_RIBBON), roughness=0.42, inputs={"Sheen Weight": 0.5})   # 树上的蝴蝶结
mat_giftrib = pbr("GiftRibbon", hex_color(C_RIBBON), roughness=0.35, inputs={"Sheen Weight": 0.8})  # 礼物上的缎带
mat_goldrib = pbr("GoldRibbon", hex_color("#cfae74"), roughness=0.5, metallic=0.15, inputs={"Sheen Weight": 1.0})  # 香槟金丝绒
mat_fur     = pbr("Fur", hex_color(C_FUR), roughness=1.0)
# 礼物盒是哑光的纸 / 亚麻布（不反光）；丝带是缎面 / 丝绒（有柔和的光泽）。网页里的纹理在 js/giftMaterials.js
gift_mats = [pbr("GiftIvory", hex_color("#e8dcc8"), 0.9), pbr("GiftCream", hex_color("#dccab0"), 0.92),
             pbr("GiftWhite", hex_color("#ece4d6"), 0.88), pbr("GiftLinen", hex_color("#d4c3a8"), 0.95)]
mat_brass   = pbr("Brass", hex_color("#c4a061"), roughness=0.3, metallic=1.0)
mat_candle  = pbr("Candle", hex_color("#f1e8d6"), roughness=0.5, inputs={"Subsurface Weight": 0.3})
mat_flame   = emissive("CandleFlames", kelvin(1900), 30.0)
mat_wall    = pbr("Wall", hex_color(C_WALL), roughness=0.9)
mat_trim    = pbr("Trim", hex_color(C_TRIM), roughness=0.6)
mat_ceiling = pbr("Ceiling", hex_color("#eadbc4"), roughness=0.95)
mat_curtain = pbr("Curtain", hex_color(C_CURTAIN), roughness=0.95, inputs={"Sheen Weight": 0.4})
mat_marble  = pbr("Marble", hex_color(C_MARBLE), roughness=0.15)
mat_floor   = pbr("FloorMarble", hex_color("#e4dacb"), roughness=0.12)
mat_firebox = pbr("Firebox", hex_color("#1d1714"), roughness=0.95)
mat_fire    = emissive("Fire", kelvin(1700), 18.0)
mat_logs    = pbr("Logs", hex_color("#3a2617"), roughness=0.95)
mat_snow    = pbr("Snow", hex_color(C_SNOW), roughness=0.9)
mat_roof    = pbr("Roof", hex_color(C_ROOF), roughness=0.6)
mat_dome    = pbr("Dome", hex_color(C_DOME), roughness=0.45, metallic=0.3)
mat_iron    = pbr("Iron", hex_color("#2c3336"), roughness=0.5, metallic=0.6)
mat_lamp_iron = pbr("LampIron", hex_color("#24352f"), roughness=0.45, metallic=0.6)
mat_win_lit = emissive("WindowLit", hex_color(C_WINDOW), 1.6)
mat_win_dark = pbr("WindowDark", hex_color("#33404c"), roughness=0.2)
mat_lampglow = emissive("LampGlow", kelvin(2400), 6.0)
mat_pink    = emissive("PinkLights", hex_color(C_PINK), 3.5)
mat_goldlights = emissive("GoldLights", kelvin(2600), 4.0)
mat_bark    = pbr("Bark", hex_color("#3a302c"), roughness=0.9)
facade_mats = [pbr(f"Facade{i}", hex_color(h), roughness=0.85) for i, h in enumerate(C_FACADES)]

# ============ 圣诞树 ============
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.09, radius2=0.07, depth=0.7,
                      matrix=Matrix.Translation((0, 0, 0.35)))
obj_from(bm, "Trunk", mat_trunk, C_TREE)

bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=TREE_R * 0.8, radius2=0.0, depth=H,
                      matrix=Matrix.Translation((0, 0, TREE_BASE + H / 2)))
obj_from(bm, "TreeInner", mat_inner, C_TREE)

bm = bmesh.new()
for _ in range(TUFTS):  # 树枝簇：很多小圆锥朝外、略向下
    z = random_height()
    r = tree_radius(z)
    a = random.uniform(0, 2 * math.pi)
    start = Vector((0.5 * r * math.cos(a), 0.5 * r * math.sin(a), z))
    tilt = math.radians(random.uniform(10, 35))
    out = Vector((math.cos(a), math.sin(a), 0)) * math.cos(tilt)
    out.z = -math.sin(tilt)
    out.normalize()
    length = 0.55 * r + 0.15
    thick = 0.05 + 0.06 * (r / TREE_R)
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=5, radius1=thick, radius2=0.004,
                          depth=length, matrix=orient(start + out * (length / 2), out))
obj_from(bm, "Branches", mat_needle, C_TREE)

bm = bmesh.new()
for _ in range(LIGHTS):  # 暖白小灯：密密麻麻
    p = surface_point(random_height(), push=-0.02, depth_jitter=0.3)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.014, matrix=Matrix.Translation(p))
obj_from(bm, "FairyLights", mat_bulb, C_TREE, smooth=True)

groups = [bmesh.new() for _ in ornament_mats]  # 香槟金 / 浅金 / 象牙白球
for _ in range(ORNAMENTS):
    z = random_height()
    if z > TREE_TOP - 0.15:
        continue
    p = surface_point(z, push=0.0, depth_jitter=0.2)
    size = random.uniform(0.035, 0.06) if random.random() < 0.7 else random.uniform(0.07, 0.095)
    bmesh.ops.create_uvsphere(random.choice(groups), u_segments=16, v_segments=10, radius=size,
                              matrix=Matrix.Translation(p))
for g, m in zip(groups, ornament_mats):
    obj_from(g, f"Ornaments_{m.name[4:]}", m, C_TREE, smooth=True)

bm = bmesh.new()  # 奶油色缎带大蝴蝶结：分几层错开排列
tiers = [(0.75, 6), (1.2, 5), (1.65, 4), (2.1, 3), (2.5, 2)]
placed = 0
for ti, (z, n) in enumerate(tiers):
    for k in range(n):
        if placed >= BOWS:
            break
        a = 2 * math.pi * (k + 0.5 * (ti % 2)) / n + random.uniform(-0.15, 0.15)
        zz = z + random.uniform(-0.08, 0.08)
        r = tree_radius(zz) + 0.13   # 放在树枝尖外面一点，不会被树枝戳穿
        outv = Vector((math.cos(a), math.sin(a), 0.18)).normalized()
        up = Vector((0, 0, 1))
        xv = up.cross(outv).normalized()
        yv = outv.cross(xv).normalized()
        L = 0.26 - 0.03 * ti
        bow(bm, frame_matrix(Vector((r * math.cos(a), r * math.sin(a), zz)), xv, yv, outv), L)
        placed += 1
obj_from(bm, "Bows", mat_ribbon, C_TREE, smooth=True)

bm = bmesh.new()  # 树顶星星（香槟金，发光）
outer, inner, n = 0.2, 0.085, 5
ring = []
for i in range(n * 2):
    ang = math.pi / 2 + i * math.pi / n
    rad = outer if i % 2 == 0 else inner
    ring.append(bm.verts.new((rad * math.cos(ang), 0, rad * math.sin(ang))))
front, back = bm.verts.new((0, -0.05, 0)), bm.verts.new((0, 0.05, 0))
for i in range(n * 2):
    v1, v2 = ring[i], ring[(i + 1) % (n * 2)]
    bm.faces.new((front, v2, v1))
    bm.faces.new((back, v1, v2))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
obj_from(bm, "Star", mat_star, C_TREE).location = (0, 0, TREE_TOP + 0.13)

bm = bmesh.new()  # 树裙：白色毛毯（边缘不规则的圆）
cverts = [bm.verts.new((0, 0, 0.03))]
SEG = 72
for i in range(SEG):
    a = 2 * math.pi * i / SEG
    r = 1.3 + 0.07 * math.sin(a * 5) + 0.04 * math.sin(a * 13 + 1) + random.uniform(-0.02, 0.02)
    cverts.append(bm.verts.new((r * math.cos(a), r * math.sin(a), 0.015 + random.uniform(0, 0.02))))
for i in range(SEG):
    bm.faces.new((cverts[0], cverts[1 + i], cverts[1 + (i + 1) % SEG]))
obj_from(bm, "TreeSkirt", mat_fur, C_TREE, smooth=True)

# ============ 礼物：奶油 / 象牙白盒子 + 金色或奶油丝带 + 顶上的小蝴蝶结；金框灯笼 ============
RIB_TILE = 0.3   # 缎带 UV：u = 沿长度走了多少米 / RIB_TILE；v = 0 和 1 是缎带的两条边（网页里在这里画金边）


def ribbon(bm, uvl, pts, sides, width, closed=False):
    """一条带 UV 的缎带：沿 pts 走，宽度方向是 sides（每个点一个单位向量）。双面显示"""
    rows, dist = [], 0.0
    for k, (p, sd) in enumerate(zip(pts, sides)):
        if k:
            dist += (p - pts[k - 1]).length
        rows.append((bm.verts.new(p - sd * width / 2), bm.verts.new(p + sd * width / 2), dist / RIB_TILE))
    if closed:
        rows.append((rows[0][0], rows[0][1], (dist + (pts[0] - pts[-1]).length) / RIB_TILE))
    for (a0, b0, u0), (a1, b1, u1) in zip(rows, rows[1:]):
        f = bm.faces.new((a0, b0, b1, a1))
        for loop, uv in zip(f.loops, ((u0, 0.0), (u0, 1.0), (u1, 1.0), (u1, 0.0))):
            loop[uvl].uv = uv


def rounded_rect(hx, top, bot, c=0.008, steps=4):
    """绕盒子一圈的路径（XZ 平面，逆时针），四个角是圆角，缎带贴着盒子转弯才自然"""
    pts = []
    for cx, cz, a0 in ((hx - c, top - c, 0), (-hx + c, top - c, 90), (-hx + c, bot + c, 180), (hx - c, bot + c, 270)):
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            pts.append((cx + c * math.cos(a), cz + c * math.sin(a)))
    return pts


def soft_bow(bm, uvl, F, L, w, hx, hy, sz, round_):
    """松软下垂的蝴蝶结（局部坐标：X、Y 沿两条缎带，Z 朝上，原点在盒顶中心）。
    两个真正的缎带圈（空心、往外下垂、有一点扭转）+ 中间一个结 + 两条飘带沿着盒顶走到边上，再从侧面垂下来"""
    R3 = F.to_3x3()
    N = 30
    for sgn, yaw, size in ((1, 0.5, 1.0), (-1, 0.45, 0.92)):   # 两个圈都往前转一点：从前面看得到缎带的面，不只是一条边
        Y = Matrix.Rotation(yaw, 3, 'Z')
        pts, sides = [], []
        for k in range(N + 1):
            t = 2 * math.pi * k / N
            reach = (1 - math.cos(t)) / 2                       # 0 在结那里，1 在圈的最外端
            x = sgn * L * size * reach
            up = 0.4 * L * size * math.sin(t) if t <= math.pi else 0.05 * L * math.sin(t)
            z = 0.06 * L + up - 0.2 * L * size * reach ** 2     # 圈的外端往下垂（软的缎带撑不住自己）
            y = 0.1 * L * math.sin(t) * sgn                     # 上下两层错开一点，像被捏过
            z = max(z, 0.008)
            pts.append(F @ (Y @ Vector((x, y, z))))
            phi = 0.75 * math.sin(t / 2) * sgn                  # 缎带沿着圈扭过来，圈看起来是鼓的
            sides.append(R3 @ (Y @ Vector((0, math.cos(phi), math.sin(phi)))))
        ribbon(bm, uvl, pts, sides, w * 1.5, closed=True)
    # 中间的结：一小段缎带绕着两个圈的根部包一圈
    pts, sides = [], []
    for k in range(17):
        t = 2 * math.pi * k / 16
        pts.append(F @ Vector((0, 0.075 * L * math.cos(t), 0.08 * L + 0.07 * L * math.sin(t))))
        sides.append(R3 @ Vector((1, 0, 0)))
    ribbon(bm, uvl, pts[:-1], sides[:-1], w * 1.1, closed=True)
    # 两条飘带：沿盒顶斜着走到边上，再从侧面垂下来
    for dx, dy, drop in ((0.62, -0.78, 0.55), (-0.5, -0.86, 0.42)):
        d = Vector((dx, dy, 0)).normalized()
        if round_:
            t_edge, n = hx, d.copy()
        elif hx / max(abs(d.x), 1e-6) < hy / max(abs(d.y), 1e-6):
            t_edge, n = hx / abs(d.x), Vector((math.copysign(1, d.x), 0, 0))
        else:
            t_edge, n = hy / abs(d.y), Vector((0, math.copysign(1, d.y), 0))
        perp = Vector((-d.y, d.x, 0))
        pts, sides = [], []
        for k in range(10):                                     # 盒顶上：有一点起伏
            u = k / 9
            pts.append(Vector((d.x * t_edge * u, d.y * t_edge * u, 0.007 + 0.004 * math.sin(u * math.pi * 2.3))))
            sides.append(perp)
        edge = Vector((d.x * t_edge, d.y * t_edge, 0))
        side_perp = (perp - n * perp.dot(n)).normalized()
        for k in range(1, 9):                                   # 侧面：垂下来，末端稍微离开盒子
            u = k / 8
            pts.append(edge + n * (0.006 + 0.012 * u * u) + Vector((0, 0, -sz * drop * u)))
            sides.append(side_perp)
        ribbon(bm, uvl, [F @ p for p in pts], [(R3 @ v).normalized() for v in sides], w)


def gift_box(i, x, y, sx, sy, sz, rot, mat, rib, round_=False):
    R = Matrix.Rotation(rot, 4, 'Z')
    base = Matrix.Translation((x, y, 0.0)) @ R
    bm = bmesh.new()
    if round_:   # 圆帽盒：盒身 + 稍大一点的盖子
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=48, radius1=sx / 2, radius2=sx / 2,
                              depth=sz * 0.86, matrix=base @ Matrix.Translation((0, 0, sz * 0.43)))
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=48, radius1=sx / 2 + 0.012,
                              radius2=sx / 2 + 0.012, depth=sz * 0.16, matrix=base @ Matrix.Translation((0, 0, sz * 0.92)))
    else:
        box(bm, base @ Vector((0, 0, sz / 2)), (sx, sy, sz), R)
    g = obj_from(bm, f"Gift_{i}", mat, C_GIFTS, smooth=False)
    g["round"] = bool(round_)                 # 导出到网页（userData.round）：圆盒的纹理绕一圈展开
    bevel(g, width=0.006, segments=3)        # 真的盒子边角都有一点圆，不是刀切的
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.verify()
    w = min(sx, sy) * 0.12
    hx, hy = (sx / 2 + 0.012, sx / 2 + 0.012) if round_ else (sx / 2, sy / 2)
    e = 0.0025                               # 缎带离盒面一点点，避免闪烁
    for frame_rot, h in ((0, hx), (math.pi / 2, hy)):  # 十字缎带：每条都绕盒子一整圈（带圆角）
        Fm = base @ Matrix.Rotation(frame_rot, 4, 'Z')
        if round_:   # 圆帽盒：缎带先贴着盖子，到盖子下沿再收进去贴着盒身
            rb, rl, zl = sx / 2 + e, sx / 2 + 0.012 + e, sz * 0.84
            path = [(rb, -e), (rb, zl - 0.004), (rb + 0.004, zl), (rl, zl + 0.002), (rl, sz - 0.006), (rl - 0.006, sz + e),
                    (-rl + 0.006, sz + e), (-rl, sz - 0.006), (-rl, zl + 0.002), (-rb - 0.004, zl), (-rb, zl - 0.004), (-rb, -e)]
        else:
            path = rounded_rect(h + e, sz + e, -e)
        pts = [Fm @ Vector((px, 0, pz)) for px, pz in path]
        side = (Fm.to_3x3() @ Vector((0, 1, 0))).normalized()
        ribbon(bm, uvl, pts, [side] * len(pts), w, closed=True)
    F = base @ Matrix.Translation((0, 0, sz + e))
    soft_bow(bm, uvl, F, min(sx, sy) * 0.42, w, hx, hy, sz, round_)
    obj_from(bm, f"Ribbon_{i}", rib, C_GIFTS, smooth=True)


# x, y, 宽, 深, 高, 转角, 材质, 丝带, 圆盒？   （都放在树裙边上和外面，网页里不用再挪）
GIFTS = [
    (-1.05, -0.95, 0.42, 0.36, 0.30, 0.25, 0, mat_goldrib, False),
    (-0.45, -1.35, 0.30, 0.30, 0.22, -0.3, 2, mat_giftrib, False),
    (0.20, -1.45, 0.40, 0.40, 0.34, 0.0, 1, mat_goldrib, True),
    (0.85, -1.10, 0.36, 0.30, 0.26, 0.5, 3, mat_giftrib, False),
    (1.30, -0.45, 0.30, 0.30, 0.42, -0.2, 0, mat_goldrib, False),
    (-1.45, -0.25, 0.34, 0.34, 0.26, 0.0, 2, mat_goldrib, True),
    (-0.15, -1.85, 0.24, 0.22, 0.16, 0.4, 0, mat_goldrib, False),
    (1.05, 0.75, 0.40, 0.34, 0.30, 0.3, 1, mat_giftrib, False),
    (-1.20, 0.80, 0.36, 0.36, 0.34, -0.4, 3, mat_goldrib, True),
]
for i, (x, y, sx, sy, sz, rot, mi, rib, rnd) in enumerate(GIFTS):
    gift_box(i, x, y, sx, sy, sz, rot, gift_mats[mi], rib, rnd)

lantern_bm, candle_bm, flame_bm = bmesh.new(), bmesh.new(), bmesh.new()


def candle(x, y, z, r, h):
    bmesh.ops.create_cone(candle_bm, cap_ends=True, cap_tris=False, segments=16, radius1=r, radius2=r, depth=h,
                          matrix=Matrix.Translation((x, y, z + h / 2)))
    bmesh.ops.create_uvsphere(flame_bm, u_segments=8, v_segments=6, radius=0.012,
                              matrix=Matrix.Translation((x, y, z + h + 0.02)) @ Matrix.Diagonal((0.7, 0.7, 2.0, 1)))


def lantern(x, y, s, hgt):
    """金色细框的玻璃灯笼，里面一根蜡烛（玻璃在网页里很贵，所以只做框）"""
    e = 0.012
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(lantern_bm, Vector((x + sx * s / 2, y + sy * s / 2, hgt / 2)), (e, e, hgt))
    for zz in (0.01, hgt):
        for sx in (-1, 1):
            box(lantern_bm, Vector((x + sx * s / 2, y, zz)), (e, s, e))
            box(lantern_bm, Vector((x, y + sx * s / 2, zz)), (s, e, e))
    box(lantern_bm, Vector((x, y, hgt + 0.03)), (s * 0.5, s * 0.5, 0.05))
    bmesh.ops.create_cone(lantern_bm, cap_ends=False, segments=16, radius1=0.035, radius2=0.035, depth=0.006,
                          matrix=Matrix.Translation((x, y, hgt + 0.09)) @ Matrix.Rotation(math.pi / 2, 4, 'X'))
    candle(x, y, 0.0, s * 0.18, hgt * 0.45)


lantern(0.62, -1.75, 0.24, 0.36)
lantern(-1.55, -1.05, 0.2, 0.3)
lantern(1.62, 0.12, 0.26, 0.42)

# ============ 房间：奶油色墙 + 白色墙板 + 落地窗 + 窗帘 + 壁炉 + 边桌 ============
S, T = ROOM_HALF, 0.2
walls, trim = bmesh.new(), bmesh.new()
# 后墙（+Y）：中间挖出落地窗
x0, x1 = WIN_X
z0, z1 = WIN_Z
box(walls, Vector(((-S + x0) / 2, S + T / 2, ROOM_H / 2)), (x0 + S, T, ROOM_H))
box(walls, Vector(((x1 + S) / 2, S + T / 2, ROOM_H / 2)), (S - x1, T, ROOM_H))
box(walls, Vector(((x0 + x1) / 2, S + T / 2, z0 / 2)), (x1 - x0, T, z0))
box(walls, Vector(((x0 + x1) / 2, S + T / 2, (z1 + ROOM_H) / 2)), (x1 - x0, T, ROOM_H - z1))
box(walls, Vector((0, -S - T / 2, ROOM_H / 2)), (2 * S, T, ROOM_H))          # 前墙
box(walls, Vector((-S - T / 2, 0, ROOM_H / 2)), (T, 2 * S, ROOM_H))          # 左墙
box(walls, Vector((S + T / 2, 0, ROOM_H / 2)), (T, 2 * S, ROOM_H))           # 右墙
obj_from(walls, "Room_Walls", mat_wall, C_ROOM)

bm = bmesh.new()
box(bm, Vector((0, 0, ROOM_H + 0.05)), (2 * S, 2 * S, 0.1))
obj_from(bm, "Room_Ceiling", mat_ceiling, C_ROOM)
bm = bmesh.new()  # 天花板：格子梁（藻井）+ 中间的圆形灯盘装饰
for k in range(-2, 3):
    box(bm, Vector((k * 2.4, 0, ROOM_H - 0.07)), (0.14, 2 * S, 0.14))
    box(bm, Vector((0, k * 2.4, ROOM_H - 0.07)), (2 * S, 0.14, 0.14))
for r_, h_ in ((0.9, 0.05), (0.62, 0.09), (0.3, 0.14)):
    bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r_, radius2=r_, depth=h_,
                          matrix=Matrix.Translation((0, 0, ROOM_H - h_ / 2)))
obj_from(bm, "Room_CeilingTrim", mat_trim, C_ROOM)


def wall_frame(p0, p1, normal, z_lo, z_hi, w=0.05, d=0.025):
    """墙上的长方形装饰线框（p0→p1 是墙面上的水平线段，normal 指向房间里）"""
    dirv = (p1 - p0).normalized()
    length = (p1 - p0).length
    off = normal * (d / 2)
    rot = frame_matrix(Vector(), dirv, normal, Vector((0, 0, 1))).to_3x3().to_4x4()
    for zz in (z_lo, z_hi):
        box(trim, (p0 + p1) / 2 + off + Vector((0, 0, zz)), (length, d, w), rot)
    for p in (p0, p1):
        box(trim, p + off + Vector((0, 0, (z_lo + z_hi) / 2)), (w, d, z_hi - z_lo), rot)


def panelled_wall(a, b, normal, skip=None):
    """一面墙：踢脚线 + 顶角线 + 上下两层装饰线框"""
    dirv = (b - a).normalized()
    length = (b - a).length
    rot = frame_matrix(Vector(), dirv, normal, Vector((0, 0, 1))).to_3x3().to_4x4()
    mid = (a + b) / 2
    box(trim, mid + normal * 0.012 + Vector((0, 0, 0.09)), (length, 0.024, 0.18), rot)          # 踢脚线
    box(trim, mid + normal * 0.03 + Vector((0, 0, ROOM_H - 0.08)), (length, 0.06, 0.16), rot)   # 顶角线
    box(trim, mid + normal * 0.015 + Vector((0, 0, 0.95)), (length, 0.03, 0.05), rot)           # 腰线
    n = max(1, round(length / 1.6))
    for k in range(n):
        q0 = a + dirv * (length * k / n + 0.18)
        q1 = a + dirv * (length * (k + 1) / n - 0.18)
        if skip and skip(q0, q1):
            continue
        wall_frame(q0, q1, normal, 0.3, 0.8)
        wall_frame(q0, q1, normal, 1.15, ROOM_H - 0.4)


inside = S - 0.001
panelled_wall(Vector((x1 + 0.9, inside, 0)), Vector((S, inside, 0)), Vector((0, -1, 0)))            # 后墙（窗右边）
panelled_wall(Vector((-S, inside, 0)), Vector((x0 - 0.9, inside, 0)), Vector((0, -1, 0)))           # 后墙（窗左边）
panelled_wall(Vector((-S, -inside, 0)), Vector((S, -inside, 0)), Vector((0, 1, 0)))                 # 前墙
panelled_wall(Vector((-inside, -S, 0)), Vector((-inside, S, 0)), Vector((1, 0, 0)))                 # 左墙
panelled_wall(Vector((inside, -S, 0)), Vector((inside, S, 0)), Vector((-1, 0, 0)),
              skip=lambda q0, q1: abs((q0.y + q1.y) / 2 - 0.5) < 1.6)                               # 右墙（壁炉那里不要线框）

# 落地窗：外框 + 三扇法式窗（中间竖框 + 横框）
fw, fd = 0.07, 0.1
wy = S + 0.02
box(trim, Vector(((x0 + x1) / 2, wy, z0)), (x1 - x0 + fw, fd, fw))
box(trim, Vector(((x0 + x1) / 2, wy, z1)), (x1 - x0 + fw, fd, fw))
bays = 3
for k in range(bays + 1):
    xx = x0 + (x1 - x0) * k / bays
    box(trim, Vector((xx, wy, (z0 + z1) / 2)), (fw * 1.3, fd, z1 - z0))
for k in range(bays):
    cx = x0 + (x1 - x0) * (k + 0.5) / bays
    box(trim, Vector((cx, wy, (z0 + z1) / 2)), (fw * 0.7, fd * 0.8, z1 - z0))                      # 两扇窗之间
    for zz in (z0 + (z1 - z0) * f for f in (0.28, 0.56, 0.8)):
        box(trim, Vector((cx, wy, zz)), ((x1 - x0) / bays, fd * 0.7, fw * 0.5))
box(trim, Vector(((x0 + x1) / 2, S - 0.06, z0 + 0.03)), (x1 - x0 + 0.3, 0.14, 0.06))              # 窗台
obj_from(trim, "Room_Trim", mat_trim, C_ROOM)

bm = bmesh.new()  # 窗帘：两边各一幅，竖向的褶皱（正弦波）
for cx0, cx1 in ((x0 - 0.85, x0 + 0.1), (x1 - 0.1, x1 + 0.85)):
    NX, NZ = 40, 2
    grid = []
    for iz in range(NZ + 1):
        row = []
        zz = 0.02 + (ROOM_H - 0.25) * iz / NZ
        for ix in range(NX + 1):
            u = ix / NX
            xx = cx0 + (cx1 - cx0) * u
            yy = S - 0.16 - 0.05 * math.sin(u * math.pi * 9) - 0.02 * math.sin(u * math.pi * 23)
            row.append(bm.verts.new((xx, yy, zz)))
        grid.append(row)
    for iz in range(NZ):
        for ix in range(NX):
            bm.faces.new((grid[iz][ix], grid[iz][ix + 1], grid[iz + 1][ix + 1], grid[iz + 1][ix]))
obj_from(bm, "Room_Curtains", mat_curtain, C_ROOM, smooth=True)

bm = bmesh.new()  # 窗帘杆（黄铜）
bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.022, radius2=0.022, depth=(x1 - x0) + 2.0,
                      matrix=Matrix.Translation(((x0 + x1) / 2, S - 0.16, ROOM_H - 0.2)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
for xx in (x0 - 1.0, x1 + 1.0):
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.045, matrix=Matrix.Translation((xx, S - 0.16, ROOM_H - 0.2)))
obj_from(bm, "Room_Brass", mat_brass, C_ROOM, smooth=True)

# 壁炉：右墙（+X），面朝树
FX, FY = S - 0.2, 0.5
marble = bmesh.new()
box(marble, Vector((FX, FY - 0.82, 0.62)), (0.36, 0.34, 1.24))       # 左柱
box(marble, Vector((FX, FY + 0.82, 0.62)), (0.36, 0.34, 1.24))       # 右柱
box(marble, Vector((FX, FY, 1.06)), (0.36, 1.98, 0.36))              # 横梁
box(marble, Vector((FX - 0.04, FY, 1.28)), (0.5, 2.3, 0.07))         # 壁炉架（台面）
box(marble, Vector((FX - 0.1, FY, 0.04)), (0.62, 2.1, 0.08))         # 底座
obj_from(marble, "Room_Fireplace", mat_marble, C_ROOM)
bm = bmesh.new()
box(bm, Vector((FX + 0.08, FY, 0.48)), (0.2, 1.3, 0.96))
obj_from(bm, "Room_Firebox", mat_firebox, C_ROOM)
bm = bmesh.new()
for k in range(3):
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.06, radius2=0.055, depth=0.75,
                          matrix=Matrix.Translation((FX, FY + (k - 1) * 0.12, 0.16 + 0.07 * (k % 2)))
                          @ Matrix.Rotation(math.pi / 2, 4, 'X') @ Matrix.Rotation(0.2 * (k - 1), 4, 'Y'))
obj_from(bm, "Room_Logs", mat_logs, C_ROOM)
bm = bmesh.new()
for k in range(9):
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.07, radius2=0.0, depth=random.uniform(0.2, 0.38),
                          matrix=Matrix.Translation((FX - 0.02, FY + random.uniform(-0.35, 0.35), 0.38)))
obj_from(bm, "Room_Fire", mat_fire, C_ROOM)
bm = bmesh.new()  # 壁炉架上的松枝花环（垂下来的弧线）
for k in range(90):
    u = k / 89
    yy = FY - 1.15 + 2.3 * u
    sag = 0.22 * (1 - (2 * u - 1) ** 2) if 0.1 < u < 0.9 else 0
    p = Vector((FX - 0.24 + random.uniform(-0.04, 0.04), yy, 1.33 - sag * 0.6 + random.uniform(-0.04, 0.04)))
    d = Vector((random.uniform(-1, -0.2), random.uniform(-1, 1), random.uniform(-0.6, 0.6))).normalized()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.035, radius2=0.003, depth=0.16, matrix=orient(p + d * 0.08, d))
obj_from(bm, "Room_Garland", mat_needle, C_ROOM)
for k, hh in enumerate((0.34, 0.26, 0.42, 0.3)):  # 壁炉架上的蜡烛
    if SHOW_ROOM:
        candle(FX - 0.05, FY - 0.75 + k * 0.5, 1.315, 0.035, hh)
# 大理石边桌（窗前偏左）+ 三根蜡烛
TX, TY = -3.1, 1.6
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=0.5, radius2=0.5, depth=0.06, matrix=Matrix.Translation((TX, TY, 0.48)))
bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=0.24, radius2=0.3, depth=0.45, matrix=Matrix.Translation((TX, TY, 0.225)))
obj_from(bm, "Room_Table", mat_marble, C_ROOM, smooth=True)
for dx, dy, hh in ((-0.15, -0.05, 0.26), (0.05, 0.12, 0.18), (0.16, -0.12, 0.12)):
    if SHOW_ROOM:
        candle(TX + dx, TY + dy, 0.51, 0.04, hh)
obj_from(lantern_bm, "Lanterns", mat_brass, C_GIFTS)
obj_from(candle_bm, "Candles", mat_candle, C_GIFTS, smooth=True)
obj_from(flame_bm, "CandleFlames", mat_flame, C_GIFTS, smooth=True)

bm = bmesh.new()  # 地板（Blender 渲染用；网页里用 JS 做带倒影的大理石地板，所以不导出）
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=S)
obj_from(bm, "Floor", mat_floor, C_ROOM)

# ============ 窗外：雪夜巴黎 ============
facades, roofs, lit, dark, iron = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()
facade_bms = {i: bmesh.new() for i in range(len(facade_mats))}


def building(xa, xb, y_face, facing, floors=6, depth=14.0, axis='x'):
    """一栋奥斯曼式建筑。axis='x'：立面沿 X 方向、朝 facing（±Y）；axis='y'：立面沿 Y、朝 facing（±X）"""
    fh = 3.1
    h = floors * fh + 0.6
    mi = random.randrange(len(facade_mats))
    w = xb - xa
    if axis == 'x':
        c = Vector(((xa + xb) / 2, y_face - facing * depth / 2, h / 2))
        size = (w, depth, h)
        along, out = Vector((1, 0, 0)), Vector((0, facing, 0))
        face0 = Vector((xa, y_face, 0))
    else:
        c = Vector((y_face - facing * depth / 2, (xa + xb) / 2, h / 2))
        size = (depth, w, h)
        along, out = Vector((0, 1, 0)), Vector((facing, 0, 0))
        face0 = Vector((y_face, xa, 0))
    box(facade_bms[mi], c, size)
    # 蓝灰色斜屋顶（梯形台）+ 屋顶上的雪
    rb = bmesh.new()
    bmesh.ops.create_cube(rb, size=1.0)
    for v in rb.verts:
        if v.co.z > 0:
            v.co.x *= 0.72 if axis == 'x' else 0.55
            v.co.y *= 0.55 if axis == 'x' else 0.72
    rh = 3.4
    for v in rb.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * rh)) + Vector((c.x, c.y, h + rh / 2))
    tmp = bpy.data.meshes.new("tmp")
    rb.to_mesh(tmp)
    rb.free()
    roofs.from_mesh(tmp)
    bpy.data.meshes.remove(tmp)
    # 窗户：每层一排；底层是宽的店面橱窗（都亮着）；二层和五层有长阳台
    rot = frame_matrix(Vector(), along, out, Vector((0, 0, 1))).to_3x3().to_4x4()
    ncol = max(2, int(w / 2.2))
    for fl in range(floors):
        zc = 0.6 + fl * fh + fh * 0.5
        for k in range(ncol):
            p = face0 + along * (w * (k + 0.5) / ncol) + out * 0.03 + Vector((0, 0, zc))
            if fl == 0:
                box(lit, p, (w / ncol * 0.75, 0.04, 2.2), rot)
            else:
                box(lit if random.random() < 0.55 else dark, p, (0.95, 0.04, 1.85 if fl < floors - 1 else 1.4), rot)
        if fl in (1, 4):
            box(iron, face0 + along * (w / 2) + out * 0.35 + Vector((0, 0, 0.6 + fl * fh + 0.1)), (w, 0.7, 0.12), rot)
            box(iron, face0 + along * (w / 2) + out * 0.68 + Vector((0, 0, 0.6 + fl * fh + 0.55)), (w, 0.04, 0.9), rot)
    for k in range(ncol):  # 屋顶上的老虎窗（亮）
        if random.random() < 0.6:
            p = face0 + along * (w * (k + 0.5) / ncol) - out * 1.3 + Vector((0, 0, h + 1.2))
            box(lit, p, (0.7, 0.05, 1.0), rot)


# 对面一排（立面朝房间 = 朝 -Y），中间给大道留出空隙
xs = [-46, -32, -19, AVENUE_X[0]]
for a, b in zip(xs, xs[1:]):
    building(a + 0.3, b - 0.3, STREET_Y, -1, floors=random.choice((4, 5)))
xs = [AVENUE_X[1], 9, 21, 34, 48]
for a, b in zip(xs, xs[1:]):
    building(a + 0.3, b - 0.3, STREET_Y, -1, floors=random.choice((4, 5)))
# 大道两边（往远处延伸）
for y in range(int(STREET_Y) + 16, 130, 16):
    building(y - 15.7, y - 0.3, AVENUE_X[0], 1, floors=5, axis='y')
    building(y - 15.7, y - 0.3, AVENUE_X[1], -1, floors=5, axis='y')
# 大道尽头的楼
building(AVENUE_X[0] - 6, AVENUE_X[1] + 6, 140, -1, floors=5)
# 转角那栋带青绿色圆顶的楼（像歌剧院）
bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=4.2,
                          matrix=Matrix.Translation((AVENUE_X[1] + 5, STREET_Y + 5, 5 * 3.1 + 0.6 + 2.0)) @ Matrix.Diagonal((1, 1, 1.25, 1)))
obj_from(bm, "Street_Dome", mat_dome, C_STREET, smooth=True)

for i, fb in facade_bms.items():
    obj_from(fb, f"Street_Facade{i}", facade_mats[i], C_STREET)
obj_from(roofs, "Street_Roofs", mat_roof, C_STREET)
obj_from(lit, "Street_WindowsLit", mat_win_lit, C_STREET)
obj_from(dark, "Street_WindowsDark", mat_win_dark, C_STREET)
obj_from(iron, "Street_Balconies", mat_iron, C_STREET)

bm = bmesh.new()  # 雪地
box(bm, Vector((0, 75, -0.05)), (140, 138, 0.1))
obj_from(bm, "Street_Snow", mat_snow, C_STREET)

# 路灯（深绿铸铁 + 暖色灯罩）和粉色发光的行道树
posts, glows, bark, pink, gold = bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new(), bmesh.new()


def lamp_post(x, y):
    bmesh.ops.create_cone(posts, cap_ends=True, segments=8, radius1=0.09, radius2=0.05, depth=4.0, matrix=Matrix.Translation((x, y, 2.0)))
    bmesh.ops.create_cone(posts, cap_ends=True, segments=8, radius1=0.18, radius2=0.1, depth=0.4, matrix=Matrix.Translation((x, y, 0.2)))
    bmesh.ops.create_uvsphere(glows, u_segments=10, v_segments=8, radius=0.24, matrix=Matrix.Translation((x, y, 4.25)) @ Matrix.Diagonal((1, 1, 1.4, 1)))


def pink_tree(x, y, n=110):
    bmesh.ops.create_cone(bark, cap_ends=True, segments=7, radius1=0.16, radius2=0.08, depth=3.2, matrix=Matrix.Translation((x, y, 1.6)))
    for k in range(5):
        d = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(0.8, 1.6))).normalized()
        bmesh.ops.create_cone(bark, cap_ends=True, segments=5, radius1=0.06, radius2=0.01, depth=2.2,
                              matrix=orient(Vector((x, y, 2.8)) + d * 1.1, d))
    for k in range(n):   # 一团粉色小灯（椭球形树冠）
        u = Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1))).normalized() * random.random() ** 0.4
        p = Vector((x + u.x * 1.8, y + u.y * 1.8, 4.1 + u.z * 1.5))
        bmesh.ops.create_icosphere(pink, subdivisions=1, radius=0.045, matrix=Matrix.Translation(p))


for x in range(-40, 44, 9):
    lamp_post(x + 2, 10.5)
    lamp_post(x + 6.5, STREET_Y - 2.5)
for x in range(-41, 44, 8):
    if AVENUE_X[0] - 1 < x < AVENUE_X[1] + 1:
        continue
    pink_tree(x, 12.5)
    pink_tree(x + 4, STREET_Y - 4.5)
for y in range(int(STREET_Y) + 8, 120, 12):
    lamp_post(AVENUE_X[0] + 1.0, y)
    lamp_post(AVENUE_X[1] - 1.0, y + 6)
    pink_tree(AVENUE_X[0] + 1.3, y + 3, 70)
    pink_tree(AVENUE_X[1] - 1.3, y + 9, 70)
# 大道远处的一棵金色大圣诞树
GT = Vector(((AVENUE_X[0] + AVENUE_X[1]) / 2, 75, 0))
bmesh.ops.create_cone(bark, cap_ends=True, segments=16, radius1=3.2, radius2=0.0, depth=11, matrix=Matrix.Translation(GT + Vector((0, 0, 6.0))))
for k in range(420):
    z = random.uniform(0.3, 1) ** 0.6
    hz = 0.5 + 11 * (1 - z)
    r = 3.2 * z * random.uniform(0.85, 1.05) + 0.1
    a = random.uniform(0, 2 * math.pi)
    bmesh.ops.create_icosphere(gold, subdivisions=1, radius=0.08, matrix=Matrix.Translation(GT + Vector((r * math.cos(a), r * math.sin(a), hz))))
obj_from(posts, "Street_LampPosts", mat_lamp_iron, C_STREET)
obj_from(glows, "Street_LampGlow", mat_lampglow, C_STREET, smooth=True)
obj_from(bark, "Street_Trees", mat_bark, C_STREET)
obj_from(pink, "Street_PinkLights", mat_pink, C_STREET, smooth=True)
obj_from(gold, "Street_GoldLights", mat_goldlights, C_STREET, smooth=True)

# 只要圣诞树：删掉房间和街道（代码留着，SHOW_ROOM = True 就能再生成回来）
if not SHOW_ROOM:
    for c in (C_ROOM, C_STREET):
        for o in list(c.objects):
            bpy.data.objects.remove(o, do_unlink=True)

# ============ 灯光（只用于 Blender 渲染；网页里在 js/scene.js 重建） ============
for i, z in enumerate([0.8, 1.4, 2.0, 2.5]):
    light('POINT', (0, 0, z), 110 - i * 18, 2700, size=0.6, coll=C_LIGHTS)
light('POINT', (0, -1.8, 1.5), 45, 2900, size=1.0, coll=C_LIGHTS)                     # 树正面
if SHOW_ROOM: light('AREA', ((x0 + x1) / 2, S - 0.3, 2.0), 260, 9000, size=4.0, target=(0, 0, 1.2), coll=C_LIGHTS)  # 窗外进来的冷光
if SHOW_ROOM: light('POINT', (FX - 0.6, FY, 0.5), 140, 1900, size=0.4, coll=C_LIGHTS)                # 壁炉火光
if SHOW_ROOM: light('POINT', (TX, TY, 1.0), 12, 1900, size=0.2, coll=C_LIGHTS)                       # 边桌蜡烛
if SHOW_ROOM: light('AREA', (0, 0, ROOM_H - 0.2), 220, 3000, size=6.0, target=(0, 0, 0), coll=C_LIGHTS)  # 天花板柔光（房间整体亮度）
if SHOW_ROOM: light('AREA', ((x0 + x1) / 2, STREET_Y - 8, 14), 3000, 2600, size=30.0, target=((x0 + x1) / 2, STREET_Y, 6), coll=C_LIGHTS)  # 街上的暖光照亮立面
world_color(hex_color(C_SKY) if SHOW_ROOM else hex_color("#0b0806"), 0.6 if SHOW_ROOM else 0.3)

# ============ 相机：和网页默认视角一样（低角度仰拍） ============
camera((0.3, -4.6, 0.35), (0, 0, 1.55), lens=22)
if os.path.exists("ref/tree_living_room.jpg"):
    reference_overlay(bpy.context.scene.camera, os.path.abspath("ref/tree_living_room.jpg"), 0.35)

if RENDER_TO:
    render_setup('CYCLES', samples=48 if PREVIEW else 192, resolution=(540, 675) if PREVIEW else (1080, 1350), exposure=0.0, try_gpu=USE_GPU)
    glare(1.0)
    render_to(os.path.abspath(RENDER_TO))
print("✓ 场景完成")
