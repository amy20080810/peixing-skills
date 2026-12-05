"""model3d_forge —— 通用 3D 模型生成模板（引擎层）。

这个模块只管**几何生成 → 材质 → 场景装配 → 导出**，不含任何业务语义：
不知道什么是分子、什么是晶格、什么是元素配色。业务语义由上层预设包注入。

可复用范围
----------
- 任何"球 + 柱"组合的 3D 主体：分子、晶格、机构模型、示意图
- 任意配色方案（不限于 CPK 或氧红体系）
- 任意装配排布：网格、链、环、球壳、晶胞复制
- 任意交互查看器（三套配色主题自动切换）

与业务层的关系
--------------
    预设包(业务)  →  构造 SceneSpec  →  model3d_forge(引擎)  →  GLB + HTML
    chem_molecule.py / crystal_scene.py         本模块

单独使用（无业务语义）::

    from model3d_forge import SceneSpec, Primitive, build
    spec = SceneSpec(title="自定义", palette=Palette(
        atom=("#FF5533", 1.0), bond="#8899AA", bg_top="#202830", bg_bottom="#101418"))
    spec.add_sphere([0,0,0], 0.5)
    spec.add_sphere([1.5,0,0], 0.5)
    spec.add_cylinder([0.5,0,0],[1.0,0,0], 0.08)
    build(spec, out_dir="./out/demo")
"""

import json
import math
import os
import struct

__all__ = [
    "Palette", "SceneSpec", "build", "GLBExporter",
    "sphere", "cylinder", "torus", "ring_of",
]


# ---------------------------------------------------------------------------
# 配色
# ---------------------------------------------------------------------------

class Palette:
    """配色方案。不限定语义，只规定颜色与球半径的对应。

    atom_colors : {组名: (色值, 视觉半径)} —— 组名由业务层定义，
                  引擎只认"同一组用同一种颜色和半径"。
    其他条目为单色值。
    """

    def __init__(self,
                 atom_colors: dict[str, tuple[str, float]],
                 bond: str = "#8899AA",
                 link: str = "#6699CC",
                 bg_top: str = "#F2F5F8",
                 bg_bottom: str = "#DCE4EA",
                 ink: str = "#17303B",
                 theme: str = "light",
                 enhancement: str = "none",
                 name: str = ""):
        self.atom_colors = atom_colors
        self.bond = bond
        self.link = link                 # 分子间连线/氢键
        self.bg_top = bg_top
        self.bg_bottom = bg_bottom
        self.ink = ink
        self.theme = theme               # light | dark
        self.enhancement = enhancement   # none | glass ...
        self.name = name

    def radius_of(self, group: str, default: float = 0.35) -> float:
        return self.atom_colors.get(group, ("#9AA7B0", default))[1]

    def color_of(self, group: str, default: str = "#9AA7B0") -> str:
        return self.atom_colors.get(group, (default, 0.35))[0]

    def as_dict(self) -> dict:
        return {
            "name": self.name,
            "scheme": self.theme,
            "enhancement": self.enhancement,
            "groups": {k: {"color": v[0], "radius": v[1]}
                       for k, v in self.atom_colors.items()},
            "bond": self.bond,
            "link": self.link,
            "background_top": self.bg_top,
            "background_bottom": self.bg_bottom,
            "ink": self.ink,
        }


# ---------------------------------------------------------------------------
# 场景清单
# ---------------------------------------------------------------------------

class SceneSpec:
    """渲染清单。所有几何都以"部件列表"表达，最终由引擎组装。

    部件分三类（与业务无关的通用抽象）：
      ball   —— 球体（原子/节点/晶格点）
      rod    —— 实心圆柱（键/连杆/柱体）
      dash   —— 虚线圆柱（分子间作用力/弱连接）
      frame  —— 晶胞框/包围盒线段
    """

    def __init__(self, title: str = "", subtitle: str = "",
                 palette: Palette = None, units: str = "angstrom"):
        self.title = title
        self.subtitle = subtitle
        self.palette = palette or Palette({"default": ("#9AA7B0", 0.35)})
        self.units = units
        self.parts: list[dict] = []
        self.meta: dict = {}
        self.groups_meta: dict = {}

    # -- 部件添加 ----------------------------------------------------------
    def add_ball(self, center, radius: float, group: str = "default",
                 meta: dict | None = None):
        self.parts.append({
            "kind": "ball", "center": list(center), "radius": radius,
            "group": group, "color": self.palette.color_of(group),
            "meta": meta or {},
        })
        return self

    def add_rod(self, p0, p1, radius: float = 0.10,
                group: str = "bond", caps: bool = True):
        self.parts.append({
            "kind": "rod", "p0": list(p0), "p1": list(p1), "radius": radius,
            "group": group, "color": self.palette.color_of(group, self.palette.bond),
            "caps": caps,
        })
        return self

    def add_dash(self, p0, p1, radius: float = 0.07,
                 group: str = "link", dash_ratio: float = 0.55):
        self.parts.append({
            "kind": "dash", "p0": list(p0), "p1": list(p1), "radius": radius,
            "group": group, "color": self.palette.color_of(group, self.palette.link),
            "dash_ratio": dash_ratio,
        })
        return self

    def add_frame(self, segments, group: str = "frame"):
        """线段框（晶胞框、包围盒）。segments = [[p0, p1], ...]"""
        self.parts.append({
            "kind": "frame", "segments": [[list(a), list(b)] for a, b in segments],
            "group": group, "color": self.palette.color_of(group, "#7FE3E3"),
        })
        return self

    def add_balls(self, centers, radius: float, group: str = "default",
                  metas: list[dict] | None = None):
        for i, c in enumerate(centers):
            m = metas[i] if metas and i < len(metas) else {}
            self.add_ball(c, radius, group, m)
        return self

    # -- 派生信息 ----------------------------------------------------------
    def bounds(self) -> dict:
        """含部件视觉尺寸的包围盒。取景质量的关键。"""
        xs, ys, zs = [], [], []
        for pt in self.parts:
            if pt["kind"] == "ball":
                c, r = pt["center"], pt["radius"]
                xs += [c[0] - r, c[0] + r]
                ys += [c[1] - r, c[1] + r]
                zs += [c[2] - r, c[2] + r]
            elif pt["kind"] in ("rod", "dash"):
                r = pt["radius"]
                for p in (pt["p0"], pt["p1"]):
                    xs += [p[0] - r, p[0] + r]
                    ys += [p[1] - r, p[1] + r]
                    zs += [p[2] - r, p[2] + r]
            elif pt["kind"] == "frame":
                for seg in pt["segments"]:
                    for p in seg:
                        xs.append(p[0]); ys.append(p[1]); zs.append(p[2])
        if not xs:
            return {"min": [0, 0, 0], "max": [0, 0, 0],
                    "center": [0, 0, 0], "radius": 1.0}
        mn = [min(xs), min(ys), min(zs)]
        mx = [max(xs), max(ys), max(zs)]
        ctr = [(mn[i] + mx[i]) / 2 for i in range(3)]
        rad = 0.5 * math.dist(mn, mx)
        return {"min": mn, "max": mx, "center": ctr, "radius": max(rad, 0.5)}

    def stats(self) -> dict:
        k = {}
        for pt in self.parts:
            k[pt["kind"]] = k.get(pt["kind"], 0) + 1
        return {
            "parts": len(self.parts),
            "by_kind": k,
            "bounds_radius": round(self.bounds()["radius"], 3),
        }

    def as_dict(self) -> dict:
        return {
            "title": self.title,
            "subtitle": self.subtitle,
            "units": self.units,
            "palette": self.palette.as_dict(),
            "bounds": self.bounds(),
            "parts": self.parts,
            "meta": self.meta,
        }


# ---------------------------------------------------------------------------
# 几何图元
# ---------------------------------------------------------------------------

def sphere(radius: float, seg: int = 48, rings: int = 32):
    """UV 球。返回 (verts, norms, idx)，球心在原点。"""
    verts, norms, idx = [], [], []
    for r in range(rings + 1):
        phi = math.pi * r / rings
        sp, cp = math.sin(phi), math.cos(phi)
        for s in range(seg + 1):
            th = 2 * math.pi * s / seg
            st, ct = math.sin(th), math.cos(th)
            nx, ny, nz = sp * ct, sp * st, cp
            verts.append([radius * nx, radius * ny, radius * nz])
            norms.append([nx, ny, nz])
    for r in range(rings):
        for s in range(seg):
            a = r * (seg + 1) + s
            b = a + seg + 1
            idx.append((a, b, a + 1))
            idx.append((a + 1, b, b + 1))
    return verts, norms, idx


def cylinder(p0, p1, radius: float, seg: int = 20, caps: bool = True):
    """从 p0 到 p1 的实心圆柱。返回 (verts, norms, idx)。

    端盖只新增 2 个中心点，环顶点复用侧壁已有的 0..seg 与 seg+1..2*seg+1，
    因此最大索引为 2*seg+3，恰好是缓冲区最后一个顶点。
    绕序按外向法线定：p0 端盖朝 -axis，p1 端盖朝 +axis。
    """
    p0 = list(map(float, p0))
    p1 = list(map(float, p1))
    axis = [p1[i] - p0[i] for i in range(3)]
    L = math.sqrt(sum(c * c for c in axis)) or 1e-9
    axis = [c / L for c in axis]
    up = [0.0, 1.0, 0.0] if abs(axis[1]) < 0.9 else [1.0, 0.0, 0.0]
    u = [axis[1] * up[2] - axis[2] * up[1],
         axis[2] * up[0] - axis[0] * up[2],
         axis[0] * up[1] - axis[1] * up[0]]
    ul = math.sqrt(sum(c * c for c in u)) or 1e-9
    u = [c / ul for c in u]
    v = [axis[1] * u[2] - axis[2] * u[1],
         axis[2] * u[0] - axis[0] * u[2],
         axis[0] * u[1] - axis[1] * u[0]]
    verts, norms, idx = [], [], []
    for p in (p0, p1):
        for i in range(seg + 1):
            th = 2 * math.pi * i / seg
            st, ct = math.sin(th), math.cos(th)
            n = [u[i_] * ct + v[i_] * st for i_ in range(3)]
            verts.append([p[i_] + radius * n[i_] for i_ in range(3)])
            norms.append(n)
    for i in range(seg):
        a, b = i, i + seg + 1
        idx.append((a, a + 1, b))
        idx.append((a + 1, b + 1, b))
    if caps:
        base = len(verts)
        verts.append(list(p0)); norms.append([-c for c in axis])
        verts.append(list(p1)); norms.append(list(axis))
        for i in range(seg):
            idx.append((base, i + 1, i))
            idx.append((base + 1, seg + 1 + i, seg + 2 + i))
    return verts, norms, idx


def dashes(p0, p1, radius: float, dash_ratio: float = 0.55,
           seg: int = 12, dash_seg: int = 6, gap_seg: int = 4):
    """虚线：把 p0-p1 切成多段实心短圆柱。"""
    verts, norms, idx = [], [], []
    total = math.dist(p0, p1)
    if total < 1e-9:
        return verts, norms, idx
    pattern = [True] * dash_seg + [False] * gap_seg
    n_dash = max(len(pattern), int(total / 0.28))
    n_dash -= n_dash % len(pattern)
    if n_dash <= 0:
        return verts, norms, idx
    seg_len = total / n_dash
    for k in range(n_dash):
        if not pattern[k % len(pattern)]:
            continue
        t0, t1 = k * seg_len, (k + 1) * seg_len
        a = [p0[i] + (p1[i] - p0[i]) * (t0 / total) for i in range(3)]
        b = [p0[i] + (p1[i] - p0[i]) * (t1 / total) for i in range(3)]
        v, n, i2 = cylinder(a, b, radius, seg=seg, caps=True)
        off = len(verts)
        verts += v
        norms += n
        idx += [(t[0] + off, t[1] + off, t[2] + off) for t in i2]
    return verts, norms, idx


def torus(major_r: float, minor_r: float, major_seg: int = 48, minor_seg: int = 16):
    """圆环。返回 (verts, norms, idx)，环心在原点、法线沿 y。"""
    verts, norms, idx = [], [], []
    for i in range(major_seg):
        u = 2 * math.pi * i / major_seg
        cu, su = math.cos(u), math.sin(u)
        for j in range(minor_seg):
            v = 2 * math.pi * j / minor_seg
            cv, sv = math.cos(v), math.sin(v)
            nx = cu * cv
            ny = sv
            nz = su * cv
            verts.append([(major_r + minor_r * cv) * cu,
                          minor_r * sv,
                          (major_r + minor_r * cv) * su])
            norms.append([nx, ny, nz])
    for i in range(major_seg):
        i2 = (i + 1) % major_seg
        for j in range(minor_seg):
            j2 = (j + 1) % minor_seg
            a = i * minor_seg + j
            b = i2 * minor_seg + j
            c = i2 * minor_seg + j2
            d = i * minor_seg + j2
            idx.append((a, b, c))
            idx.append((a, c, d))
    return verts, norms, idx


def merge(chunks):
    """合并几何块并统一偏移索引。"""
    verts, norms, idx = [], [], []
    for v, n, i in chunks:
        off = len(verts)
        verts += v
        norms += n
        idx += [(a + off, b + off, c + off) for a, b, c in i]
    return verts, norms, idx


def ring_of(n: int, radius: float, height: float = 0.0):
    """环形排布的 n 个坐标点。通用装配工具。"""
    return [[radius * math.cos(2 * math.pi * i / n),
             height,
             radius * math.sin(2 * math.pi * i / n)] for i in range(n)]


def grid_of(nx: int, ny: int, dx: float, dy: float, z: float = 0.0):
    """网格排布的坐标点。通用装配工具。"""
    return [[i * dx, j * dy, z] for i in range(nx) for j in range(ny)]


# ---------------------------------------------------------------------------
# GLB 导出
# ---------------------------------------------------------------------------

def _hex_to_rgba(h: str, alpha: float = 1.0) -> list[float]:
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return [r, g, b, alpha]


class GLBExporter:
    """把 SceneSpec 导出为单文件 GLB（glTF 2.0 + BIN）。纯 stdlib + numpy。

    合并策略：按(材质, 半径) 分桶，桶内合并成一个 mesh，减少 draw call。
    """

    def __init__(self, glass: bool = True, roughness: float = 0.16,
                 metallic: float = 0.0):
        self.glass = glass
        self.roughness = roughness
        self.metallic = metallic
        self.materials: list[dict] = []
        self._mat_index: dict[str, int] = {}
        self._buckets: dict[tuple[int, float], list] = {}

    def _mat(self, color: str) -> int:
        key = color
        if key in self._mat_index:
            return self._mat_index[key]
        rgba = _hex_to_rgba(color)
        m = {
            "name": f"mat_{len(self.materials)}_{color.lstrip('#')}",
            "pbrMetallicRoughness": {
                "baseColorFactor": rgba,
                "metallicFactor": self.metallic,
                "roughnessFactor": self.roughness,
            },
            "doubleSided": False,
        }
        if self.glass:
            m["pbrMetallicRoughness"]["baseColorFactor"] = rgba[:3] + [1.0]
            m["extensions"] = {
                "KHR_materials_transmission": {"transmissionFactor": 0.16},
                "KHR_materials_ior": {"ior": 1.42},
                "KHR_materials_specular": {"specularFactor": 0.85},
            }
            m["alphaMode"] = "OPAQUE"
        idx = len(self.materials)
        self.materials.append(m)
        self._mat_index[key] = idx
        return idx

    def _push(self, color: str, chunk, radius: float):
        mi = self._mat(color)
        self._buckets.setdefault((mi, round(radius, 4)), []).append(chunk)

    def add_part(self, pt: dict, sphere_seg: int, sphere_rings: int):
        k = pt["kind"]
        if k == "ball":
            v, n, i = sphere(pt["radius"], sphere_seg, sphere_rings)
            c = pt["center"]
            v = [[x + c[0], y + c[1], z + c[2]] for x, y, z in v]
            self._push(pt["color"], (v, n, i), pt["radius"])
        elif k == "rod":
            v, n, i = cylinder(pt["p0"], pt["p1"], pt["radius"],
                               caps=pt.get("caps", True))
            self._push(pt["color"], (v, n, i), pt["radius"])
        elif k == "dash":
            v, n, i = dashes(pt["p0"], pt["p1"], pt["radius"],
                             pt.get("dash_ratio", 0.55))
            self._push(pt["color"], (v, n, i), pt["radius"])
        elif k == "torus":
            v, n, i = torus(pt["major_r"], pt["minor_r"])
            self._push(pt["color"], (v, n, i), pt["minor_r"])
        elif k == "frame":
            # 线框用极细圆柱拼,保持 GLB 单格式(不依赖线段扩展)
            pts = []
            for s in pt["segments"]:
                d = math.dist(s[0], s[1])
                if d < 1e-9:
                    continue
                v, n, i = cylinder(s[0], s[1], pt.get("radius", 0.012), seg=6)
                pts.append((v, n, i))
            if pts:
                v, n, i = merge(pts)
                self._push(pt["color"], (v, n, i), pt.get("radius", 0.012))

    def export(self, spec: SceneSpec, out_path: str,
               sphere_seg: int = 48, sphere_rings: int = 32) -> str:
        import numpy as np

        for pt in spec.parts:
            self.add_part(pt, sphere_seg, sphere_rings)

        bin_parts: list[bytes] = []
        accessors: list[dict] = []
        bufferViews: list[dict] = []
        offset = 0

        def add_view(data: bytes, target: int) -> int:
            nonlocal offset
            while offset % 4:
                bin_parts.append(b"\x00")
                offset += 1
            bufferViews.append({"buffer": 0, "byteOffset": offset,
                                "byteLength": len(data), "target": target})
            bin_parts.append(data)
            offset += len(data)
            return len(bufferViews) - 1

        meshes = []
        for (mi, _r), chunks in self._buckets.items():
            v, n, i = merge(chunks)
            pos = np.array(v, dtype=np.float32)
            nor = np.array(n, dtype=np.float32)
            # 索引越界自检: GPU 会静默越界读索引, 渲染出垃圾三角。
            n_v = len(pos)
            if i:
                mx = max(max(t) for t in i)
                if mx >= n_v:
                    raise ValueError(
                        f"三角面索引越界: 最大索引 {mx} >=顶点数 {n_v}")
            ind = np.array(i, dtype=np.uint32).reshape(-1)
            bv_p = add_view(pos.tobytes(), 34962)
            accessors.append({
                "bufferView": bv_p, "componentType": 5126, "count": len(pos),
                "type": "VEC3",
                "min": [float(pos[:, k].min()) for k in range(3)],
                "max": [float(pos[:, k].max()) for k in range(3)],
            })
            a_pos = len(accessors) - 1
            bv_n = add_view(nor.tobytes(), 34962)
            accessors.append({"bufferView": bv_n, "componentType": 5126,
                              "count": len(nor), "type": "VEC3"})
            a_nor = len(accessors) - 1
            bv_i = add_view(ind.tobytes(), 34963)
            accessors.append({"bufferView": bv_i, "componentType": 5125,
                              "count": len(ind), "type": "SCALAR"})
            a_ind = len(accessors) - 1
            meshes.append({
                "name": f"part_{len(meshes)}",
                "primitives": [{"attributes": {"POSITION": a_pos, "NORMAL": a_nor},
                                "indices": a_ind, "material": mi, "mode": 4}],
            })

        bin_data = b"".join(bin_parts)
        while len(bin_data) % 4:
            bin_data += b"\x00"

        gltf = {
            "asset": {"version": "2.0", "generator": "model3d-forge"},
            "scene": 0,
            "scenes": [{"nodes": list(range(len(meshes)))}],
            "nodes": [{"mesh": k} for k in range(len(meshes))],
            "meshes": meshes,
            "materials": self.materials,
            "accessors": accessors,
            "bufferViews": bufferViews,
            "buffers": [{"byteLength": len(bin_data)}],
        }
        if self.glass:
            gltf["extensionsUsed"] = ["KHR_materials_transmission",
                                      "KHR_materials_ior"]

        js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        while len(js) % 4:
            js += b" "
        total = 12 + 8 + len(js) + 8 + len(bin_data)
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total))
            f.write(struct.pack("<II", len(js), 0x4E4F534A))
            f.write(js)
            f.write(struct.pack("<II", len(bin_data), 0x004E4942))
        return out_path


# ---------------------------------------------------------------------------
# 一站式构建
# ---------------------------------------------------------------------------

def build(spec: SceneSpec, out_dir: str, name: str = "model",
          glass: bool = True, roughness: float = 0.16,
          sphere_seg: int = 48, sphere_rings: int = 32,
          viewer_js: str | None = None,
          viewer_builder=None) -> dict:
    """一键产出 GLB + spec JSON。

    返回 {"glb":..., "spec":..., "stats":...}

    viewer_builder: 可选回调 (name, spec, out_dir) -> html_path，
                    由业务层注入（查看器模板与配色体系相关）。
    """
    os.makedirs(out_dir, exist_ok=True)
    glb_path = os.path.join(out_dir, f"{name}.glb")
    spec_path = os.path.join(out_dir, f"{name}.spec.json")

    exp = GLBExporter(glass=glass, roughness=roughness)
    exp.export(spec, glb_path, sphere_seg=sphere_seg, sphere_rings=sphere_rings)

    with open(spec_path, "w", encoding="utf-8") as f:
        json.dump(spec.as_dict(), f, ensure_ascii=False, indent=1)

    out = {"glb": glb_path, "spec": spec_path,
           "stats": spec.stats(), "html": None}

    if viewer_builder is not None:
        out["html"] = viewer_builder(name, spec, out_dir)
    if viewer_js and os.path.isfile(viewer_js):
        dst = os.path.join(out_dir, "model3d-viewer.js")
        with open(viewer_js, encoding="utf-8") as f:
            content = f.read()
        with open(dst, "w", encoding="utf-8") as f:
            f.write(content)
    return out


# ---------------------------------------------------------------------------
# 自检
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    import tempfile
    spec = SceneSpec(title="model3d_forge 自检", subtitle="通用模板引擎层")
    spec.palette = Palette(
        atom_colors={"A": ("#FF5533", 0.5), "B": ("#4488FF", 0.4)},
        bond="#8899AA", bg_top="#202830", bg_bottom="#101418",
        ink="#E8EEF4", theme="dark", name="自检主题")
    spec.add_ball([0, 0, 0], 0.5, "A")
    spec.add_ball([2.0, 0, 0], 0.4, "B")
    spec.add_rod([0.5, 0, 0], [1.6, 0, 0], 0.09)
    spec.add_dash([0, 1.6, 0], [2.0, 1.6, 0], 0.07)
    spec.add_frame([[[0, 0, 0], [3, 0, 0]], [[0, 0, 0], [0, 2, 0]],
                    [[0, 0, 0], [0, 0, 2]]])
    print("统计:", spec.stats())
    print("包围盒:", {k: [round(x, 3) for x in v]
                     if isinstance(v, list) else round(v, 3)
                     for k, v in spec.bounds().items()})

    d = tempfile.mkdtemp(prefix="m3dforge_")
    r = build(spec, d, name="selftest")
    print("GLB:", r["glb"], os.path.getsize(r["glb"]) // 1024, "KB")
    print("spec:", r["spec"])

    # 索引越界自检必须能拦住
    try:
        exp = GLBExporter()
        exp._push("#FFFFFF", ([(0, 0, 0)] * 2, [None] * 2, [(0, 1, 5)]), 0.1)
        exp.export(spec, os.path.join(d, "bad.glb"))
        print("索引自检: 未拦截 ← 异常")
    except ValueError as e:
        print("索引自检: 已拦截 ->", str(e)[:40])