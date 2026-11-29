# =====================================================================
#  把场景导出成 christmas_tree.glb：树、礼物、灯笼和蜡烛（SHOW_ROOM = True 时还有房间和窗外街道）。
#  不导出地板
#
#  方法 A，在 Blender 里：Scripting → New → 粘贴 → ▶ Run Script
#          文件会存到 .blend 所在的文件夹（.blend 没保存过就存到当前工作目录）
#
#  方法 B，命令行（不用打开 Blender 界面）：
#     blender -b 你的文件.blend --python export_glb.py -- christmas_tree.glb
#  或者直接从生成脚本出发，一步生成加导出：
#     blender -b --python christmas_tree.py --python export_glb.py -- christmas_tree.glb
# =====================================================================

import bpy
import os
import sys

EXCLUDE = {"Floor"}   # 不想导出的物体

# 输出路径：命令行里 "--" 后面的参数；没有就用默认路径
ARGS = [a for a in (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []) if not a.startswith("--")]
if ARGS:
    out = os.path.abspath(ARGS[0])
else:
    folder = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
    out = os.path.join(folder, "christmas_tree.glb")

# 只选中要导出的网格物体
count = 0
for obj in bpy.context.scene.objects:
    keep = obj.type == 'MESH' and obj.name not in EXCLUDE
    obj.select_set(keep)
    count += keep

bpy.ops.export_scene.gltf(
    filepath=out,
    export_format='GLB',      # 打包成一个 .glb 文件
    use_selection=True,       # 只导出选中的物体
    export_apply=True,        # 应用修改器
    export_yup=True,          # +Y 朝上（网页的坐标习惯）
    export_cameras=False,     # 相机和灯光在网页代码里重新设置
    export_lights=False,
    export_extras=True,       # 自定义属性（例如礼物的 round）→ 网页里的 userData
)

size_mb = os.path.getsize(out) / 1024 / 1024
print(f"✓ 导出了 {count} 个物体 → {out}（{size_mb:.1f} MB）")
