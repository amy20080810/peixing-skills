/**
 * shots.mjs — 批量出图（开发调试用）
 *
 * 用途：调分镜时反复渲染单帧很慢，一次 bundle 出多帧省时间。
 * 用法：node scripts/shots.mjs 60 200 420 760
 *
 * 注意1：bundle() 在 @remotion/bundler，不在 @remotion/renderer。
 * 注意2：Node API 每次都要重新 webpack 全量打包（约 2-5 分钟），没有缓存。
 *        所以帧数少时（1-3 帧）反而不如直接用 CLI：
 *   npx remotion still Neutralization out/k700.png --frame=700
 *        （CLI 命中 bundle 缓存，单帧约 70-90 秒）
 *        帧数 ≥4 时本脚本才划算。
 */
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';
import path from 'node:path';
import fs from 'node:fs';
import url from 'node:url';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'out');
const ENTRY = path.join(ROOT, 'src', 'index.ts');

const frames = process.argv.slice(2).map(Number).filter((n) => !Number.isNaN(n));
if (frames.length === 0) {
  console.error('用法: node scripts/shots.mjs <frame...>');
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });

console.log('▸ bundling...');
const serveUrl = await bundle({
  entryPoint: ENTRY,
  onProgress: () => {},
});

console.log('▸ selecting composition...');
const comp = await selectComposition({
  serveUrl,
  id: 'Neutralization',
  browserExecutable: undefined,
});

console.log(`▸ composition: ${comp.width}x${comp.height} ${comp.fps}fps ${comp.durationInFrames}frames`);

for (const f of frames) {
  const target = path.join(OUT, `k${String(f).padStart(4, '0')}.png`);
  process.stdout.write(`  rendering frame ${f} ... `);
  await renderStill({
    composition: comp,
    serveUrl,
    output: target,
    frame: f,
    imageFormat: 'png',
    overwrite: true,
  });
  console.log('✓');
}

console.log('▸ done');
process.exit(0);