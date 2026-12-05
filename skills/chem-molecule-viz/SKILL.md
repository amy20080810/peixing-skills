---
name: chem-molecule-viz
description: 参数化生成 3D 模型并输出「GLB 模型 + 数据 spec + 交互式 HTML 查看器」。内置化学分子与晶体预设包（元素数据、键长键角表、真实实验晶格常数、CPK 与氧红青珠白两套配色）。当需要做分子模型、分子结构、晶体结构、晶格、氢键网络、球棍模型，或任何「球+柱」组合的 3D 主体（机构示意、拓扑网络、晶胞框）时使用。支持单分子与多分子体系、指针拾取、拖拽旋转、音频与时间驱动动画。触发词：3D 模型、3D 生成、分子模型、分子结构、3D 分子、水分子、氢键、分子可视化、球棍模型、可旋转模型、晶体结构、晶格、分子演示、chemistry 3d、molecule viewer、3d model。
---

# 3D 模型生成（化学预设包）

生成 3D 交互模型，输出一套「GLB 模型 + 数据 spec + 交互式 HTML 查看器」。

本技能分两层：

| 层 | 文件 | 职责 |
|---|---|---|
| **引擎层** | `scripts/model3d_forge.py` | 通用几何/配色/装配/导出，**不含业务语义** |
| **预设包** | `scripts/chem_molecule.py`、`scripts/crystal_lattice.py` | 化学数据：元素表、键长键角、晶格常数、配色 |

做化学结构直接用预设包；要生成其他类型的 3D 主体，换预设包即可复用整个引擎（见 `references/model3d-template.md`）。

## 何时用

| 场景 | 例子 |
|---|---|
| 教学演示单个分子 | "做个水分子模型，能转" |
| 讲氢键与水的性质 | "把氢键网络做成动画" |
| 讲晶体/相变 | "冰的晶格，真实晶格常数" |
| 网页嵌入 3D 化学展示 | "给我个能放网页上的分子交互图" |
| PPT 内嵌 3D 形状 | "输出 GLB，我要嵌到 PPT" |
| **非化学的球柱结构** | "把这组节点和连杆做成 3D"（用引擎层 + 自定义预设） |

**不适用**：有机合成路线推断、量子化学计算、光谱预测。本技能做**结构可视化**，不产出实验/计算结论。**晶体结构请用 `--crystal`**（真实实验晶格常数，见下），不要用 `--state ice`。

## 核心特性

- **单分子与多分子同一套代码路径**。`--count 1` 与 `--count N` 走完全相同的渲染、参数、输出逻辑，只是分子数不同。多分子的排布、相对位置、整体构图由 `--layout` / `--spacing` / `--state` 控制。
- **统一配色：氧红 + 青珠白**。贯穿分子主体、背景与界面元素，同一体系内颜色语义一致（见下方配色约定）。
- **氢键样式不固化**。虚线/实线/点线/透明度等按案例逐个调优，通过 `--hb-style` 等参数传入，skill 不预设"必须用虚线"。

## 配色约定（默认贯穿）

| 元素 | 色值 | 说明 |
|---|---|---|
| 氧 O | `#E8453C` 氧红 | 教学场景最醒目，一眼认出 |
| 氢 H | `#BFE3F0` 青珠白 | 带青调的珠白，与氧红冷暖对比 |
| 共价键 | `#9FB6C8` 中调灰蓝 | 不抢主体，但在浅背景上要看得见 |
| 氢键 | `#5FA3CE` 青蓝 | 默认色，同样属青蓝家族 |
| 背景 | `#F2F7FA` → `#DCE9F1` | 浅冷渐变，与氧红+青珠白协调 |
| 其他元素 | 见 `chem_molecule.py` 的 `ELEMENTS` | C 灰蓝 / N 蓝 / S 黄 / P 橙等 |

> **为什么青珠白不是纯白**：玻璃材质的`transmission` 会把背景色透进球体，纯白球在浅色背景上会彻底消失（实测只剩氧和一根键）。`#BFE3F0` 是在纯白基础上压深一档，既保留珠白观感，又保证可见。

`to_scene()` 会把这套色写进 spec 的 `palette`，HTML 查看器据此渲染页面与图例，保证**主体、背景、界面三者语义一致**。改配色只改 `chem_molecule.py` 顶部的常量。

> ⚠️ 切换配色体系时**必须同时改三处**，只改一处是「改了参数没生效」的典型坑：
> 1. 传给 `to_scene(elem_table=..., bond_color=...)` —— 否则原子 `color` 字段仍是旧值
> 2. `spec["palette"]` —— 决定 HTML 图例与页面背景
> 3. `build_viewer_html(palette=spec["palette"])` —— HTML 模板现在从 spec 取色，不再硬编码
>
> 三者缺一，页面就会与模型对不上。

### CPK 标准配色（晶体场景专用）

晶体结构**不走上面的氧红+青珠白**，改用 CPK（Corey-Pauling-Koltun）标准配色 —— 与教科书插图、Jmol/RasMol 完全一致，**不做任何颜色映射或对比度增强**。

数据来源：RasMol Reference Manual 的 cpk colour scheme（UMass 存档）+ Jmol 官方色表。

| 元素 | CPK 色值 | 元素 | CPK 色值 |
|---|---|---|---|
| 氧 O | `#F00000` 红 | 氯 Cl | `#00FF00` 绿 |
| 氢 H | `#FFFFFF` 白 | 硫 S | `#FFC832` 黄 |
| 碳 C | `#C8C8C8` 浅灰 | 磷 P | `#FFA500` 橙 |
| 氮 N | `#8F8FFF` 浅蓝 | 锌/溴 Zn/Br | `#A52A2A` 棕 |

共价键 `#9AA7B4`，氢键 `#6FA8DC`，背景 `#2E3A47` → `#1A222C`（深灰蓝）。

**为什么背景要改成深色**：CPK 的氢是纯白 `#FFFFFF`，在浅色背景上完全不可见。这是 CPK 配色的固有属性，不是 bug —— 解法是换深色背景，**不是改氢的颜色**（改了就违背"保持原始颜色"）。

晶体场景同时自动切到**哑光材质**（roughness 0.42、无 transmission）并**关闭描边壳**：玻璃感会把纯白氢球洗成透明、把红色氧球冲淡，套壳会把白球染成灰蓝，两者都与 CPK 的"忠实还原"目标冲突。

## 晶体结构（真实晶格常数）

`--crystal` 用**文献实测晶格常数**构建，`--state ice` 只是示意，两者不要混用。

```bash
python scripts/build.py --list-crystals                # 查看全部结构 + 参数 + 来源
python scripts/build.py --crystal ice_ih --cell 3,3,3 --out ./out/ih
python scripts/build.py --crystal ice_ic --cell 2,2,2 --out ./out/ic
```

### 已内置的晶体结构与数据来源

| key | 结构 | 空间群 | a / b / c (Å) | α/β/γ | Z | 主来源 |
|---|---|---|---|---|---|---|
| `ice_ih` | 六方冰（天然雪/霜） | P6₃/mmc | 4.51842 / 4.51842 / 7.35556 | 90/90/120 | 4 | Röttger et al., *Acta Cryst. B* **50**, 644 (1994) @ 250 K |
| `ice_ic` | 立方冰（低温凝结） | Fd-3m | 6.358 / 6.358 / 6.358 | 90/90/90 | 8 | Vitroid's Water Science Wiki（另见 Schulson & Fortis 1999: 0.635 nm @ −130 °C） |

`ice_ih` 的交叉验证（四处独立来源一致）：

- *Chemical Society Reviews* 2018：a = b = 0.4518 nm，c = 0.7356 nm，α=β=90°，γ=120° @ 250 K
- Schulson & Fortis, *J. Mater. Res.* **14**(1), 17 (1999)：近熔点 a = 0.4523 nm，c = 0.7367 nm，c/a = 1.628（理想 1.633）
- 厦门大学《结构化学》教材：0 °C 时 a = 452.27 pm，c = 736.71 pm，Z = 4，P6₃/mmc，密度 0.9168 g/cm³
- COD entry 1572234 (2024，电子衍射 @ 81.15 K)：a = 4.3815 Å，c = 7.183 Å（低温值，与热膨胀趋势一致）

`ice_ic` 的晶格常数各文献在 6.350–6.358 Å 之间（差异 < 0.2%），本模块取 6.358 Å。

### 内部参数 z

冰 Ih 的氧占 P6₃/mmc 的 **4f 位点，内部参数 z = 1/16**：

```
(1/3, 2/3, 1/16)    (2/3, 1/3, 1/16 + 1/2)
(2/3, 1/3, −1/16)   (1/3, 2/3, 1/2 − 1/16)
```

此时最近邻 O···O = **2.754 Å**（层内 2.766 / 层间 2.758），与实验 2.75 Å 吻合。

**校验判据：算出的最近邻 O···O 必须等于 2.75 Å。** 这条能抓住位点分数坐标写错的情况 —— 位点错了 a/b/c/Z/密度可能全都正常，只有最近邻距离会偏离。

### 质子位置满足 Bernal-Fowler 冰规则

真实冰 Ih 的质子是**无序**的，但必须满足：

- 每个 O 恰好 **2 个近端 H**（共价键，~0.96 Å）
- 每条 O···O 键上恰好 **1 个 H**

实现用**确定性贪心**（不是随机），结果可复现。`check_ice_rules()` 会在构建时校验。

**超胞边缘原子例外**：边缘 O 的近邻被截断（配位数 < 4），天然不满足冰规则，那是有限尺寸效应而非结构错误。实测完整 4 配位占比：3×3×3 → 37%，4×4×4 → 49%，5×5×5 → 58%（收敛慢，因为 O···O 只有 2.75 Å 短程）。

### 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `--crystal` | 空 | `ice_ih` / `ice_ic`。不指定则走普通分子路径 |
| `--cell` | `2,2,2` | 沿 a/b/c 的晶胞数 |
| `--no-cell-line` | 开框线 | 隐藏晶胞框 |
| `--list-crystals` | — | 打印全部结构 + 参数 + 来源后退出 |

## 用法

一条命令产出三件套（GLB + spec + HTML）：

```bash
python scripts/build.py --preset water --out ./out/water
```

### 必填参数

无。全部有默认值，`--preset water --out <目录>` 即可跑通。

### 常用可选参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `--preset` | `water` | 分子预设：`water` `co2` `ammonia` `methane` `h2o2` `ethanol` |
| `--count` | `1` | 分子个数。**1 = 单分子；>1 = 多分子体系** |
| `--state` | `liquid` | 多分子水体系状态：`liquid` / `gas` / `ice`。会自动建氢键 |
| `--layout` | 按 state 自动 | 排布：`grid` `chain` `ring` `sphere` `lattice` |
| `--spacing` | `2.9` | 排布间距（Å） |
| `--jitter` | `0.05` | 随机扰动（Å） |
| `--seed` | `7` | 随机种子，保证可复现 |
| `--hb-style` | `solid` | 氢键线型：`solid` / `dashed` / `dotted` |
| `--hb-distance` | `2.8` | 氢键最大判定距离（Å） |
| `--hb-color` | `#5FA3CE` | 氢键颜色 |
| `--atom-scale` | `1.0` | 原子球半径缩放 |
| `--bond-radius` | `0.10` | 共价键半径 |
| `--glass` / `--no-glass` | 开 | 玻璃质感 / 哑光 |
| `--sphere-seg` `--sphere-rings` | `48` `32` | UV球精度。分子数>30 时降到 `32`/`20` |
| `--title` `--subtitle` | 自动 | 标题/副标题 |
| `--out` | `./out/molecule` | 输出目录 |
| `--name` | preset 名 | 输出文件主干名 |
| `--spec-only` | 关 | 只出spec，不出 GLB/HTML |

### 典型命令

```bash
# 单分子水（键角 104.5°，O-H 0.96 Å）
python scripts/build.py --preset water --title "水分子 · 弯曲 V 形" --out ./out/water

# 多分子冰晶格「示意」+ 虚线氢键 —— 仅用于讲"氢键网络"概念,
# 不是真实晶格。要真实晶格请用下面的 --crystal
python scripts/build.py --preset water --count 18 --state ice --hb-style dashed --out ./out/ice

# 真实晶体结构: 按实验晶格常数构建, 标准 CPK 配色, 带晶胞框
python scripts/build.py --crystal ice_ih --cell 3,3,3 --out ./out/ice_ih
python scripts/build.py --crystal ice_ic --cell 2,2,2 --out ./out/ice_ic

# 查看所有可用晶体结构及其晶格参数与文献来源
python scripts/build.py --list-crystals

# 多分子液态网（自动布点+ 自动连氢键）
python scripts/build.py --preset water --count 14 --state liquid --out ./out/liquid

# 甲烷 8 分子网格排布
python scripts/build.py --preset methane --count 8 --layout grid --spacing 3.4 --out ./out/ch4

# 哑光材质（打印/投影场景，玻璃高光会糊）
python scripts/build.py --preset co2 --no-glass --out ./out/co2
```

### 自定义分子

```python
import sys; sys.path.insert(0, "<skill>/scripts")
import chem_molecule as cm

m = cm.Molecule(
    name="custom",
    atoms=[
        {"el": "C", "pos": [0, 0, 0], "label": "C"},
        {"el": "O", "pos": [1.43, 0, 0], "label": "O"},
    ],
    bonds=[(0, 1)],
    meta={"formula": "CO", "description": "自定义"},
)
mols = cm.arrange([m] * 6, layout="ring", spacing=3.2)
spec = cm.to_scene(mols, title="自定义体系")
cm.export_glb(spec, "./out/custom/custom.glb")
cm.write_spec(spec, "./out/custom/custom.spec.json")
```

## 执行步骤

1. **确认体系类型**：单分子？多分子网络（`--state`）？**真实晶体（`--crystal`）？** 三者路径不同，别混用。
2. **选预设**：`--preset`。不在预设里就按上文自定义 `Molecule`。
3. **定排布**（多分子必做）：`--state` 或 `--layout` + `--spacing`。间距太小会视觉重叠，太大显空散。
4. **调氢键**（仅水网络自动生成）：`--hb-distance` 控制判定阈值；`--hb-style` / `--hb-color` 按案例调。样式**不属于 skill 固化内容**，每次按实际需要选。
5. **选材质**：`--glass` 或 `--no-glass`（晶体/CPK 体系自动用哑光，不需要设）。
6. **跑构建**：一条命令出三件套。
7. **几何校验**（改动过构造函数或新增分子时必跑）：
   ```bash
   python scripts/verify.py    # 全部通过打印 ALL PASS
   ```
   它逐项核对 6 个预设分子的键角/键长/二面角。**不要自己临时写校验脚本** —— 二面角公式写法不同会丢符号，把错误值判成通过。
8. **晶格校验**（用了 `--crystal` 或改了 `crystal_lattice.py` 时必跑）：
   ```bash
   python scripts/lattice_verify.py   # 52 项检查, 打印 ALL PASS
   ```
   详见下节。
9. **浏览器实测**：首次生成或改了 `chem-viewer.js` 后，打开 HTML 看一眼。渲染异常时用控制台里的 `window.__cv` 逐层隐藏 mesh 定位，不要凭猜测调参数（排查清单见 `references/extending.md`）。
10. **present_files 交付**：传 HTML 的**绝对路径**（GLB/JSON/JS 与它同目录，浏览器需同源加载）。不要用 `file://`，不要手工起 http server。
11. **需要嵌 PPT** 时，把 GLB 交给 `tencent-pptx` 走 3D 形状写入。

## 如何验证晶格参数的正确性

交付晶体结构前跑：

```bash
python scripts/lattice_verify.py
```

它做四层共 52 项检查，任何一项不过就非零退出。这套判据的核心是**用物理量交叉验证，而不是"看起来对不对"**：

### 第 1 层：参数与文献值逐项比对

a、b、c、α、β、γ、Z 与内置参考值按容差比对。冰 Ih 的 `a`/`c` 参考值取到小数点后 5 位（Röttger 1994 原文精度），所以容差是 1e-5 —— 若你的值只能对到 3 位（如 4.518），说明精度被截断了，应查清来源。

### 第 2 层：密度反算 —— **最硬的判据**

```
ρ = Z · M / (N_A · V)
```

密度同时含 **Z（晶胞分子数）、M（摩尔质量）、V（晶胞体积）**。a、b、c 只要任何一个填错，V 立刻偏几个百分点，密度随之明显偏离实验值；反过来，密度对得上就说明三者自洽。

实测结果：

| 结构 | 反算密度 | 实验值 | 偏差 |
|---|---|---|---|
| `ice_ih` | 0.9201 g/cm³ | 0.9168（0 °C） | +0.36% |
| `ice_ic` | 0.9311 g/cm³ | ~0.93 | +0.12% |

偏差在热膨胀范围内即正常。**这一项通过，a/c/Z 基本可以确认无误。**

### 第 3 层：最近邻 O···O 距离与配位数

| 检查 | 期望 | 意义 |
|---|---|---|
| 最近邻 O···O | 2.75 Å | 位点分数坐标对不对。wurtzite 型冰 Ih 有两类近邻：层内 ≈ 2.766、层间 ≈ 2.758 |
| 次近邻 O···O | ≈ 2.77 Å | 只统计**完整 4 配位**的原子 —— 边缘原子的第 2 近邻会跨到 4.5 Å，混进来会让判据失效 |
| 近邻关系双向自洽 | i 认为 j 是近邻 ⇔ j 认为 i 是 | 与超胞大小无关，**抓位点/晶格算错的硬判据** |
| 最内部原子配位数 | 4 | 同上 |

> 「最近邻必须 2.75 Å」这一条最关键：位点分数坐标写错时，a、b、c、Z、密度**全都正常**，只有最近邻距离会偏离。

### 第 4 层：spec 一致性

`spec["lattice"]` 的七个字段与输入的 `CrystalStructure` 逐项比对；分子数 = Z × nx × ny × nz；**晶胞框线段的边长必须精确等于 a 和 c**（误差 < 1e-3 Å）—— 这条同时验证了"框画出来对不对"。

### 第 5 层（构建时）：Bernal-Fowler 冰规则

`check_ice_rules()` 检查每个 O 的近端 H 数：

```
违规（H 数 > 2）: 0        ← 必须是 0
截断原子（H 数 < 2）: 少量  ← 超胞边缘，近邻被截断，属有限尺寸效应
```

### 肉眼核对的方法

1. **量晶胞框**：HTML 里有青色晶胞框（`--no-cell-line` 可关）。框的边长就是晶格常数，与副标题标注的 a / c 对照。
2. **数配位**：切到俯视角，数某个红氧周围有几个红氧 —— 内部原子应恰好 4 个。
3. **看图例**：图例应显示「CPK 红 #F00000 / CPK 白 #FFFFFF / CPK 标准色，未增强」。若显示「氧红 / 青珠白」，说明配色没切过去。

## 交付物结构

```
<out>/
├── <name>.glb          # 模型（GLB 2.0，含 PBR 材质；玻璃质感用 KHR_materials_transmission）
├── <name>.spec.json    # 数据清单：原子世界坐标/半径/颜色、键、氢键、包围盒、调色板
├── <name>.html         # 交互式查看器（单文件，除上述同目录文件外无依赖）
└── chem-viewer.js      # three.js 查看器模块（build.py 自动拷贝）
```

### spec.json 结构

```jsonc
{
  "title": "...", "subtitle": "...",
  "units": "angstrom",
  "palette": { "name": "氧红 + 青珠白", "oxygen": "#E8453C", "hydrogen": "#BFE3F0",
               "bond": "#9FB6C8", "hbond": "#5FA3CE",
               "background_top": "#F2F7FA", "background_bottom": "#DCE9F1" },
  "bounds": { "min": [], "max": [], "center": [], "radius": 3.2 },
  "molecules": [{
    "index": 0, "name": "water",
    "meta": { "angle": 104.5, "bond_length": 0.96, "formula": "H₂O", "description": "..." },
    "position": [], "rotation": [],
    "atoms": [{ "index": 0, "el": "O", "label": "O", "name_cn": "氧",
                "local": [], "world": [], "radius": 0.31,
                "covalent_radius": 0.66, "color": "#E8453C" }],
    "bonds": [{ "index": 0, "from": 0, "to": 1, "length": 0.96,
                "radius": 0.1, "color": "#9FB6C8" }]
  }],
  "hbonds": [{ "index": 0, "from_mol": 0, "from_atom": 1, "to_mol": 6, "to_atom": 0,
               "length": 2.4, "style": "solid", "color": "#5FA3CE" }],
  "hbond_style": "solid",

  // ── 仅晶体结构（--crystal）会有以下字段 ──
  "lattice": { "a": 4.51842, "b": 4.51842, "c": 7.35556,
               "alpha": 90.0, "beta": 90.0, "gamma": 120.0,
               "volume": 130.053 },
  "crystal": { "name": "ice_ih", "formula": "H₂O", "temperature": "250 K", "z": 4,
               "source": "Röttger K., ... Acta Cryst. B 50, 644-648 (1994)",
               "cross_check": ["...", "..."], "note": "..." },
  "cell_counts": [3, 3, 3],
  "cell_edges": [[[x,y,z], [x,y,z]], ...]   // 晶胞框线段, 边长即 a / c
}
```

> CPK 体系下 `palette` 会多两个字段：`"scheme": "cpk-rasmol"` 与 `"enhancement": "none"`。查看器据此切哑光材质、关描边壳、切深色界面。

## 交互能力（HTML 查看器已实现）

| 交互 | 状态 | 实现要点 |
|---|---|---|
| 拖拽旋转 | ✅ | OrbitControls + 阻尼 |
| 滚轮缩放 | ✅ | 按场景半径自动限位 |
| 指针追踪 | ✅ | 射线拾取，模型随指针反向微倾 |
| 悬停读数 | ✅ | 左上角浮层显示元素名/坐标/半径 |
| 点击聚焦 | ✅ | 相机平滑对准该原子 |
| 视角预设 | ✅ | 正面/俯视/侧视/等轴/沿键轴 |
| 分子振动 | ✅ | 时间驱动，多分子按索引错相位 |
| 音频驱动 | ✅ | 拖入音频 → AnalyserNode 取频段能量 → 驱动振动幅度 |
| 自动旋转 | ✅ | 可开关 |
| 截图导出 | ✅ | `snapshot()` → PNG 下载 |
| 晶胞框线 | ✅ | 仅晶体场景，框边长 = 晶格常数，可直接目视核对 |

新增交互直接改 `chem-viewer.js` 对应方法，单分子/多分子/晶体都适用。

## 边界与注意事项

- **`--state ice` 是示意，不是晶格**。它生成的是六方点阵 + 随机取向，硬编码间距（`1.05`/`1.74`），**与任何真实晶体无关**。subtitle 会自动标注"排布为示意"。讲氢键概念可以用，做晶体结构**必须换 `--crystal`**。
- **晶体的质子位置是"满足冰规则的一种构型"，不是真实快照**。真实冰 Ih 中质子无序，存在大量等价的氢键取向。本模块用确定性贪心算法生成一个满足 Bernal-Fowler 规则的构型，**可复现但不代表某个具体实验样品**。要展示"质子无序"这个概念本身，得另做统计或多构型叠加。
- **超胞边缘原子近邻被截断**，配位数 < 4、冰规则不完整，属有限尺寸效应而非结构错误。要完整的 4 配位结构，用 `--cell 5,5,5` 以上（GLB 体积会显著变大，此时查看器会自动降球面精度）。
- **球半径是视觉取向**，不等于共价半径。`display_radius` 有意偏离 `covalent_radius`（O: 0.31 vs 0.66）以增强可读性。
- **面数控制**：单分子约 15k 面，多分子 x18 约 80k 面，GLB 3–4 MB。分子数 > 30 时把 `--sphere-seg/--sphere-rings` 降到 `32`/`20`。晶体体系超过 60 分子时 build.py 会自动降到 `24`/`16`。
- **玻璃质感依赖 `KHR_materials_transmission`**，PPT 内嵌或不支持该扩展的查看器会退化成不透明材质，此时用 `--no-glass` 重生成。
- **不做物理/量子仿真**。振动和氢键断裂是视觉动画，不是模拟结果。

## 依赖

- Python 3.9+
- `numpy`（GLB 打包用）。缺失时：`pip install numpy`
- 浏览器端 three.js 走 CDN（unpkg），需联网

## 参考

- **通用模板层用法**（换业务复用引擎）：见 `references/model3d-template.md`
- 晶体数据来源（晶格常数、空间群、交叉验证）：见 `references/crystal-data.md`
- 几何数据来源与预设分子参数：见 `references/geometry-data.md`
- 新增元素/预设分子/新晶体的方法：见 `references/extending.md`

## 引擎层示例（非化学业务）

要生成其他类型的 3D 主体，直接用引擎层，不碰化学代码：

```python
import sys; sys.path.insert(0, "<skill>/scripts")
import model3d_forge as forge

spec = forge.SceneSpec(title="机构示意", subtitle="节点-连杆模型")
spec.palette = forge.Palette(
    atom_colors={"joint": ("#E8453C", 0.42), "anchor": ("#5B6B7A", 0.34)},
    bond="#9FB6C8", theme="light",
)

# 4 个节点 + 连杆
pts = forge.grid_of(2, 2, 3.0, 3.0)
for i, p in enumerate(pts):
    spec.add_ball(p, 0.42 if i == 0 else 0.34,
                  "joint" if i == 0 else "anchor")
for a in (0, 1, 2):
    spec.add_rod(pts[a], pts[a + 1], 0.09)

forge.build(spec, out_dir="./out/demo", name="mechanism")
```

可用部件只有四种（`add_ball` / `add_rod` / `add_dash` / `add_frame`），与业务无关；分组名由你自己定义。完整参数见 `references/model3d-template.md`。