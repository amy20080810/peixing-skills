/**
 * renderer.ts — 分子球棍模型光栅化器
 *
 * 渲染管线（画家算法 + 深度排序）：
 *   1. 所有原子、键投影到屏幕空间
 *   2. 按相机深度从远到近排序（远端先画，被近端正确遮挡）
 *   3. 化学键按「半根」切分，天然解决交叉键的遮挡问题
 *   4. 原子用径向渐变 + 兰伯特/高光模拟球面，边缘暗化产生体积感
 *   5. 叠加菲涅尔轮廓光 + 接触阴影 + 环境光遮蔽
 */

import {
  Atom,
  Bond,
  Camera,
  ELEMENTS,
  FILL_LIGHT,
  KEY_LIGHT,
  Molecule,
  Projected,
  RIM_LIGHT,
  Vec3,
  add,
  cross,
  defaultCamera,
  dot,
  easeOut,
  hexToRgb,
  lighting,
  lerp,
  mul,
  normalize,
  project,
  sub,
  v3,
  withAlpha,
} from './mol3d';

/** 单个原子渲染后的可见性信息（供调试/高亮使用） */
export type RenderOptions = {
  /** 键的绘制半径（px @ scale=1） */
  bondRadius?: number;
  /** 是否画原子标签 */
  showLabels?: boolean;
  /** 标签字号（Å 球半径为 1 时对应的 px 基准） */
  labelSize?: number;
  /** 是否开启辉光 */
  glow?: boolean;
  /** 描边宽度（px） */
  outline?: number;
  /** 环境光强度倍率 */
  ambient?: number;
};

const DEFAULT_OPTS: Required<RenderOptions> = {
  bondRadius: 13,
  showLabels: true,
  labelSize: 30,
  glow: true,
  outline: 2.0,
  ambient: 1.0,
};

/** 原子在世界空间的有效绘制半径（Å） */
function atomRadius(atom: Atom): number {
  const e = ELEMENTS[atom.element];
  // 用共价半径作球半径，再乘视觉系数让原子看起来饱满。
  // H 单独放大到 1.5倍 —— 否则在 1080p 下H 只有 ~25px，视觉上会被邻原子吞掉。
  // 但不能超过 1.6：再大就会和相邻的重原子球体重叠，标签互相糊在一起。
  const boost = atom.element === 'H' ? 1.50 : 1.32;
  return e.covalent * boost;
}

// ───────────────────────── 原子球 ─────────────────────────

type SphereSpec = {
  cx: number;
  cy: number;
  r: number;
  color: string;
  /** 屏幕空间光斑偏移（法线指向光源的投影） */
  lx: number;
  ly: number;
  /** 菲涅尔强度 0~1 */
  fresnel: number;
  /** 深度衰减（0=最远，1=最近） */
  fog: number;
  alpha: number;
};

function computeSphere(
  atom: Atom,
  pj: Projected,
  cam: Camera,
  highlight: number,
  alpha: number,
): SphereSpec {
  const e = ELEMENTS[atom.element];
  const r = atomRadius(atom) * pj.scale;

  // 光斑方向：把光源方向投影到屏幕
  const viewDir = normalize(sub(cam.pos, pj.world));
  const right = normalize(cross(viewDir, v3(0, 1, 0)));
  const up = cross(right, viewDir);
  const lScreen = {
    x: dot(KEY_LIGHT, right),
    y: -dot(KEY_LIGHT, up),
  };
  const ll = Math.hypot(lScreen.x, lScreen.y) || 1;

  // 正面光照强度（球心朝向相机的法线）
  const frontLit = lighting(viewDir, viewDir, KEY_LIGHT);

  return {
    cx: pj.x,
    cy: pj.y,
    r,
    color: e.color,
    lx: (lScreen.x / ll) * r * 0.36,
    ly: (lScreen.y / ll) * r * 0.36,
    fresnel: 0.45 + highlight * 0.5,
    fog: pj.depth,
    alpha: alpha * (0.55 + frontLit.diffuse * 0.45),
  };
}

/**
 * 绘制一个「看起来是球」的原子。
 * 做法：径向渐变模拟球面受光 → 叠加镜面高光点 → 边缘暗化（terminator）
 * → 菲涅尔轮廓光。这是让 2D 画布产生可信 3D 体积感的关键。
 */
function drawSphere(ctx: CanvasRenderingContext2D, s: SphereSpec, ambient: number) {
  if (s.r < 0.35) return;
  const { cx, cy, r } = s;
  const [br, bg, bb] = hexToRgb(s.color);
  const m = (v: number) => Math.round(Math.max(0, Math.min(255, v)));
  const rgba = (rr: number, gg: number, bbb: number, a: number) =>
    `rgba(${m(rr)},${m(gg)},${m(bbb)},${a})`;

  ctx.save();
  ctx.globalAlpha = s.alpha;

  // 外层辉光（让原子在暗背景上有光晕，提升仿真感）
  const glowR = r * 1.9;
  const g = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, glowR);
  g.addColorStop(0, withAlpha(s.color, 0.30));
  g.addColorStop(0.45, withAlpha(s.color, 0.10));
  g.addColorStop(1, withAlpha(s.color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

  // 本体：主渐变球
  // 偏移后的焦点 = 光斑位置
  const gx = cx + s.lx;
  const gy = cy + s.ly;
  const grad = ctx.createRadialGradient(gx, gy, r * 0.04, cx, cy, r);

  // 暗部（背光侧）— 不是纯黑，带一点环境冷色
  grad.addColorStop(0.00, rgba(br * 1.45, bg * 1.45, bb * 1.45, 1));
  grad.addColorStop(0.16, rgba(br * 1.14, bg * 1.14, bb * 1.14, 1));
  grad.addColorStop(0.42, rgba(br * 0.94, bg * 0.94, bb * 0.94, 1));
  grad.addColorStop(0.68, rgba(br * 0.58 + 14, bg * 0.58 + 16, bb * 0.60 + 26, 1));
  // terminator：明暗交界处
  grad.addColorStop(0.87, rgba(br * 0.30 + 10, bg * 0.30 + 12, bb * 0.34 + 22, 1));
  // 边缘暗化（AO 感）
  grad.addColorStop(1.00, rgba(br * 0.16 + 4, bg * 0.16 + 6, bb * 0.22 + 14, 1));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 补光（右侧，弱暖）
  const fill = ctx.createRadialGradient(
    cx + r * 0.52, cy + r * 0.30, r * 0.02,
    cx + r * 0.52, cy + r * 0.30, r * 0.95,
  );
  fill.addColorStop(0, rgba(br * 1.05 + 30, bg * 1.02 + 24, bb * 0.98 + 18, 0.42));
  fill.addColorStop(1, rgba(0, 0, 0, 0));
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 菲涅尔轮廓光（青色，勾出球体轮廓 —— 玻璃/晶体质感的关键）
  const rim = ctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r * 1.02);
  rim.addColorStop(0, 'rgba(120, 220, 255, 0)');
  rim.addColorStop(0.82, `rgba(150, 230, 255, ${0.20 * s.fresnel})`);
  rim.addColorStop(1, `rgba(200, 245, 255, ${0.52 * s.fresnel})`);
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.005, 0, Math.PI * 2);
  ctx.fill();

  // 镜面高光点（小而锐）
  const hx = cx + s.lx * 1.35;
  const hy = cy + s.ly * 1.35;
  const spec = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * 0.34);
  spec.addColorStop(0, 'rgba(255,255,255,0.92)');
  spec.addColorStop(0.35, 'rgba(255,255,255,0.34)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.arc(hx, hy, r * 0.34, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ───────────────────────── 化学键 ─────────────────────────

type BondSeg = {
  x0: number; y0: number;
  x1: number; y1: number;
  depth: number;
  width: number;
  order: number;
  /** 双键/三键的偏移量 */
  offset: number;
  colorA: string;
  colorB: string;
  /** 从 A 端到 B 端的深度差，用于明暗渐变 */
  dz: number;
  /** 是否被标记为正在反应 */
  forming?: boolean;
};

function drawBondSeg(ctx: CanvasRenderingContext2D, s: BondSeg, ambient: number) {
  const w = Math.max(s.width, 0.4);
  const dx = s.x1 - s.x0;
  const dy = s.y1 - s.y0;
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;

  ctx.save();

  // 外描边（深色，让键从背景里浮出来）
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(6, 12, 22, 0.55)';
  ctx.lineWidth = w + 2.6;
  ctx.beginPath();
  ctx.moveTo(s.x0, s.y0);
  ctx.lineTo(s.x1, s.y1);
  ctx.stroke();

  // 键主体：沿长度方向的线性渐变，两端取两端原子的颜色
  // 靠近观察者的一端更亮 → 明暗线索
  const bright = (hex: string, f: number) => {
    const [r, g, b] = hexToRgb(hex);
    const c = (v: number) => Math.round(Math.max(0, Math.min(255, v * f)));
    return `rgb(${c(r)},${c(g)},${c(b)})`;
  };
  const grad = ctx.createLinearGradient(s.x0, s.y0, s.x1, s.y1);
  grad.addColorStop(0, bright(s.colorA, s.dz > 0 ? 1.0 : 0.6));
  grad.addColorStop(0.5, bright(s.colorA, 0.95));
  grad.addColorStop(1, bright(s.colorB, s.dz > 0 ? 0.6 : 1.0));

  ctx.strokeStyle = grad;
  ctx.lineWidth = w;
  ctx.beginPath();
  ctx.moveTo(s.x0, s.y0);
  ctx.lineTo(s.x1, s.y1);
  ctx.stroke();

  // 圆柱感：沿键的一侧加一条细高光
  const hOff = w * 0.24;
  ctx.strokeStyle = 'rgba(255,255,255,0.30)';
  ctx.lineWidth = Math.max(w * 0.20, 0.5);
  ctx.beginPath();
  ctx.moveTo(s.x0 + nx * hOff, s.y0 + ny * hOff);
  ctx.lineTo(s.x1 + nx * hOff, s.y1 + ny * hOff);
  ctx.stroke();

  ctx.restore();
}

// ───────────────────────── 主渲染函数 ─────────────────────────

export type SceneItem =
  | { kind: 'molecule'; mol: Molecule; offset?: Vec3; rotation?: Vec3; alpha?: number; opacity?: number; emissive?: number }
  | { kind: 'label'; world: Vec3; text: string; sub?: string; color?: string; alpha?: number; size?: number };

/**
 * 渲染一个分子。内部完成：投影 → 排序 → 键半切分 → 原子球面绘制 → 标签。
 */
export function renderMolecule(
  ctx: CanvasRenderingContext2D,
  mol: Molecule,
  cam: Camera,
  worldOffset: Vec3 = v3(0, 0, 0),
  rotation: Vec3 = v3(0, 0, 0),
  alpha = 1,
  opts: Partial<RenderOptions> = {},
  emissive = 0,
) {
  if (alpha <= 0.002) return;
  const o = { ...DEFAULT_OPTS, ...opts };

  // 近裁剪面：相机背后的点直接剔除（否则投影会放大失控）
  const NEAR = 0.6;

  // 1. 分子局部坐标 → 世界坐标（含旋转）
  const rx = rotateX(rotation.x);
  const ry = rotateY(rotation.y);
  const rz = rotateZ(rotation.z);
  const world: Record<string, Vec3> = {};
  for (const a of mol.atoms) {
    let p = a.pos;
    p = applyMat(p, rz);
    p = applyMat(p, ry);
    p = applyMat(p, rx);
    world[a.id] = add(p, worldOffset);
  }

  // 2. 投影（相机背后的原子剔除）
  const pj: Record<string, Projected> = {};
  const visible: Record<string, boolean> = {};
  for (const a of mol.atoms) {
    const p = project(a.pos, cam, add(worldOffset, sub(world[a.id], a.pos)));
    pj[a.id] = p;
    visible[a.id] = p.depth > NEAR;
  }

  // 3. 深度范围（用于归一化 fog）
  let dMin = Infinity;
  let dMax = -Infinity;
  for (const a of mol.atoms) {
    dMin = Math.min(dMin, pj[a.id].depth);
    dMax = Math.max(dMax, pj[a.id].depth);
  }
  const dSpan = Math.max(dMax - dMin, 1e-6);

  // 原子 id → 元素 映射（避免 find 在循环里反复线性查找，也避免 id 歧义）
  const atomById = new Map<string, Atom>();
  for (const a of mol.atoms) atomById.set(a.id, a);

  // 4. 组装绘制队列：键（半切分）+ 原子，按深度从远到近
  type Drawable =
    | { d: number; kind: 'bond'; seg: BondSeg }
    | { d: number; kind: 'atom'; atom: Atom; sphere: SphereSpec };

  const queue: Drawable[] = [];

  // 键：按「半根」切分 —— A 半截从 A 到中点，B 半截从 B 到中点。
  // 这样交叉的两根键会天然前后遮挡正确（画家算法的一半）。
  for (const b of mol.bonds) {
    const pa = pj[b.a];
    const pb = pj[b.b];
    if (!pa || !pb) continue;
    // 任一端在相机背后 → 整根键不画
    if (!visible[b.a] || !visible[b.b]) continue;
    const ea = atomById.get(b.a);
    const eb = atomById.get(b.b);
    if (!ea || !eb) continue;
    const ca = ELEMENTS[ea.element].color;
    const cb = ELEMENTS[eb.element].color;

    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    const dz = pa.depth - pb.depth;

    // 双键：画两条平行线，偏移量 0.16 Å
    const offsets: number[] = b.order === 1 ? [0] : b.order === 2 ? [-0.19, 0.19] : [-0.24, 0, 0.24];

    for (const off of offsets) {
      // 偏移方向：在屏幕空间垂直于键
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l;
      const ny = dx / l;
      const so = off * ((pa.scale + pb.scale) / 2);
      // 键半径：bondRadius 以「1/3 原子半径」为基准单位，再乘两端平均投影比，
      // 使键的正比于原子球大小 —— 这才是球棍模型该有的比例关系。
      const avgScale = (pa.scale + pb.scale) / 2;
      // 参考：O 原子 covalent=0.66 Å → 视觉半径 0.87 Å。若 bondRadius=16 表示
      // 在 scale=100 px/Å 时键半径 16px，则 16/100 = 0.16 Å/px/Å 系数。
      const K = o.bondRadius / 100;
      const wpx = 0.16 * K * avgScale;

      queue.push({
        d: (pa.depth + pb.depth) / 2,
        kind: 'bond',
        seg: {
          x0: pa.x + nx * so, y0: pa.y + ny * so,
          x1: mx + nx * so, y1: my + ny * so,
          depth: pa.depth, width: wpx,
          order: b.order, offset: off, colorA: ca, colorB: ca, dz,
        },
      });
      queue.push({
        d: (pa.depth + pb.depth) / 2 + 0.001,
        kind: 'bond',
        seg: {
          x0: mx + nx * so, y0: my + ny * so,
          x1: pb.x + nx * so, y1: pb.y + ny * so,
          depth: pb.depth, width: wpx,
          order: b.order, offset: off, colorA: cb, colorB: cb, dz: -dz,
        },
      });
    }
  }

  // 原子
  const spheres: SphereSpec[] = [];
  for (const a of mol.atoms) {
    if (!visible[a.id]) continue;
    const p = pj[a.id];
    const s = computeSphere(a, p, cam, (a.highlight ?? 0) + emissive, 1);
    spheres.push(s);
    queue.push({ d: p.depth - 0.002, kind: 'atom', atom: a, sphere: s });
  }

  // 5. 远 → 近排序
  queue.sort((p, q) => q.d - p.d);

  // 6. 绘制
  for (const item of queue) {
    if (item.kind === 'bond') {
      ctx.globalAlpha = alpha * 0.96;
      drawBondSeg(ctx, item.seg, o.ambient);
    } else {
      drawSphere(ctx, item.sphere, o.ambient);
    }
  }
  ctx.globalAlpha = 1;

  // 7. 原子标签（画在最上层，永远清晰）
  if (o.showLabels) {
    for (const a of mol.atoms) {
      if (!visible[a.id]) continue;
      const lvl = a.label ?? 0;
      if (lvl <= 0) continue;
      const p = pj[a.id];
      const e = ELEMENTS[a.element];
      const r = atomRadius(a) * p.scale;
      const fs = o.labelSize * Math.max(0.5, Math.min(r / 14, 2.1));
      const fade = (a.label ?? 0) > 1 ? 1 : 0.88;
      // 标签锚点：球心正上方，而不是球心。
      // 放在球心会被高光/渐变糊住，且相邻原子的标签容易重叠成"HHH"糊字。
      const anchorY = p.y - r * 0.46;
      ctx.save();
      ctx.globalAlpha = alpha * fade;
      ctx.font = `700 ${fs.toFixed(1)}px "PingFang SC","Microsoft YaHei","Segoe UI",system-ui,sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // 先铺一层半透明底片，保证任何球色/背景上都可读
      const tw = ctx.measureText(e.symbol).width;
      ctx.fillStyle = 'rgba(6, 14, 26, 0.72)';
      ctx.beginPath();
      ctx.ellipse(p.x, anchorY, tw * 0.72 + fs * 0.30, fs * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(4, 10, 20, 0.95)';
      ctx.lineWidth = Math.max(2.2, fs * 0.15);
      ctx.lineJoin = 'round';
      ctx.strokeText(e.symbol, p.x, anchorY);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(e.symbol, p.x, anchorY);
      ctx.restore();
    }
  }
}

// ───────────────────────── 旋转矩阵 ─────────────────────────

function applyMat(p: Vec3, m: number[][]): Vec3 {
  return v3(
    m[0][0] * p.x + m[0][1] * p.y + m[0][2] * p.z,
    m[1][0] * p.x + m[1][1] * p.y + m[1][2] * p.z,
    m[2][0] * p.x + m[2][1] * p.y + m[2][2] * p.z,
  );
}

const rotateX = (a: number) => [
  [1, 0, 0],
  [0, Math.cos(a), -Math.sin(a)],
  [0, Math.sin(a), Math.cos(a)],
];
const rotateY = (a: number) => [
  [Math.cos(a), 0, Math.sin(a)],
  [0, 1, 0],
  [-Math.sin(a), 0, Math.cos(a)],
];
const rotateZ = (a: number) => [
  [Math.cos(a), -Math.sin(a), 0],
  [Math.sin(a), Math.cos(a), 0],
  [0, 0, 1],
];

// ───────────────────────── 世界空间标签 ─────────────────────────

export function drawWorldLabel(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  world: Vec3,
  text: string,
  opts: {
    color?: string;
    size?: number;
    alpha?: number;
    sub?: string;
    weight?: number;
    align?: CanvasTextAlign;
  } = {},
) {
  const {
    color = '#EAF4FF',
    size = 34,
    alpha = 1,
    sub,
    weight = 700,
    align = 'center',
  } = opts;
  const p = project(v3(0, 0, 0), cam, world);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';

  // 中文优先字体栈
  const font = `${weight} ${size.toFixed(1)}px "PingFang SC","Microsoft YaHei","Noto Sans SC","Segoe UI",system-ui,sans-serif`;
  ctx.font = font;
  ctx.lineWidth = Math.max(3, size * 0.17);
  ctx.strokeStyle = 'rgba(3, 8, 16, 0.85)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, p.x, p.y);
  ctx.fillStyle = color;
  ctx.fillText(text, p.x, p.y);

  if (sub) {
    const sSize = size * 0.66;
    ctx.font = `500 ${sSize.toFixed(1)}px "PingFang SC","Microsoft YaHei","Noto Sans SC","Segoe UI",system-ui,sans-serif`;
    ctx.lineWidth = Math.max(2.5, sSize * 0.17);
    ctx.strokeText(sub, p.x, p.y + size * 0.82);
    ctx.fillStyle = 'rgba(215, 232, 250, 0.82)';
    ctx.fillText(sub, p.x, p.y + size * 0.82);
  }
  ctx.restore();
}

// ───────────────────────── 屏幕空间粒子 / 气泡 ─────────────────────────

/** 带体积感的球（用于气泡、水合层），半透明 */
export function drawBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  alpha: number,
  tint = '#9FE8FF',
) {
  if (r < 0.3 || alpha <= 0.003) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
  g.addColorStop(0.00, withAlpha(tint, 0.30));
  g.addColorStop(0.62, withAlpha(tint, 0.13));
  g.addColorStop(0.90, withAlpha(tint, 0.34));
  g.addColorStop(1.00, withAlpha('#FFFFFF', 0.14));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();

  // 上缘反光 —— 气泡感的关键
  const h = ctx.createRadialGradient(
    x - r * 0.34, y - r * 0.40, 0,
    x - r * 0.34, y - r * 0.40, r * 0.42,
  );
  h.addColorStop(0, 'rgba(255,255,255,0.62)');
  h.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = h;
  ctx.beginPath();
  ctx.arc(x - r * 0.34, y - r * 0.40, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}