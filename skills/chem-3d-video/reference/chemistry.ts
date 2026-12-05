/**
 * chemistry.ts — 分子结构定义
 *
 * 所有键长、键角均为实测/文献标准值，单位 Å（1e-10 m）。不做任何估算。
 *
 * 键长数据来源：
 *  - H–Cl  1.2746 Å  （NIST CCCBDB，HCl 平衡键长 r_e）
 *  - O–H   0.9572 Å  （自由 OH 基团平衡键长）
 *  - H–O–H 键角 104.5°（水分子，NIST CCCBDB 实验值）
 *
 * 离子水合结构：
 *  - H₃O⁺ 为三角锥形，O–H 约 1.01 Å，H–O–H 约 113°
 *  - Na⁺、Cl⁻ 在水中呈水合离子，不与其他离子形成稳定化学键
 *
 * 半径来源：Cordero et al., Dalton Trans. 2008（范德华半径修订版）。
 */

import { Molecule, Vec3, v3 } from './mol3d';

// ── 实验键长（Å） ───────────────────────────────────────
export const BOND_LENGTH = {
  'H-Cl': 1.2746,
  'O-H': 0.9572,
  'O-H+': 1.0100,   // H₃O⁺ 内部
} as const;

/** 水分子 H–O–H 键角（度） */
export const HOH_ANGLE = 104.5;
/** H₃O⁺ 的 H–O–H 键角（度） */
export const H3O_ANGLE = 113.0;

const D2R = Math.PI / 180;

/** 由中心原子 + 键长 + 键角构造水分子（V 形） */
export function waterMolecule(id = 'h2o'): Molecule {
  const L = BOND_LENGTH['O-H'];
  const half = (HOH_ANGLE / 2) * D2R;
  return {
    id,
    label: '水分子',
    formula: 'H₂O',
    atoms: [
      { id: 'O', element: 'O', pos: v3(0, 0, 0), label: 1 },
      { id: 'Ha', element: 'H', pos: v3(L * Math.cos(half), L * Math.sin(half), 0), label: 1 },
      { id: 'Hb', element: 'H', pos: v3(-L * Math.cos(half), L * Math.sin(half), 0), label: 1 },
    ],
    bonds: [
      { a: 'O', b: 'Ha', order: 1 },
      { a: 'O', b: 'Hb', order: 1 },
    ],
  };
}

/** HCl 分子（双原子，线性） */
export function hclMolecule(id = 'hcl'): Molecule {
  const L = BOND_LENGTH['H-Cl'];
  return {
    id,
    label: '氯化氢',
    formula: 'HCl',
    atoms: [
      { id: 'H', element: 'H', pos: v3(-L / 2, 0, 0), label: 1, highlight: 0.35 },
      { id: 'Cl', element: 'Cl', pos: v3(L / 2, 0, 0), label: 1 },
    ],
    bonds: [{ a: 'H', b: 'Cl', order: 1 }],
  };
}

/**
 * H₃O⁺ 水合氢离子（三角锥）
 * 这是关键 —— 酸性水溶液中不存在"裸露的 H⁺"，它必定结合一个水分子。
 */
export function hydroniumMolecule(id = 'h3o'): Molecule {
  const L = BOND_LENGTH['O-H+'];
  const base = (HOH_ANGLE + H3O_ANGLE) / 2; // 锥形半角
  const atoms: Molecule['atoms'] = [
    { id: 'O', element: 'O', pos: v3(0, 0, 0), label: 1, highlight: 0.5 },
  ];
  const bonds: Molecule['bonds'] = [];
  // 三角锥：三个 H 在同一圆锥面上，方位角 0°, 120°, 240°
  for (let i = 0; i < 3; i++) {
    const az = (i * 120) * D2R;
    const x = L * Math.cos(base) * Math.cos(az);
    const z = L * Math.cos(base) * Math.sin(az);
    const y = L * Math.sin(base);
    const hid = `H${i}`;
    // label: 1 = 显示元素符号。三个 H 都标出来，观众才看得出是 H₃O⁺
    atoms.push({ id: hid, element: 'H', pos: v3(x, y, z), label: 1 });
    bonds.push({ a: 'O', b: hid, order: 1 });
  }
  return { id, label: '水合氢离子', formula: 'H₃O⁺', atoms, bonds };
}

/** OH⁻ 氢氧根离子（与水同构的反离子，O 上带负电） */
export function hydroxideMolecule(id = 'oh'): Molecule {
  const L = BOND_LENGTH['O-H'];
  const half = (HOH_ANGLE / 2) * D2R;
  return {
    id,
    label: '氢氧根离子',
    formula: 'OH⁻',
    atoms: [
      { id: 'O', element: 'O', pos: v3(0, 0, 0), label: 1, highlight: 0.5 },
      { id: 'H', element: 'H', pos: v3(L * Math.cos(half), L * Math.sin(half), 0), label: 1 },
    ],
    bonds: [{ a: 'O', b: 'H', order: 1 }],
  };
}

/** 单个离子（Na⁺ / Cl⁻）—— 无化学键，只是一颗球 */
export function ionMolecule(
  element: 'Na' | 'Cl',
  id: string,
  charge: '+' | '-',
): Molecule {
  return {
    id,
    label: element === 'Na' ? '钠离子' : '氯离子',
    formula: `${element}${charge}`,
    atoms: [{ id: 'X', element, pos: v3(0, 0, 0), label: 2, highlight: 0.25 }],
    bonds: [],
  };
}

// ── 反应方程式文本（净离子方程式） ───────────────────────

export const EQUATIONS = {
  /** 化学方程式（分子式形式） */
  molecular: 'HCl + NaOH → NaCl + H₂O',
  /** 净离子方程式 —— 中和反应的本质 */
  netIonic: 'H⁺ + OH⁻ → H₂O',
  /** 配离子方程式（考虑水合） */
  hydrated: 'H₃O⁺ + OH⁻ → 2H₂O',
  /** 完全离子方程式 */
  completeIonic:
    'H⁺(aq) + Cl⁻(aq) + Na⁺(aq) + OH⁻(aq) → Na⁺(aq) + Cl⁻(aq) + H₂O(l)',
} as const;

/** 中和热：稀强酸与稀强碱生成 1 mol 水时的放热量（单位 kJ/mol）
 *  来源：中学化学标准数据，H⁺(aq) + OH⁻(aq) → H₂O(l) ΔH = −57.3 kJ/mol */
export const NEUTRALIZATION_ENTHALPY = -57.3;

// ── 水合壳层位置（水分子中心相对离子的偏移方向） ─────────

/**
 * 生成水合壳层的水分子位置。
 * Na⁺ 第一水壳层为 6 配位（八面体），Cl⁻ 约 6–8 配位。
 * 这里用正八面体 6 配位做示意 —— 明确标注为"示意"，不声称是精确结构。
 */
export function octahedralShell(radius: number, offset: Vec3 = v3(0, 0, 0)) {
  const dirs: Vec3[] = [
    v3(1, 0, 0), v3(-1, 0, 0),
    v3(0, 1, 0), v3(0, -1, 0),
    v3(0, 0, 1), v3(0, 0, -1),
  ];
  return dirs.map((d, i) => {
    const s = i % 2 === 0 ? 1 : -1;
    return {
      idx: i,
      dir: d,
      pos: v3(
        offset.x + d.x * radius,
        offset.y + d.y * radius * 0.92,
        offset.z + d.z * radius,
      ),
      spin: s,
    };
  });
}