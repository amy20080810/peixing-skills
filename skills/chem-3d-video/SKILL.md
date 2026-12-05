---
name: chem-3d-video
description: 用 Remotion 生成化学反应的 3D 分子仿真视频（球棍模型 + CPK 配色 + 真实键长键角）。当用户要求"做化学反应的3D/仿真/分子动画视频""把分子反应做成视频""酸碱中和/离子反应可视化""生成球棍模型动画"时触发。已内置盐酸+氢氧化钠中和反应为完整可运行范例。触发词：3D 分子视频、化学反应动画、分子仿真、球棍模型、中和反应视频、粒子可视化教学视频、Remotion 分子可视化。
---

# 化学反应 3D 分子仿真视频生成器

用 Remotion + 自研 CPU 光栅化器，生成有真实体积感、真实键长键角的分子反应动画视频。

## 为什么不直接用 Three.js（重要，先读这段）

Remotion 的 `render` 是**逐帧无头渲染**（headless Chrome）。WebGL 在无头环境下拿不到上下文，表现为随机黑屏或整片失败。

**所以本 skill 用 Canvas 2D 自研光栅化器**。三条硬理由：

| 方案 | 无头稳定性 | 体积感 | 遮挡正确性 |
|---|---|---|---|
| Three.js / WebGL | ❌ 随机黑屏 | 好 | 好 |
| 自研Canvas 2D（本skill） | ✅ 100% 可复现 | 好（见下） | 好（画家算法+半键切分） |

关键结论：**球棍模型的体积感不依赖 WebGL，靠对了光照模型用 Canvas 2D 也能做到。**

## 快速开始

```bash
# 1. 进入工作目录
cd <项目目录>

# 2. 安装依赖（必须用国内镜像，否则可能卡死数小时）
npm install --registry=https://registry.npmmirror.com --fetch-timeout=60000

# 3. 预览（可选）
npx remotion studio

# 4. 出图（调试用，比渲染视频快）
npx remotion still Neutralization out/test.png --frame=760

# 5. 渲染完整视频
npx remotion render Neutralization out/输出.mp4
```

## 项目结构

```
src/
  index.ts              入口，registerRoot
  Root.tsx              Composition 定义（分辨率/时长/fps）
  scene/
    mol3d.ts            3D 数学 + 相机 + 元素周期表数据 + 噪声
    renderer.ts         球棍模型光栅化器（核心）
    chemistry.ts        分子结构定义（键长/键角，单位 Å）
    storyboard.ts       分镜脚本（幕次、关键帧）
    Scene.tsx           主场景：把上面全部组装起来
remotion.config.ts      编码设置
```

## 五个模块的职责

### 1. `mol3d.ts` — 数学与数据层

- **坐标系**：右手系，Y 轴向上（化学惯例），单位 Å（1e-10 m）
- **确定性随机**：`hash(n)` 用 `sin` 散列，不用 `Math.random()`。Remotion 逐帧独立渲染，随机数会导致每帧画面抖动
- **布朗运动**：`brownianV(t, seed, scale)` 多倍频值噪声叠加，模拟溶液中离子的热运动。成键后用 `transfer` 衰减幅度（结合后更"稳"）
- **元素数据**：CPK 标准配色 + Cordero 2008 共价半径 + Alvarez 2013 范德华半径

### 2. `renderer.ts` — 光栅化器（核心）

渲染管线，**顺序不能乱**：

```
1. 分子局部坐标 → 世界坐标（含三轴旋转）
2. 投影到屏幕空间
3. 剔除相机背后的点（depth <= 0.6直接丢弃）← 不做会出满屏巨球
4. 组装绘制队列：键拆成"半根" + 原子
5. 按相机深度从远到近排序（画家算法）
6. 绘制：先键后原子，原子带球面着色
7. 原子标签画在最上层
```

**让 2D 画出 3D 体积感的四层叠加**（`drawSphere` 内依次绘制）：

| 层 | 做法 | 作用 |
|---|---|---|
| 外层辉光 | 径向渐变，色= 元素色，alpha 0.30→0 | 从暗背景里浮起来 |
| 球面本体 | 径向渐变**焦点偏移向光源**，5 个色标 | 明暗交界处（terminator）产生球感 |
| 菲涅尔轮廓光 | 青色，r*0.62→r*1.02 环带 | 勾出球体轮廓，玻璃/晶体质感 |
| 镜面高光 | 小而锐的白色径向渐变，偏移 = 光斑方向×1.35 | 眼睛看到"这里反光" |

配色细节：
- 暗部**不是纯黑**，用 `元素色 × 0.30 + 冷色偏移(10,12,22)`，避免死黑
- 键的圆柱感：沿键一侧画一条 `rgba(255,255,255,0.30)` 细高光

**化学键的半切分技巧**：一根键拆成"A→中点"和"B→中点"两段分别入队。这让交叉的两根键天然前后遮挡正确——只用画家算法整体排序时，交叉处会出现错误遮挡。

### 3. `chemistry.ts` — 化学数据层

**所有键长键角必须是实测值，不能拍脑袋。**

本例使用的标准值：

| 量 | 值 | 来源 |
|---|---|---|
| H–Cl 键长 | 1.2746 Å | NIST CCCBDB，HCl 平衡键长 r_e |
| O–H 键长（自由基） | 0.9572 Å | NIST CCCBDB |
| O–H 键长（H₃O⁺ 内） | 1.0100 Å | — |
| H–O–H 键角（水） | 104.5° | NIST CCCBDB实验值 |
| H–O–H 键角（H₃O⁺） | 113.0° | 三角锥 |
| 中和热ΔH | −57.3 kJ/mol | 中学化学标准数据 |

**改新分子时最重要的一条铁律：**

> 离子化合物（NaOH、NaCl、CaO…）**不能画成共价双原子分子**。它们由独立离子构成，Na 与 O 之间**没有共价键**。画成"HCl 样子"是严重化学错误。

正确画法：拆成两个独立离子，靠近但**不画键**。

```ts
// ❌ 错误：NaOH 画成了 Na—O—H
renderMolecule(ctx, hcl, cam, pos, rot, alpha, opts);

// ✅ 正确：Na⁺ 和 OH⁻ 是两个独立球，不连线
renderMolecule(ctx, ionNa, cam, posAdd(base, v3(-1.25, 0, 0)), rot, alpha, opts);
renderMolecule(ctx, ionOH, cam, posAdd(base, v3( 1.15, 0.2, 0)), rot, alpha, opts);
```

另一条：**酸性水溶液中不存在"裸露 H⁺"**，它必定结合一个水分子成为 H₃O⁺。要画H⁺ 就画 H₃O⁺。

### 4. `storyboard.ts` — 分镜脚本

用幕（Act）+ 关键帧（KEY_FRAMES）双轨驱动：

- `ACTS`：每幕有 `from/to`（帧号）、`title`、`caption`、`tag`
- `KEY_FRAMES`：`dissolveStart / ionizeDone / approachStart / transferStart / bondFormed / spectatorStart`
- 分子动作、相机动作、HUD 文案全部对齐到关键帧

改新反应时，**先改这张表**，再改 Scene 的分支。

### 5. `Scene.tsx` — 组装层

`computeState(frame, W, H)` 是**纯函数**：输入帧号，输出整个分子系统的时空状态（相机、每个分子位置、转移进度、自转角）。这样每帧独立可复现。

渲染层按固定顺序绘制：背景 → 背景溶剂层 → 反应物 → 电离产物 → 产物 → 旁观离子 → 叠加特效 → HUD。

## 已踩过的坑（照抄即可，别再犯）

### 坑1：相机必须先定 target 再摆位

```ts
// ❌ 错：cameraOrbit 用 cam.target 算位置，而你在这行之后才改 target
cam = cameraOrbit(cam, yaw, pitch, dist);   // 围绕旧 target 转
target = v3(0, 0.3, 0);                     // 看向新点 → 主体偏移出画

// ✅ 对：显式传 target
target = v3(0, 0.3, 0);
cam = cameraOrbit(cam, yaw, pitch, dist, target);
```

### 坑2：背景层必须用独立相机

主相机推近时，背景分子的 z 会跑到相机后方，`depth` 变负→ 被钳位 → **放大成满屏巨球**。

```ts
// ✅ 背景层用固定的远景相机 + 深度剔除
const bgCam = cameraOrbit(defaultCamera(W, H, 62), yaw, 0.28, 62, v3(0,0,0));
const bgFwd = normalize(sub(bgCam.target, bgCam.pos));
// ... 算depth，if (depth < 6) continue;
```

### 坑3：相机距离不能到个位数

```
focal = (H/2) / tan(fov/2) = 540 / tan(19°) ≈ 1568 px
```
要让水分子（约 2 Å宽）占画面约 120px → `scale ≈ 60 px/Å` → `dist ≈ 1568/60 ≈ 26 Å`。

**所以全程距离保持 17~34 Å。** 推近到 7Å 会让原子球直径占满屏幕。

### 坑4：键的屏幕宽度要正比于投影 scale

```ts
// ❌ 错：又乘 scale 又除以 cam.height/12，两个错误叠加
width: o.bondRadius * 0.62 * avgScale / (cam.height / 12)

// ✅ 对：键半径以 Å 定义，再乘投影 scale
const K = o.bondRadius / 100;        // 16 → 0.16 px per (px/Å)
const wpx = 0.16 * K * avgScale;
```

### 坑5：标签锚点放球心会被高光糊住

相邻原子的标签容易重叠成"HHH"糊字。**锚点移到球心上方 `r * 0.46`**，并加半透明椭圆底片。

### 坑6：小原子要单独放大

H 的共价半径只有 0.31 Å，在 1080p 下约 25px，会被邻原子吞掉。但**不能超过 1.6倍**，再大就和重原子球重叠。

```ts
const boost = atom.element === 'H' ? 1.50 : 1.32;
```

### 坑7：别同时开元素标签和化学式标签

画面里 `drawWorldLabel(..., 'H₂O')` 已经标了化学式，就不要让 `renderMolecule` 再画"H""O"元素符号——必重叠。全片统一：**元素标签由 `drawWorldLabel` 负责，`showLabels: false`**。

### 坑8：反应物必须随转移进度淡出

质子转移一旦开始，H₃O⁺ 和 OH⁻ 作为独立物种**已不存在**（它们结合成了水）。让它们一直画着 = 化学逻辑错误。

```ts
const reactantFade = interpolate(state.transfer, [0.0, 0.28], [1, 0], {...});
```

### 坑9：产物不能提前出现

```ts
// ❌ 错：ionAppear 在 t≈0 时已是 1，水分子一进这段就出现
Math.max(ionAppear, t)

// ✅ 对：纯 transfer 驱动，前 10% 完全透明
const productAlpha = interpolate(t, [0.10, 0.55], [0, 1], {...});
```

### 坑10：`globalAlpha` 泄漏让整颗球变半透明（本 skill 最贵的一个坑）

**症状**：CPK 鲜红 `#FF0D0D` 渲染成粉嫩半透明 `rgb(212,159,168)`；
Na 的紫 `#AB5CF2` 变成淡紫。肉眼看像"高光把色相冲淡了"。

**根因**：`drawSphere` 第1 层画接触阴影时设了
`ctx.globalAlpha = s.alpha * 0.30`，画完阴影**没有复位**就接着画主渐变球
→ 整颗球只画在 30% 不透明度上，白底透进来 = 粉嫩半透明。

**修法**：阴影层之后立刻 `ctx.globalAlpha = s.alpha;`

**为什么这个坑值得单独写**：现象和"高光系数调太大"几乎一模一样。
我先后调了三轮提亮系数（0.44 → 0.38 → 饱和度自适应），每一轮都"改善了一点"，
但真因一个都没动。

> **通用教训：当"渲染结果与预期不符"时，先 print 实际像素值再倒推代码，
> 不要在参数上调三轮。** 现象指向 A 而在 A 上久试无功时，真因大概率不在 A。
> 换观测手段（像素采样 / 打印中间量），而不是继续在错误的参数上加杠杆。

```bash
# 采样某个像素的 RGB，用来判断"渲染结果到底是不是我要的颜色"
python -c "
import zlib,struct
def readpng(p):
    d=open(p,'rb').read(); pos=8; idat=b''
    while pos<len(d):
        ln=struct.unpack('>I',d[pos:pos+4])[0]; typ=d[pos+4:pos+8]; data=d[pos+8:pos+8+ln]
        if typ==b'IHDR': w,h,bd,ct=struct.unpack('>IIBB',data[:10])
        elif typ==b'IDAT': idat+=data
        pos+=12+ln
    raw=zlib.decompress(idat); bpp=4 if ct==6 else 3
    stride=w*bpp; out=bytearray(); prev=bytearray(stride); i=0
    for y in range(h):
        f=raw[i]; i+=1; line=bytearray(raw[i:i+stride]); i+=stride
        for x in range(stride):
            a=line[x-bpp] if x>=bpp else 0; b=prev[x]; c=prev[x-bpp] if x>=bpp else 0
            if f==1: line[x]=(line[x]+a)&255
            elif f==2: line[x]=(line[x]+b)&255
            elif f==3: line[x]=(line[x]+(a+b)//2)&255
            elif f==4:
                pp=a+b-c; pa=abs(pp-a); pb=abs(pp-b); pc=abs(pp-c)
                pr=a if (pa<=pb and pa<=pc) else (b if pb<=pc else c)
                line[x]=(line[x]+pr)&255
        out+=line; prev=line
    return w,h,bpp,bytes(out)
w,h,bpp,px=readpng('out/k0700.png')
def at(x,y):
    o=y*w*bpp+x*bpp; return px[o],px[o+1],px[o+2]
print(at(714,544))   # 改成你要采样的坐标
"
```

### 坑11：亮底上screen 混合等于没画

`screen` 的公式是 `1-(1-a)(1-b)`，底色接近纯白时结果仍接近纯白 = 等于什么都没画。
从暗底切到亮底时，凡是用 `screen` 画辉光/冲击波/热雾的地方**全部失效**。

**替代**：写一个 `additiveGlow()`，用 `source-over` + 低透明径向渐变。

```ts
function additiveGlow(ctx, x, y, r, rgb, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
```

### 坑12：饱和色的暗部不能压向灰蓝

CPK 配色是高饱和纯色。暗部一旦掺灰蓝，色相会往粉里跑，元素识别度直接崩。

```ts
// ❌ 错：暗部压向冷蓝灰 → O 的红变粉
function darken(r,g,b,t,k){ /* mix toward (22,44,74) */ }

// ✅ 对：同色相压深（三通道等比缩放，不掺灰蓝）
function deepen(r,g,b,t){ const k = 1 - Math.min(0.8, t); return [r*k, g*k, b*k]; }
```

配套：**高光提亮也要按饱和度自适应**，否则纯白 0.72 的高光椭圆
盖在鲜红上等于在氧上盖了一层白漆。

```ts
const sat = (Math.max(b0,g0,b1) - Math.min(b0,g0,b1)) / Math.max(b0,g0,b1);
const hiK = (0.10 + 0.34 * (1 - sat)) * sh;   // O(sat .95)→12%  H(sat .04)→44%
```

### 坑13：背景层「只去饱和不��亮」会变成黑点

背景分子要"退到空气里"，需要**去饱和 + 向底色提亮**两步：

```ts
// 去饱和后向底色 #F2F7FC 靠 35% → 实现"退到空气里"
const BR=242, BG=247, BB=252, mixT=0.35;
```

**且背景小球要用独立的"压平"曲线**：小球半径只有 10~14px，
沿用前景的暗部曲线会让暗部占比过高，实测 `rgb(69,63,65)`，
比容器底色 `rgb(226,237,248)` 暗一大截 → 观众第一眼看到的是这些黑点，不是主角。
背景层还要**关掉接触阴影和边缘加深带**（小球上会糊成脏色）。

⚠️ 附带陷阱：`desaturate` 的明度用 0.299/0.587/0.114 加权，
而 `drawSphere` 判断浅色球用的是**算术平均**。两边不一致时，
去饱和后的背景球会被误判成浅色球而走 `darken()` 路径 → 红背景球变褐黑球。**必须统一。**

### 坑14：标签避让只做一级不够

`measureMolecule()` 实测包围盒顶边只解决"躲自己的球"。
幕5 里 Na⁺ 恰好落在水分子正上方时，标签还是会被压住。
要做**两级**：先躲自己的球，再投影旁观离子判断是否在标签附近 → 水平推开。

```ts
const pNa = project(v3(0,0,0), cam, state.sodium);
const dxs = pNa.x - m.cx;
if (Math.abs(dxs) < 130 && pNa.y < m.top + 20 && pNa.y > m.top - 170) {
  // 往**远离离子**的方向推，符号写反会把标签推到离子身上
  screenDx = dxs > 0 ? -(130 - dxs + 24) : 130 + dxs + 24;
}
```

### 坑15：`project()` 的 offset 不要再传两次

```ts
// ❌ 错：project 内部会做 w = p + offset，这里又手动加了一次
const p = project(a.pos, cam, add(worldOffset, sub(world[a.id], a.pos)));
// → 实际算出 w = rotatedPos + 2 * worldOffset，分子被推到 2 倍偏移处

// ✅ 对：直接传已算好的世界坐标
const p = project(v3(0, 0, 0), cam, world[a.id]);
```

这个 bug 很阴险：它不报错，只是让全片取景悄悄失配。
**修完必须重新标定所有相机距离与分子间距**——原来的数值是为了补偿这个 bug 调出来的。

## 改造成新反应的步骤

1. **查键长键角** → 在 `chemistry.ts` 加分子构造函数，只用实测值
2. **判断离子/共价** → 离子化合物拆成独立离子，不画键
3. **列关键帧** → 改 `storyboard.ts` 的 `KEY_FRAMES` 和 `ACTS`
4. **写轨迹** → 改 `Scene.tsx` 的 `computeState`：相机分段 + 分子位置
5. **逐段出图验证** → `npx remotion still Neutralization out/k700.png --frame=700`，一次改一处，别一次调多处
6. **全片渲染**

## 常见报错对照表

| 报错/现象 | 原因 | 解决 |
|---|---|---|
| 渲染出全黑/纯色 | 视频文件是异常产物 | 删掉 out/*.mp4 重新渲染 |
| 原子变成满屏巨球 | 相机距离过近，或背景分子跑到相机后方 | 见坑2、坑3 |
| 主体偏移出画 | 相机绕旧 target 转| 见坑1 |
| 键粗得离谱/细如发丝 | 键宽公式错误 | 见坑4 |
| 每帧画面都在抖 | 用了 `Math.random()` | 换`hash(n)` 确定性随机 |
| 文字重叠成糊字 | 元素标签与化学式标签同时开 | 见坑5、坑7 |
| npm install 卡死数小时 | npmjs源不稳定 | 换 `--registry=https://registry.npmmirror.com` |
| `Cannot read property 'bundle'` | 从 `@remotion/renderer` 导入 | `bundle` 在 `@remotion/bundler` |
| `Argument of type '"libx264"'` 不匹配 | codec 枚举变了 | 用 `Config.setCodec('h264')` |
| 变量在使用处未定义（如 `t`） | 局部变量作用域 | 检查是否在 `computeState` 内定义却在 useEffect 里用|

## 调参速查

| 想改什么 | 改哪里 |
|---|---|
| 分辨率 | `Root.tsx` 的 `width/height` |
| 时长 / 帧率 | `Root.tsx` 的 `durationInFrames/fps` |
| 幕次与文案 | `storyboard.ts` 的 `ACTS` |
| 相机路径 | `Scene.tsx` 的 `computeState` 里7 个 `if/else if` 分支 |
| 分子位置 | `Scene.tsx` 的 `computeState` 里 `h3` / `oh` 赋值 |
| 配色 | `mol3d.ts` 的 `ELEMENTS` |
| 体积感/辉光强度 | `renderer.ts` 的 `drawSphere` 各渐变色标 alpha |
| 背景层亮度 | `Scene.tsx` 溶剂层 `renderMolecule` 的 alpha（建议 ≤0.22） |

## 已验证的成品参数

- 1920×1080、30fps、45 秒（1350 帧）
- H.264 / yuv420p / CRF 17
- 渲染耗时：单帧 still 约 70~90 秒（含Chrome 启动），全片约 30~50 分钟（concurrency=4）
- `setVideoImageFormat('jpeg')` + `setJpegQuality(96)`：PNG 太慢，JPEG 完全够用