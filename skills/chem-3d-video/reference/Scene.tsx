/**
 * Scene.tsx — 主场景组件
 *
 * 把渲染器 + 分镜 + 化学数据组装成 Remotion Composition。
 * 使用 Canvas 2D，配合 useCurrentFrame() 逐帧确定性渲染。
 */

import React, { useMemo, useRef, useEffect } from 'react';
import { useCurrentFrame, useVideoConfig, interpolate, AbsoluteFill } from 'remotion';
import {
  Camera,
  Vec3,
  add,
  brownianV,
  cameraOrbit,
  defaultCamera,
  easeIn,
  easeInOut,
  easeOut,
  hash,
  lerp,
  lerpV,
  mul,
  normalize,
  v3,
  withAlpha,
} from './mol3d';
import { drawBubble, drawWorldLabel, renderMolecule } from './renderer';
import {
  BOND_LENGTH,
  EQUATIONS,
  NEUTRALIZATION_ENTHALPY,
  hclMolecule,
  hydroniumMolecule,
  hydroxideMolecule,
  ionMolecule,
  octahedralShell,
  waterMolecule,
} from './chemistry';
import { ACTS, KEY_FRAMES, actAt, actProgress, globalProgress } from './storyboard';

// ════════════════════════════════════════════════════════════
// 动画状态：把 frame 映射成整个分子系统的时空状态
// ════════════════════════════════════════════════════════════

type IonState = {
  /** H₃O⁺ 中心位置 */
  hydronium: Vec3;
  /** OH⁻ 中心位置 */
  hydroxide: Vec3;
  /** Na⁺ */
  sodium: Vec3;
  /** Cl⁻ */
  chloride: Vec3;
  /** 质子转移进度 0~1 */
  transfer: number;
  /** 相机 */
  cam: Camera;
  /** 分子自转角 */
  rotH3O: Vec3;
  rotOH: Vec3;
};

/** 计算第 frame 帧的整个系统状态（纯函数，逐帧可复现） */
function computeState(frame: number, W: number, H: number): IonState {
  const f = frame;
  const t = f / 30;

  // ── 相机：先定注视点，再围绕注视点摆位 ───────────
  // 注意顺序很重要：cameraOrbit 必须拿到已经算好的 target，
  // 否则会出现「相机绕原点转、却看向别处」的主体偏移（已实测踩过）。
  // 距离参考：focal = (H/2)/tan(fov/2) ≈ 1568 px（1080p, fov38°）。
  // 要让水分子（约 2 Å 宽）占画面约 120px → scale≈60 px/Å → dist ≈ 26 Å。
  let cam = defaultCamera(W, H, 26);
  let target = v3(0, 0, 0);
  let yaw = 0.0;
  let pitch = 0.28;
  let dist = 30;

  if (f < 106) {
    // 幕1：缓慢环绕，展示整个反应体系
    target = v3(0, 0, 0);
    yaw = -0.42 + t * 0.13;
    pitch = 0.32;
    dist = 34;
  } else if (f < 331) {
    // 幕2：推近到反应物一侧（HCl 在上、NaOH 在下）
    const k = interpolate(f, [106, 210], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(lerp(0, 0, k), lerp(0, 0.1, k), 0);
    yaw = lerp(-0.42 + 1.65 * 0.13, 0.06, k);
    pitch = lerp(0.32, 0.16, k);
    dist = lerp(34, 25, k);
  } else if (f < 586) {
    // 幕3：跟随离子对向运动
    const k = interpolate(f, [331, 585], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(0, lerp(0.1, 0.2, k), 0);
    yaw = lerp(0.06, 0.0, k);
    pitch = lerp(0.16, 0.13, k);
    dist = lerp(25, 19.5, k);
  } else if (f < 811) {
    // 幕4：锁定成键位置，适度推近
    const k = interpolate(f, [586, 700], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(0, 0.30, 0);
    yaw = lerp(0.0, -0.14, k);
    pitch = lerp(0.13, 0.10, k);
    dist = lerp(19.5, 21, k);
  } else if (f < 1006) {
    // 幕5：摇向旁观离子（Na⁺ 在左上、Cl⁻ 在右下）
    const k = interpolate(f, [811, 930], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(0, lerp(0.12, -0.1, k), 0);
    yaw = lerp(-0.18, 0.34, k);
    pitch = lerp(0.10, 0.20, k);
    dist = lerp(16, 22, k);
  } else if (f < 1231) {
    // 幕6：拉远看全景
    const k = interpolate(f, [1006, 1130], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(0, 0, 0);
    yaw = lerp(0.34, -0.55, k);
    pitch = lerp(0.20, 0.30, k);
    dist = lerp(22, 32, k);
  } else {
    // 幕7：定格居中，微微自转
    const k = interpolate(f, [1231, 1290], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    target = v3(0, 0, 0);
    yaw = lerp(-0.55, -0.18, k);
    pitch = lerp(0.30, 0.20, k);
    dist = lerp(32, 28, k);
  }
  cam = cameraOrbit(cam, yaw, pitch, dist, target);
  cam = { ...cam, target };

  // ── 质子转移进度 ─────────────────────────────────
  // 幕4（586–810帧）内完成转移，其中 640–780 是核心成键区间
  const transfer = interpolate(f, [KEY_FRAMES.transferStart, KEY_FRAMES.bondFormed], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const tEase = easeInOut(transfer);

  // ── 分子位置 ─────────────────────────────────────
  // 幕1-2：分子整体摆放，静止 + 轻微漂浮
  // 幕3：H₃O⁺ 从左向右，OH⁻ 从右向左
  // 幕4：两者在原点相遇，质子转移到 OH⁻ 上
  const jitter = 0.10; // 热运动幅度（Å）
  /** 成键接触距离：O···O 约 2.05 Å（H₃O⁺ 的 O 与 OH⁻ 的 O 接近到可成键的间距） */
  const CONTACT = 2.05;

  // H₃O⁺ 轨迹
  let h3: Vec3;
  // OH⁻ 轨迹
  let oh: Vec3;

  if (f < KEY_FRAMES.approachStart) {
    // 幕1-2：H₃O⁺ 在左，OH⁻ 在右，基本不动（间距收窄，保证在画面内）
    h3 = v3(-3.4, 0.25, 0);
    oh = v3(3.4, -0.15, 0.3);
  } else {
    // 幕3-4：相向运动
    const k = easeInOut(
      interpolate(f, [KEY_FRAMES.approachStart, KEY_FRAMES.transferStart], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }),
    );
    h3 = v3(lerp(-3.4, -CONTACT, k), lerp(0.25, 0.14, k), lerp(0, 0, k));
    oh = v3(lerp(3.4, CONTACT, k), lerp(-0.15, -0.14, k), lerp(0.3, 0, k));
  }

  // 幕5-7：分子已生成，缓慢漂移
  if (f >= KEY_FRAMES.bondFormed) {
    const k = interpolate(f, [KEY_FRAMES.bondFormed, 1350], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    h3 = v3(lerp(-CONTACT, -0.55, k), lerp(0.14, 0.45, k), 0);
    oh = v3(lerp(CONTACT, 0.55, k), lerp(-0.14, -0.38, k), 0);
  }

  // 叠加热运动（布朗），幅度随幕推进衰减（成键后更"稳"）
  const thermAmp = lerp(jitter, jitter * 0.35, transfer);
  h3 = add(h3, mul(brownianV(t, 3, thermAmp), 1));
  oh = add(oh, mul(brownianV(t, 11, thermAmp), 1));

  // ── 旁观离子 ─────────────────────────────────────
  // 位置经过实测校准，保证在 dist≈22 Å / fov38° 的取景框内（约 ±3.6 Å）。
  // Na⁺ 左上、Cl⁻ 右下 —— 斜对角线构图，避免和成键主线抢视觉重心。
  const sodium = v3(
    -1.95 + brownianV(t, 21, 0.20).x + Math.sin(t * 0.4) * 0.22,
    1.85 + brownianV(t, 21, 0.20).y,
    -1.0 + brownianV(t, 21, 0.20).z,
  );
  const chloride = v3(
    2.05 + brownianV(t, 31, 0.20).x,
    -1.95 + brownianV(t, 31, 0.20).y,
    0.9 + brownianV(t, 31, 0.20).z,
  );

  // ── 自转 ─────────────────────────────────────────
  const rotH3O = v3(t * 0.32, t * 0.44, t * 0.13);
  const rotOH = v3(-t * 0.28, t * 0.51, t * 0.19);

  return { hydronium: h3, hydroxide: oh, sodium, chloride, transfer: tEase, cam, rotH3O, rotOH };
}

// ════════════════════════════════════════════════════════════
// 背景
// ════════════════════════════════════════════════════════════

function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, frame: number, actIdx: number) {
  // 深色渐变底 —— 科学可视化常用的深空蓝，衬托分子
  const g = ctx.createLinearGradient(0, 0, W * 0.35, H);
  g.addColorStop(0, '#080E1C');
  g.addColorStop(0.45, '#0C1428');
  g.addColorStop(1, '#060A14');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 中心径向辉光，缓慢呼吸，颜色随幕次变化
  const hueShift = actIdx * 8;
  const breathe = 0.5 + 0.5 * Math.sin(frame / 42);
  const cxp = W * 0.5;
  const cyp = H * 0.47;
  const rg = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, W * 0.58);
  rg.addColorStop(0, `hsla(${205 + hueShift}, 70%, ${52 + breathe * 5}%, 0.16)`);
  rg.addColorStop(0.45, `hsla(${198 + hueShift}, 65%, 40%, 0.06)`);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);

  // 极轻的网格（科技感，不抢主体）
  ctx.save();
  ctx.globalAlpha = 0.030;
  ctx.strokeStyle = '#5FA8D8';
  ctx.lineWidth = 1;
  const gs = 64;
  for (let x = 0; x <= W; x += gs) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += gs) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // 漂浮尘埃粒子 —— 增加"在溶液中"的沉浸感
  const N = 46;
  for (let i = 0; i < N; i++) {
    const seed = i * 7.31;
    const bx = (hash(seed) * 1.25 - 0.12) * W;
    const by = (hash(seed + 41) * 1.2 - 0.1) * H;
    const drift = Math.sin(frame / (55 + hash(seed + 7) * 60) + hash(seed) * 9);
    const x = bx + drift * 22;
    const y = by + Math.cos(frame / (70 + hash(seed + 3) * 50) + hash(seed + 2) * 7) * 18;
    const r = 0.7 + hash(seed + 13) * 1.9;
    ctx.globalAlpha = 0.05 + hash(seed + 55) * 0.13;
    ctx.fillStyle = hash(seed + 91) > 0.72 ? '#7FD4FF' : '#C9E6FF';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ════════════════════════════════════════════════════════════
// 叠加层：辉光、能量波纹、热雾（放热可视化）
// ════════════════════════════════════════════════════════════

function drawReactionGlow(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  state: IonState,
  frame: number,
) {
  const mid = v3(0, 0, 0);
  const p = mid;
  // 简单投影到屏幕
  const { proj } = (globalThis as any).__m3dproj || {};
  void proj;

  // 用 renderer 的相机直接算
  const cam = state.cam;
  const cxf = W / 2;
  const cyf = H / 2;
  const fwd = normalize({
    x: cam.target.x - cam.pos.x,
    y: cam.target.y - cam.pos.y,
    z: cam.target.z - cam.pos.z,
  });
  const rightLen = Math.hypot(fwd.y * -fwd.z + -fwd.z * fwd.y, 1);
  void rightLen;

  // 简化：直接用中心的屏幕位置 + 光晕强度
  const glowStrength = Math.pow(state.transfer, 1.6);
  if (glowStrength < 0.01) return;

  const r = 300 * glowStrength;
  const g = ctx.createRadialGradient(cxf, cyf, 0, cxf, cyf, r);
  g.addColorStop(0, `rgba(190, 240, 255, ${0.55 * glowStrength})`);
  g.addColorStop(0.28, `rgba(120, 210, 255, ${0.30 * glowStrength})`);
  g.addColorStop(0.62, `rgba(70, 150, 255, ${0.12 * glowStrength})`);
  g.addColorStop(1, 'rgba(40, 90, 200, 0)');
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cxf, cyf, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 成键瞬间的能量冲击波 */
function drawShockwave(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  state: IonState,
  frame: number,
) {
  const since = frame - KEY_FRAMES.transferStart;
  if (since < 0 || since > 78) return;
  const k = since / 78;
  const cxf = W / 2;
  const cyf = H * 0.47;
  const rings = 3;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < rings; i++) {
    const kk = k - i * 0.13;
    if (kk <= 0 || kk > 1) continue;
    const r = 60 + easeOut(kk) * 760;
    const a = (1 - kk) * 0.45;
    ctx.strokeStyle = `rgba(175, 235, 255, ${a})`;
    ctx.lineWidth = 6 * (1 - kk) + 1;
    ctx.beginPath();
    ctx.arc(cxf, cyf, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** 放热的可视化：向上升腾的热粒子（中和反应是放热的） */
function drawHeatHaze(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  frame: number,
  reactionDone: number,
) {
  if (reactionDone < 0.02) return;
  const N = 26;
  for (let i = 0; i < N; i++) {
    const seed = i * 3.77;
    const life = (frame * 0.012 + hash(seed)) % 1;
    const rise = life;
    const x = W * (0.5 + (hash(seed + 5) - 0.5) * 0.34) + Math.sin(rise * 8 + seed) * 26;
    const y = H * 0.46 - rise * H * 0.36;
    const a = Math.sin(life * Math.PI) * 0.30 * reactionDone;
    if (a <= 0.004) continue;
    const r = 12 + rise * 40;
    drawBubble(ctx, x, y, r, a * 0.5, '#FFC98A');
  }
}

// ════════════════════════════════════════════════════════════
// HUD：标题、字幕、方程式、图例
// ════════════════════════════════════════════════════════════

function drawHUD(ctx: CanvasRenderingContext2D, W: number, H: number, frame: number) {
  const act = actAt(frame);
  const idx = ACTS.findIndex((a) => a.id === act.id);
  const p = actProgress(frame);
  const g = globalProgress(frame);

  const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans SC","Segoe UI",system-ui,sans-serif';
  const MONO = '"SF Mono","Cascadia Code","Consolas","Menlo",monospace';

  // ── 左上：标题区 ────────────────────────────────
  // 幕切换时淡入淡出
  const fadeIn = interpolate(frame, [act.from, act.from + 11], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [act.to - 8, act.to], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const titleAlpha = Math.min(fadeIn, fadeOut);
  const slideY = lerp(16, 0, easeOut(fadeIn));

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  // 标题左侧竖线（青色，强调当前幕）
  const tx = 78;
  const ty = 104 + slideY;
  ctx.globalAlpha = titleAlpha;
  const lg = ctx.createLinearGradient(tx, ty - 26, tx, ty + 30);
  lg.addColorStop(0, '#4FD1FF');
  lg.addColorStop(1, 'rgba(79, 209, 255, 0)');
  ctx.fillStyle = lg;
  ctx.fillRect(tx, ty - 26, 4, 56);

  // 幕序号
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = 'rgba(120, 200, 240, 0.75)';
  ctx.fillText(`0${idx + 1}`, tx + 20, ty - 20);

  // 主标题
  ctx.font = `800 46px ${FONT}`;
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4, 10, 20, 0.7)';
  ctx.strokeText(act.title, tx + 20, ty + 12);
  ctx.fillStyle = '#F2F8FF';
  ctx.fillText(act.title, tx + 20, ty + 12);

  // 副标题
  if (act.caption) {
    ctx.font = `500 24px ${FONT}`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(4, 10, 20, 0.7)';
    ctx.strokeText(act.caption, tx + 22, ty + 52);
    ctx.fillStyle = 'rgba(196, 222, 245, 0.92)';
    ctx.fillText(act.caption, tx + 22, ty + 52);
  }

  // 标签（右上）
  if (act.tag) {
    ctx.textAlign = 'right';
    const tw = ctx.measureText(act.tag).width;
    ctx.font = `600 19px ${FONT}`;
    const bw = ctx.measureText(act.tag).width + 34;
    const bx = W - 78 - bw;
    const by = 84;
    ctx.globalAlpha = titleAlpha;
    // 胶囊背景
    ctx.fillStyle = 'rgba(30, 120, 175, 0.22)';
    ctx.strokeStyle = 'rgba(90, 200, 245, 0.55)';
    ctx.lineWidth = 1.4;
    const rr = 17;
    ctx.beginPath();
    ctx.moveTo(bx + rr, by);
    ctx.lineTo(bx + bw - rr, by);
    ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + rr);
    ctx.lineTo(bx + bw, by + rr * 2);
    ctx.quadraticCurveTo(bx + bw, by + rr * 2, bx + bw - rr, by + rr * 2);
    ctx.lineTo(bx + rr, by + rr * 2);
    ctx.quadraticCurveTo(bx, by + rr * 2, bx, by + rr);
    ctx.lineTo(bx, by + rr);
    ctx.quadraticCurveTo(bx, by, bx + rr, by);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#9FE3FF';
    ctx.textAlign = 'center';
    ctx.fillText(act.tag, bx + bw / 2, by + rr);
    void tw;
  }
  ctx.restore();

  // ── 底部方程式条 ────────────────────────────────
  ctx.save();
  ctx.textBaseline = 'middle';

  // 幕2-6：显示净离子方程式的逐步构建
  let eq = '';
  let eqAlpha = 0;
  if (frame >= 106 && frame < 1006) {
    const k = interpolate(frame, [120, 200], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    if (frame < 586) {
      eq = `H⁺(aq) + OH⁻(aq)`;
      eqAlpha = k * 0.9;
    } else if (frame < 811) {
      eq = `H⁺(aq) + OH⁻(aq) → H₂O(l)`;
      eqAlpha = k * 0.95;
    } else {
      eq = `净离子：H⁺ + OH⁻ → H₂O`;
      eqAlpha = k * 0.9;
    }
  } else if (frame >= 1006) {
    const k = interpolate(frame, [1020, 1080], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    if (frame < 1231) {
      eq = EQUATIONS.netIonic;
      eqAlpha = k;
    } else {
      eq = EQUATIONS.netIonic;
      eqAlpha = k;
    }
  }

  if (eq && eqAlpha > 0.01) {
    const isFinal = frame >= 1231;
    ctx.font = isFinal ? `700 40px ${MONO}` : `600 32px ${MONO}`;
    const ew = ctx.measureText(eq).width;
    const bh = isFinal ? 76 : 62;
    const bx = (W - ew) / 2 - 34;
    const by = H - 148 - bh;

    ctx.globalAlpha = eqAlpha;
    // 背板
    const bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, 'rgba(16, 34, 58, 0.82)');
    bg.addColorStop(1, 'rgba(10, 20, 38, 0.72)');
    ctx.fillStyle = bg;
    ctx.strokeStyle = isFinal ? 'rgba(110, 220, 255, 0.75)' : 'rgba(80, 170, 220, 0.35)';
    ctx.lineWidth = isFinal ? 2 : 1.2;
    const r2 = 12;
    ctx.beginPath();
    ctx.moveTo(bx + r2, by);
    ctx.lineTo(bx + ew + 68 - r2, by);
    ctx.quadraticCurveTo(bx + ew + 68, by, bx + ew + 68, by + r2);
    ctx.lineTo(bx + ew + 68, by + bh - r2);
    ctx.quadraticCurveTo(bx + ew + 68, by + bh, bx + ew + 68 - r2, by + bh);
    ctx.lineTo(bx + r2, by + bh);
    ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r2);
    ctx.lineTo(bx, by + r2);
    ctx.quadraticCurveTo(bx, by, bx + r2, by);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = isFinal ? '#DCF6FF' : '#BFE4F5';
    ctx.fillText(eq, bx + 34, by + bh / 2);
  }
  ctx.restore();

  // ── 中和热标注（幕7） ────────────────────────────
  if (frame >= 1231) {
    const k = interpolate(frame, [1250, 1290], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    ctx.save();
    ctx.globalAlpha = k;
    ctx.textAlign = 'center';
    ctx.font = `500 24px ${FONT}`;
    ctx.fillStyle = 'rgba(255, 190, 130, 0.92)';
    ctx.fillText(
      `放热反应　ΔH = ${NEUTRALIZATION_ENTHALPY} kJ/mol`,
      W / 2,
      H - 218,
    );
    ctx.restore();
  }

  // ── 进度条 ─────────────────────────────────────
  ctx.save();
  const barY = H - 34;
  const barX = 78;
  const barW = W - 156;
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fillRect(barX, barY, barW, 3);
  const pg = ctx.createLinearGradient(barX, 0, barX + barW * g, 0);
  pg.addColorStop(0, '#2E7FB8');
  pg.addColorStop(1, '#63E0FF');
  ctx.fillStyle = pg;
  ctx.fillRect(barX, barY, barW * g, 3);
  // 幕分隔刻度
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  for (const a of ACTS) {
    if (a.from === 0) continue;
    ctx.fillRect(barX + barW * (a.from / 1350), barY - 3, 1.5, 9);
  }
  // 时间码
  ctx.font = `500 15px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(190, 215, 235, 0.6)';
  const sec = (frame / 30).toFixed(1);
  ctx.fillText(`${sec}s / 45.0s`, W - 78, barY - 16);
  ctx.restore();
}

// ════════════════════════════════════════════════════════════
// 主组件
// ════════════════════════════════════════════════════════════

export const NeutralizationScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const ref = useRef<HTMLCanvasElement>(null);

  // 预建分子对象（每帧不变，避免重复分配）
  const mols = useMemo(
    () => ({
      hcl: hclMolecule(),
      h3o: hydroniumMolecule(),
      oh: hydroxideMolecule(),
      //两个水分子几何完全相同，只是位置不同 —— 用同一个实例即可
      h2oA: waterMolecule('w1'),
      h2oB: waterMolecule('w1'),
      na: ionMolecule('Na', 'na', '+'),
      cl: ionMolecule('Cl', 'cl', '-'),
    }),
    [],
  );

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = width;
    const H = height;
    const state = computeState(frame, W, H);
    const act = actAt(frame);
    const actIdx = ACTS.findIndex((a) => a.id === act.id);

    // ── 1. 背景 ──────────────────────────────────
    ctx.clearRect(0, 0, W, H);
    drawBackdrop(ctx, W, H, frame, actIdx);

    // ── 2. 溶剂水分子（远景，构成"在溶液中"的分子环境） ──
    // 关键：用一个**独立固定的远景相机**，而不是主相机。
    // 否则主相机推近时，背景水分子的 z 会跑到相机后方（depth 变负），
    // 被project() 钳到 0.15 → 投影放大成满屏巨球。
    const bgTarget = v3(0, 0, 0);
    const bgCam = cameraOrbit(defaultCamera(W, H, 62), -0.4 + (frame / 30) * 0.04, 0.28, 62, bgTarget);
    const solventCount = lerp(22, 12, globalProgress(frame));
    // 只保留在相机前方的背景分子
    const bgFwd = normalize({
      x: bgCam.target.x - bgCam.pos.x,
      y: bgCam.target.y - bgCam.pos.y,
      z: bgCam.target.z - bgCam.pos.z,
    });
    for (let i = 0; i < Math.floor(solventCount); i++) {
      const seed = i * 11.37;
      const px = (hash(seed) * 2 - 1) * 12;
      const py = (hash(seed + 3) * 2 - 1) * 7;
      const pz = (hash(seed + 9) * 2 - 1) * 9;
      const wob = brownianV(frame / 30, i * 5 + 1, 0.42);
      const wp = v3(px + wob.x, py + wob.y, pz + wob.z);
      // 深度剔除：在相机后面的一律不画
      const depth = (wp.x - bgCam.pos.x) * bgFwd.x + (wp.y - bgCam.pos.y) * bgFwd.y + (wp.z - bgCam.pos.z) * bgFwd.z;
      if (depth < 6) continue;
      renderMolecule(
        ctx,
        mols.h2oA,
        bgCam,
        wp,
        v3(frame / 900 + seed, frame / 1100 + seed, frame / 1300),
        // 压暗 + 去饱和的背景层：只做氛围，绝不能和前景主体抢注意力
        0.20,
        { showLabels: false, glow: false, bondRadius: 9 },
      );
    }

    // ── 3. 反应物：HCl（幕1-2） ────────────────────
    // 幕1-2 显示 HCl 分子（未电离），幕2 后半开始电离 → 淡出
    if (frame < KEY_FRAMES.ionizeDone) {
      const appear = interpolate(frame, [30, 75], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
      const vanish = interpolate(
        frame,
        [KEY_FRAMES.dissolveStart + 30, KEY_FRAMES.ionizeDone],
        [1, 0],
        { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
      );
      const a = Math.min(appear, vanish);
      if (a > 0.01) {
        renderMolecule(
          ctx,
          mols.hcl,
          state.cam,
          v3(0, 1.75, 1.2),
          v3(0, frame / 60, frame / 220),
          a,
          // 已有大号「HCl」化学式标签，不再画元素符号，避免文字重叠
          { showLabels: false, glow: true, bondRadius: 17 },
        );
        drawWorldLabel(ctx, state.cam, v3(0, 3.25, 1.2), 'HCl', {
          color: '#DFF4FF',
          size: 30,
          alpha: a,
          sub: '盐酸 · 强电解质',
        });
      }
    }

    // ── 4. NaOH（幕1-2） ──────────────────────────
    // 化学正确性：NaOH 是离子化合物，由 Na⁺ 和 OH⁻ 构成，不存在 Na–O 共价键。
    // 因此画成两个彼此靠近的独立离子，而不是像 HCl 那样的双原子共价分子。
    if (frame < KEY_FRAMES.ionizeDone) {
      const appear = interpolate(frame, [45, 92], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
      const vanish = interpolate(
        frame,
        [KEY_FRAMES.dissolveStart + 45, KEY_FRAMES.ionizeDone],
        [1, 0],
        { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
      );
      const a = Math.min(appear, vanish);
      if (a > 0.01) {
        const base = v3(0, -1.85, 1.6);
        // Na⁺
        renderMolecule(
          ctx,
          mols.na,
          state.cam,
          add(base, v3(-1.25, 0, 0)),
          v3(0, frame / 80, 0),
          a,
          { showLabels: false, glow: true, bondRadius: 17 },
        );
        // OH⁻
        renderMolecule(
          ctx,
          mols.oh,
          state.cam,
          add(base, v3(1.15, 0.20, 0)),
          v3(frame / 90, -frame / 70, frame / 200),
          a,
          { showLabels: false, glow: true, bondRadius: 17 },
        );
        drawWorldLabel(ctx, state.cam, v3(0, -3.35, 1.6), 'NaOH', {
          color: '#E8E2FF',
          size: 30,
          alpha: a,
          sub: '氢氧化钠 · 强电解质',
        });
      }
    }

    // ── 5. 电离产物：H₃O⁺ 与 OH⁻ ─────────────────
    const ionAppear = interpolate(
      frame,
      [KEY_FRAMES.dissolveStart, KEY_FRAMES.ionizeDone - 40],
      [0, 1],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );

    // 化学正确性：一旦质子转移开始，H₃O⁺ 和 OH⁻ 作为独立物种就不再存在
    //（它们已结合生成水分子）。所以要随transfer 淡出，不能一直画着。
    const reactantFade = interpolate(
      state.transfer,
      [0.0, 0.28],
      [1, 0],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );
    const ionAlpha = ionAppear * reactantFade;

    if (ionAlpha > 0.01) {
      renderMolecule(
        ctx,
        mols.h3o,
        state.cam,
        state.hydronium,
        state.rotH3O,
        ionAlpha,
        // 不画元素符号：旁边已有大号化学式标签，避免文字打架
        { showLabels: false, glow: true, bondRadius: 16 },
      );
      drawWorldLabel(
        ctx,
        state.cam,
        add(state.hydronium, v3(0, 1.55, 0)),
        'H₃O⁺',
        { color: '#CFF3FF', size: 30, alpha: ionAlpha, sub: '水合氢离子' },
      );

      renderMolecule(
        ctx,
        mols.oh,
        state.cam,
        state.hydroxide,
        state.rotOH,
        ionAlpha,
        { showLabels: false, glow: true, bondRadius: 16 },
      );
      drawWorldLabel(
        ctx,
        state.cam,
        add(state.hydroxide, v3(0, 1.45, 0)),
        'OH⁻',
        { color: '#FFE0C0', size: 30, alpha: ionAlpha, sub: '氢氧根离子' },
      );
    }

    // ── 6. 成键过程（幕4-6）：H₃O⁺ + OH⁻ → 2H₂O ────
    if (frame >= KEY_FRAMES.transferStart) {
      const t = state.transfer;

      // 两分子水：先在原点"抱合"（t 小），再向两侧缓缓分离（t 大）
      const sep = easeOut(t) * 0.78;
      const rise = easeOut(t) * 0.22;
      // 产物透明度随转移进度线性上升；t<0.15 时几乎不可见，避免"提前生成"
      const productAlpha = interpolate(t, [0.10, 0.55], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

      if (productAlpha > 0.01) {
        // 水分子 A：由 H₃O⁺ 的 O + 原有 2 个 H + 转移来的 H⁺
        renderMolecule(
          ctx,
          mols.h2oA,
          state.cam,
          v3(state.hydronium.x - sep, state.hydronium.y + rise, state.hydronium.z),
          v3(-frame / 700, frame / 850, 0),
          productAlpha,
          { showLabels: false, glow: true, bondRadius: 15 },
        );

        // 水分子 B：由 OH⁻ 的 O + H + 转移来的 H⁺
        renderMolecule(
          ctx,
          mols.h2oB,
          state.cam,
          v3(state.hydroxide.x + sep * 0.42, state.hydroxide.y + rise * 0.5, state.hydroxide.z),
          v3(frame / 780, -frame / 900, 0),
          productAlpha,
          { showLabels: false, glow: true, bondRadius: 15 },
        );
      }

      // 生成的水分子标签（成键完成后）
      if (t > 0.75) {
        const la = interpolate(t, [0.75, 1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        drawWorldLabel(
          ctx,
          state.cam,
          v3(state.hydronium.x - sep, state.hydronium.y + rise + 1.5, state.hydronium.z),
          'H₂O',
          { color: '#DFF2FF', size: 27, alpha: la },
        );
        drawWorldLabel(
          ctx,
          state.cam,
          v3(state.hydroxide.x + sep * 0.42, state.hydroxide.y + rise * 0.5 + 1.45, state.hydroxide.z),
          'H₂O',
          { color: '#DFF2FF', size: 27, alpha: la },
        );
      }
    }

    // ── 7. 旁观离子 Na⁺ / Cl⁻（幕5 重点） ───────────
    const specStart = interpolate(
      frame,
      [KEY_FRAMES.spectatorStart - 40, KEY_FRAMES.spectatorStart + 30],
      [0, 1],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );
    const specEnd = interpolate(frame, [1006, 1080], [1, 0.45], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const specA = Math.min(specStart, specEnd);

    if (specA > 0.01) {
      renderMolecule(ctx, mols.na, state.cam, state.sodium, v3(frame / 500, 0, 0), specA, {
        showLabels: false,
        glow: true,
        bondRadius: 14,
      });
      renderMolecule(ctx, mols.cl, state.cam, state.chloride, v3(0, frame / 620, 0), specA, {
        showLabels: false,
        glow: true,
        bondRadius: 14,
      });

      // 幕5：强调"旁观离子"标注
      if (frame >= KEY_FRAMES.spectatorStart && frame < 1006) {
        const k = interpolate(frame, [850, 900], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        drawWorldLabel(ctx, state.cam, add(state.sodium, v3(0, 1.5, 0)), 'Na⁺', {
          color: '#D9C4FF',
          size: 30,
          alpha: specA * k,
          sub: '未参与反应',
        });
        drawWorldLabel(ctx, state.cam, add(state.chloride, v3(0, -1.7, 0)), 'Cl⁻', {
          color: '#C4FFD4',
          size: 30,
          alpha: specA * k,
          sub: '未参与反应',
        });
      }
    }

    // ── 8. 叠加效果 ───────────────────────────────
    drawReactionGlow(ctx, W, H, state, frame);
    drawShockwave(ctx, W, H, state, frame);

    const reactionDone = interpolate(
      frame,
      [KEY_FRAMES.bondFormed, KEY_FRAMES.bondFormed + 60],
      [0, 1],
      { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
    );
    drawHeatHaze(ctx, W, H, frame, reactionDone);

    // ── 9. HUD ────────────────────────────────────
    drawHUD(ctx, W, H, frame);

    // ── 10. 上下黑边（电影感） ─────────────────────
    const barH = 0;
    void barH;

    // ── 11. 角落水印 ──────────────────────────────
    ctx.save();
    ctx.textAlign = 'right';
    ctx.font = '600 16px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(150, 185, 215, 0.42)';
    ctx.fillText('3D 分子仿真 · 球棍模型 · CPK 配色', W - 78, 42);
    ctx.restore();
  }, [frame, width, height, mols]);

  return (
    <AbsoluteFill style={{ backgroundColor: '#060A14' }}>
      <canvas
        ref={ref}
        width={width}
        height={height}
        style={{ width: '100%', height: '100%', display: 'block' }}
      />
    </AbsoluteFill>
  );
};