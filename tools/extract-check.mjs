// 抽取 HTML 内联 <script> 做语法检查（node --check），不依赖任何第三方包
// 用法：node tools/extract-check.mjs txt-reader.html
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const htmlPath = process.argv[2] || 'txt-reader.html';
const html = readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((m) => m[1])
  .filter((s) => s.trim());

if (!scripts.length) {
  console.error('✗ 未找到内联脚本：' + htmlPath);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'txtreader-check-'));
let failed = 0;
try {
  scripts.forEach((code, i) => {
    const file = join(dir, 'inline-' + i + '.js');
    writeFileSync(file, code, 'utf8');
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (e) {
      failed++;
      console.error('✗ 内联脚本 #' + i + ' 语法错误：');
      console.error(String(e.stderr || e.message).split('\n').slice(0, 12).join('\n'));
    }
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failed) process.exit(1);
console.log('✓ 内联脚本语法检查通过（' + scripts.length + ' 段）');
