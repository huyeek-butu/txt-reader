// 只读校验：三份副本哈希必须一致（CI / 提交前用）
// 用法：node tools/hash-sync.mjs
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const files = ['txt-reader.html', 'index.html', join('dist', 'index.html')];
const hashes = files.map((rel) => {
  try {
    return { rel, h: createHash('sha256').update(readFileSync(join(root, rel))).digest('hex') };
  } catch (e) {
    return { rel, h: null };
  }
});
const missing = hashes.filter((x) => !x.h);
if (missing.length) {
  console.error('✗ 缺少副本：' + missing.map((x) => x.rel).join(', '));
  process.exit(1);
}
const base = hashes[0].h;
const diff = hashes.filter((x) => x.h !== base);
if (diff.length) {
  console.error('✗ 副本内容不一致（先运行 npm run build）：');
  for (const x of hashes) console.error('  ' + x.rel + '  ' + x.h.slice(0, 12));
  process.exit(1);
}
console.log('✓ 三份副本哈希一致：' + base.slice(0, 12) + '…');
