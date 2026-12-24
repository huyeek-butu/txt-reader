// 纯结构 DOM 烟测（不需要浏览器），把 v1.33 "大片空白"事故的验收固化成断言
// 用法：node tools/dom-smoke.mjs txt-reader.html
import { readFileSync } from 'node:fs';

const htmlPath = process.argv[2] || 'txt-reader.html';
const html = readFileSync(htmlPath, 'utf8');

// 去掉 script/style 与注释，避免把 JS 模板字符串里的标签算进配平
const cleaned = html
  .replace(/<script(?:\s[^>]*)?>[\s\S]*?<\/script>/gi, '')
  .replace(/<style(?:\s[^>]*)?>[\s\S]*?<\/style>/gi, '')
  .replace(/<!--[\s\S]*?-->/g, '');

const fail = [];

const must = [
  [/<div class="app" id="app">/, '#app 容器存在'],
  [/<header[\s\S]*?<\/header>\s*<div class="body">/, 'header 后紧跟 .body'],
  [/<\/main>[\s\S]*?<\/div>\s*<footer class="statusbar">/, 'main/body 后紧跟 statusbar'],
];
for (const [re, msg] of must) if (!re.test(cleaned)) fail.push(msg);

// 关键结构标签配平
for (const tag of ['div', 'section', 'header', 'main', 'footer', 'aside', 'span', 'button']) {
  const open = (cleaned.match(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi')) || []).length;
  const selfClose = (cleaned.match(new RegExp(`<${tag}(?:\\s[^>]*)?/>`, 'gi')) || []).length;
  const close = (cleaned.match(new RegExp(`</${tag}>`, 'gi')) || []).length;
  if (open - selfClose !== close) fail.push(`${tag} 不配平：${open - selfClose} 开 / ${close} 闭`);
}

// body 内不得出现游离的闭合标签 / 顶栏控件跑到 #app 外
const body = cleaned.split(/<body[^>]*>/i)[1] || '';
if (/^\s*<\/(div|main|section|header|footer|aside)>/.test(body)) {
  fail.push('body 起始处出现孤立闭合标签');
}
// v1.33 事故形态：顶栏 .ctrl-group 因 #app 提前闭合而游离到 header 外
const headerBlock = (cleaned.match(/<header[\s\S]*?<\/header>/) || [''])[0];
const totalGroups = (cleaned.match(/class="ctrl-group"/g) || []).length;
const headerGroups = (headerBlock.match(/class="ctrl-group"/g) || []).length;
if (!totalGroups || totalGroups !== headerGroups) {
  fail.push(`.ctrl-group 游离在顶栏外（顶栏内 ${headerGroups} / 全文 ${totalGroups}）`);
}

// 必备交互节点，防止误删
for (const id of ['viewport', 'content', 'sidebar', 'filePanel', 'favPanel', 'toast', 'fileInput']) {
  if (!new RegExp(`id="${id}"`).test(cleaned)) fail.push(`缺少 #${id}`);
}

if (fail.length) {
  console.error('✗ DOM 结构检查失败：\n - ' + fail.join('\n - '));
  process.exit(1);
}
console.log('✓ DOM 结构检查通过');
