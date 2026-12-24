// 单一真源发布：txt-reader.html ——同步--> index.html / dist/index.html，并校验哈希一致
// 用法：node tools/build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const src = join(root, 'txt-reader.html');
const targets = ['index.html', join('dist', 'index.html')];
const content = readFileSync(src);

for (const rel of targets) {
  const dst = join(root, rel);
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, content);
}

const hash = (buf) => createHash('sha256').update(buf).digest('hex');
const srcHash = hash(content);
let ok = true;
for (const rel of ['txt-reader.html', ...targets]) {
  const h = hash(readFileSync(join(root, rel)));
  if (h !== srcHash) { ok = false; console.error('✗ 哈希不一致：' + rel); }
}
if (!ok) process.exit(1);
console.log('✓ 已同步副本并校验哈希一致：' + srcHash.slice(0, 12) + '…');
