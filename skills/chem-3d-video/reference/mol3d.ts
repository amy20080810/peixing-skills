/**
 * mol3d.ts — 自研 3D 分子光栅化渲染引擎
 *
 * 为什么不用 Three.js：Remotion 的 render 是逐帧无头渲染，WebGL 在无头
 * 环境下上下文经常拿不到，导致随机黑屏。自研 CPU 光栅化保证每一帧
 * 可复现、可确定性渲染。
 *
 * 坐标系：右手系，Y 轴向上（化学惯例）。
 * 单位：1 埃（Å）≈ 键长尺度（H-Cl 约 1.27 Å，O-H 约 0.96 Å）
 */

// ─────────────────────────── 基础数学 ───────────────────────────

export type Vec3 = { x: number; y: number; z: number };

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));

export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

export function normalize(a: Vec3): Vec3 {
  const l = len(a);
  return l < 1e-9 ? v3(0, 0, 0) : mul(a, 1 / l);
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  z: lerp(a.z, b.z, t),
});

export const clamp = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

export const easeInOut = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);
export const easeIn = (t: number): number => t * t * t;

/** 确定性伪随机：同一个 seed 永远给同一个值，避免 Remotion 逐帧抖动 */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453123;
  return s - Math.floor(s);
}

export function hash3(n: number): [number, number, number] {
  return [hash(n), hash(n + 91.7), hash(n + 173.3)];
}

/** 平滑确定性噪声（值噪声 + 平滑插值） */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(i + seed * 31.7), hash(i + 1 + seed * 31.7), u);
}

/**
 * 布朗运动（多倍频噪声叠加）—— 模拟分子的热运动。
 * 溶液里的离子不是静止的，做布朗运动才有"活"的仿真感。
 */
export function brownian(t: number, seed: number, scale = 1): number {
  return (
    (noise1(t * 0.9 + seed * 13.1, seed) * 2 - 1) * 1.0 +
    (noise1(t * 2.1 + seed * 27.7, seed + 5) * 2 - 1) * 0.45 +
    (noise1(t * 4.3 + seed * 41.3, seed + 11) * 2 - 1) * 0.18
  ) * scale;
}

/** 三维布朗位移 */
export function brownianV(t: number, seed: number, scale = 1): Vec3 {
  return v3(
    brownian(t, seed, scale),
    brownian(t, seed + 7, scale),
    brownian(t, seed + 19, scale),
  );
}

// ─────────────────────── 元素周期表数据 (CPK配色) ───────────────────────

export type ElementSymbol =
  | 'H' | 'He' | 'Li' | 'Be' | 'B' | 'C' | 'N' | 'O' | 'F' | 'Ne'
  | 'Na' | 'Mg' | 'Al' | 'Si' | 'P' | 'S' | 'Cl' | 'Ar' | 'K' | 'Ca'
  | 'Fe' | 'Cu' | 'Zn' | 'Br' | 'I';

export type ElementData = {
  symbol: ElementSymbol;
  name: string;      // 中文名
  pinyin: string;    // 拼音
  /** CPK 标准配色（球棍模型的国际通用配色方案） */
  color: string;
  /** 范德华半径（Å）——用于判断原子间是否"碰到" */
  vdw: number;
  /** 共价半径（Å）——用于绘制化学键 */
  covalent: number;
  /** 原子序数 */
  Z: number;
};

/**
 * 数据来源：Cordero et al., Dalton Trans., 2008, 2832-2838（修订版 CPK 配色
 * 与共价半径）以及 Alvarez, Dalton Trans., 2013, 42, 8617-8636（范德华半径）。
 * 单位统一为 Å。
 */
export const ELEMENTS: Record<ElementSymbol, ElementData> = {
  H:  { symbol: 'H',  name: '氢', pinyin: 'qīng',   color: '#F5F7FA', vdw: 1.20, covalent: 0.31, Z: 1 },
  He: { symbol: 'He', name: '氦', pinyin: 'hài',   color: '#D9FFFF', vdw: 1.43, covalent: 0.28, Z: 2 },
  Li: { symbol: 'Li', name: '锂', pinyin: 'lǐ',    color: '#CC80FF', vdw: 2.12, covalent: 1.28, Z: 3 },
  Be: { symbol: 'Be', name: '铍', pinyin: 'pí',    color: '#C2FF00', vdw: 1.98, covalent: 0.96, Z: 4 },
  B:  { symbol: 'B',  name: '硼', pinyin: 'péng',  color: '#FFB5B5', vdw: 1.91, covalent: 0.84, Z: 5 },
  C:  { symbol: 'C',  name: '碳', pinyin: 'tàn',   color: '#909090', vdw: 1.77, covalent: 0.76, Z: 6 },
  N:  { symbol: 'N',  name: '氮', pinyin: 'dàn',   color: '#3050F8', vdw: 1.66, covalent: 0.71, Z: 7 },
  O:  { symbol: 'O',  name: '氧', pinyin: 'yǎng',  color: '#FF0D0D', vdw: 1.50, covalent: 0.66, Z: 8 },
  F:  { symbol: 'F',  name: '氟', pinyin: 'fú',    color: '#90E050', vdw: 1.46, covalent: 0.57, Z: 9 },
  Ne: { symbol: 'Ne', name: '氖', pinyin: 'nǎi',   color: '#B3E3F5', vdw: 1.58, covalent: 0.58, Z: 10 },
  Na: { symbol: 'Na', name: '钠', pinyin: 'nà',    color: '#AB5CF2', vdw: 2.27, covalent: 1.66, Z: 11 },
  Mg: { symbol: 'Mg', name: '镁', pinyin: 'měi',   color: '#8AFF00', vdw: 1.73, covalent: 1.41, Z: 12 },
  Al: { symbol: 'Al', name: '铝', pinyin: 'lǚ',    color: '#BFA6A6', vdw: 1.84, covalent: 1.21, Z: 13 },
  Si: { symbol: 'Si', name: '硅', pinyin: 'guī',   color: '#F0C8A0', vdw: 2.10, covalent: 1.11, Z: 14 },
  P:  { symbol: 'P',  name: '磷', pinyin: 'lín',   color: '#FF8000', vdw: 1.80, covalent: 1.07, Z: 15 },
  S:  { symbol: 'S',  name: '硫', pinyin: 'liú',   color: '#FFFF30', vdw: 1.80, covalent: 1.05, Z: 16 },
  Cl: { symbol: 'Cl', name: '氯', pinyin: 'lǜ',    color: '#1FF01F', vdw: 1.75, covalent: 1.02, Z: 17 },
  Ar: { symbol: 'Ar', name: '氩', pinyin: 'yà',    color: '#80D1E3', vdw: 1.88, covalent: 1.06, Z: 18 },
  K:  { symbol: 'K',  name: '钾', pinyin: 'jiǎ',   color: '#8F40D4', vdw: 2.75, covalent: 2.03, Z: 19 },
  Ca: { symbol: 'Ca', name: '钙', pinyin: 'gài',   color: '#3DFF00', vdw: 2.31, covalent: 1.76, Z: 20 },
  Fe: { symbol: 'Fe', name: '铁', pinyin: 'tiě',   color: '#E06633', vdw: 2.04, covalent: 1.32, Z: 26 },
  Cu: { symbol: 'Cu', name: '铜', pinyin: 'tóng',  color: '#C88033', vdw: 1.96, covalent: 1.32, Z: 29 },
  Zn: { symbol: 'Zn', name: '锌', pinyin: 'xīn',   color: '#7D80B0', vdw: 2.01, covalent: 1.22, Z: 30 },
  Br: { symbol: 'Br', name: '溴', pinyin: 'xiù',   color: '#A62929', vdw: 1.85, covalent: 1.20, Z: 35 },
  I:  { symbol: 'I',  name: '碘', pinyin: 'diǎn',  color: '#940094', vdw: 1.98, covalent: 1.39, Z: 53 },
};

// ─────────────────────── 相机 ───────────────────────

export type Camera = {
  /** 相机位置（Å） */
  pos: Vec3;
  /** 注视点（Å） */
  target: Vec3;
  /** 视场角（度） */
  fov: number;
  /** 输出画布宽高（px） */
  width: number;
  height: number;
};

export function defaultCamera(width: number, height: number, dist = 12): Camera {
  return {
    pos: v3(dist * 0.55, dist * 0.35, dist * 0.85),
    target: v3(0, 0, 0),
    fov: 38,
    width,
    height,
  };
}

/**
 * 相机环绕。
 * 关键：必须显式传入 target —— 相机位置围绕 target 计算，
 * 若省略则用cam.target，而调用方往往是想改target 的，
 * 两者不一致会导致「看A拍到 B」。
 */
export function cameraOrbit(
  cam: Camera,
  yaw: number,
  pitch: number,
  dist: number,
  target?: Vec3,
): Camera {
  const tgt = target ?? cam.target;
  return {
    ...cam,
    target: tgt,
    pos: v3(
      tgt.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      tgt.y + Math.sin(pitch) * dist,
      tgt.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    ),
  };
}

// ─────────────────────── 原子 ───────────────────────

export type Atom = {
  id: string;
  element: ElementSymbol;
  /** 原子核位置（Å，分子局部坐标系） */
  pos: Vec3;
  /** 标签渲染权重：0=不画标签, 1=画, 2=重点标注 */
  label?: number;
  /** 高亮（用于强调反应中心） */
  highlight?: number;
};

export type BondOrder = 1 | 1.5 | 2 | 3;

export type Bond = {
  a: string;
  b: string;
  order: BondOrder;
};

export type Molecule = {
  id: string;
  atoms: Atom[];
  bonds: Bond[];
  /** 分子名 */
  label?: string;
  /** 分子式，如 H₂O */
  formula?: string;
};

// ─────────────────────── 投影 ───────────────────────

export type Projected = {
  x: number;       // 屏幕 x（px）
  y: number;       // 屏幕 y（px）
  scale: number;   // 每 Å 对应多少 px
  depth: number;   // 相机空间深度（Å），越大越远
  z: number;       // 原始世界 z，用于深度排序
  world: Vec3;
};

export function makeView(cam: Camera) {
  const fwd = normalize(sub(cam.target, cam.pos));
  const right = normalize(cross(fwd, v3(0, 1, 0)));
  const up = cross(right, fwd);
  const focal = (cam.height / 2) / Math.tan(((cam.fov * Math.PI) / 180) / 2);
  const cx = cam.width / 2;
  const cy = cam.height / 2;
  return { fwd, right, up, focal, cx, cy };
}

export function project(p: Vec3, cam: Camera, worldOffset?: Vec3): Projected {
  const { fwd, right, up, focal, cx, cy } = makeView(cam);
  const w = worldOffset ? add(p, worldOffset) : p;
  const d = sub(w, cam.pos);
  const depth = dot(d, fwd);
  // 相机背后的点不应被放大渲染。钳位到 0.15 会把 behind-camera 的点
  // 放大到荒谬的尺寸（实测会变成满屏巨球），故这里保持 depth 原值，
  // 由调用方用 depth <= near 做剔除。
  const safe = Math.abs(depth) < 0.15 ? 0.15 * Math.sign(depth || 1) : depth;
  return {
    x: cx + (dot(d, right) / safe) * focal,
    y: cy - (dot(d, up) / safe) * focal,
    scale: focal / safe,
    depth,
    z: w.z,
    world: w,
  };
}

// ─────────────────────── 光照 ───────────────────────

/** 兰伯特 + Blinn-Phong 光照模型，返回 0~1.6 的亮度系数 */
export function lighting(
  normal: Vec3,
  viewDir: Vec3,
  lightDir: Vec3,
): { diffuse: number; specular: number } {
  const n = normalize(normal);
  const l = normalize(lightDir);
  const v = normalize(viewDir);
  const ndotl = Math.max(dot(n, l), 0);

  // 环境光：不是全黑，给一点冷色底光，避免暗部死黑
  const ambient = 0.30;
  const diffuse = clamp(ambient + ndotl * 0.85, 0, 1.35);

  // Blinn-Phong：半程向量
  const h = normalize(add(l, v));
  const ndoth = Math.max(dot(n, h), 0);
  const shininess = 42;
  const specular = Math.pow(ndoth, shininess) * (0.55 + ndotl * 0.45);

  return { diffuse, specular };
}

/** 主光源方向（世界坐标）—— 左上前方 */
export const KEY_LIGHT = normalize(v3(-0.55, 0.72, 0.42));
/** 补光（背面轮廓光，色调偏青，制造通透感） */
export const RIM_LIGHT = normalize(v3(0.68, -0.20, -0.62));
/** 补光（右侧暖色） */
export const FILL_LIGHT = normalize(v3(0.75, 0.25, 0.35));

// ─────────────────────── 颜色工具 ───────────────────────

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const s = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}

export function shade(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = clamp(factor, 0, 2);
  const cl = (v: number) => Math.round(clamp(v * f, 0, 255));
  return `rgb(${cl(r)},${cl(g)},${cl(b)})`;
}

export function mixColor(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return `rgb(${Math.round(lerp(r1, r2, t))},${Math.round(lerp(g1, g2, t))},${Math.round(
    lerp(b1, b2, t),
  )})`;
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}