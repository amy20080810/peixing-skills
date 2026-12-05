/**
 * storyboard.ts — 45秒分镜脚本
 *
 * 时间轴（30 fps，共 1350 帧）
 * 这是本视频的叙事骨架。每一幕只讲一件事，字幕与分子动作严格同步。
 */

export const FPS = 30;
export const DURATION_SEC = 45;
export const TOTAL_FRAMES = FPS * DURATION_SEC;

export type Act = {
  id: string;
  /** 起始帧（含） */
  from: number;
  /** 结束帧（含） */
  to: number;
  /** 幕标题（主标题） */
  title: string;
  /** 副标题/说明 */
  caption?: string;
  /** 屏幕右下角的小标签（如化学术语） */
  tag?: string;
};

export const ACTS: Act[] = [
  {
    id: 'hook',
    from: 0,
    to: 105,
    title: '酸碱中和',
    caption: '看不见的反应，如何证明它发生了？',
    tag: '中和反应',
  },
  {
    id: 'before',
    from: 106,
    to: 330,
    title: '反应前',
    caption: '盐酸提供 H⁺，氢氧化钠提供 OH⁻',
    tag: '强电解质·完全电离',
  },
  {
    id: 'approach',
    from: 331,
    to: 585,
    title: 'H⁺ 与 OH⁻ 相遇',
    caption: '正负电荷相互吸引，离子开始靠拢',
    tag: '静电吸引',
  },
  {
    id: 'combine',
    from: 586,
    to: 810,
    title: '生成水分子',
    caption: 'H⁺ 接到 OH⁻ 上，形成 O–H 键',
    tag: '成键',
  },
  {
    id: 'spectator',
    from: 811,
    to: 1005,
    title: '旁观离子',
    caption: 'Na⁺ 和 Cl⁻ 全程未参与反应',
    tag: 'Spectator ions',
  },
  {
    id: 'result',
    from: 1006,
    to: 1230,
    title: '反应后',
    caption: '溶液中只剩 Na⁺、Cl⁻ 和水',
    tag: '净离子方程式',
  },
  {
    id: 'summary',
    from: 1231,
    to: 1349,
    title: 'H⁺(aq) + OH⁻(aq) → H₂O(l)',
    caption: '强酸强碱中和的本质，就是 H⁺ 与 OH⁻ 结合成水',
    tag: 'ΔH = −57.3 kJ/mol',
  },
];

export function actAt(frame: number): Act {
  for (const a of ACTS) {
    if (frame >= a.from && frame <= a.to) return a;
  }
  return ACTS[ACTS.length - 1];
}

/** 某一幕内的归一化进度 0~1（带幕间淡入淡出缓冲） */
export function actProgress(frame: number): number {
  const a = actAt(frame);
  const span = a.to - a.from;
  if (span <= 0) return 1;
  return (frame - a.from) / span;
}

/** 全片进度 */
export const globalProgress = (frame: number): number => frame / (TOTAL_FRAMES - 1);

// ── 关键时间点（帧号），供分子动画对齐 ────────────────────
export const KEY_FRAMES = {
  /** 分子开始溶解 */
  dissolveStart: 106,
  /** 离子完全分散 */
  ionizeDone: 300,
  /** 两束离子流开始相向运动 */
  approachStart: 331,
  /** 质子转移开始 */
  transferStart: 640,
  /** 新O–H 键完全成键 */
  bondFormed: 780,
  /** 相机切到旁观离子视角 */
  spectatorStart: 811,
  /** 展示反应后全景 */
  resultStart: 1006,
} as const;