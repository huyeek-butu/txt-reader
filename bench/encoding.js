'use strict';
/* ============================================================================
 * 编码自动识别回归（v1.34）
 *
 * 病灶 1：detectEncoding 按字节硬截断 64KB 采样，再用 fatal:true 整段解码。
 *         第 65536 字节若切在 3 字节汉字中间，末尾残缺序列抛错 →
 *         整份 UTF-8 被判成 GBK → 正文全乱码（中文 UTF-8 文件约 2/3 概率命中）。
 * 病灶 2：UTF-8 正文混入个别坏字节（下载 / 转码残留）时 fatal:true 一票否决，
 *         整份 UTF-8 又被判成 GBK（状态栏「检测编码 GBK」而手动切 UTF-8 才正常）。
 * 病灶 3：采样窗恰好全是 ASCII 时直接落到 GBK 分支（纯 ASCII 文本被判 GBK，
 *         或 64KB 后才出现正文时判错）。
 *
 * 断言：
 *   1. ~877KB UTF-8 样本（截断点实测落在汉字内部）→ utf-8 且首行是合法中文
 *   2. 真 GBK 文件 → gbk 且解码出正确中文（修复不能把 GBK 也认成 UTF-8）
 *   3. 小于 64KB 的 UTF-8 文件（不触发截断）→ utf-8
 *   4. 首行文本不含替换字符 U+FFFD（乱码的直接特征）
 *   5. UTF-8 正文夹个别坏字节 → 仍判 utf-8（容错，不把整份文件甩给 GBK）
 *   6. 纯 ASCII → utf-8；64KB 纯 ASCII 前缀后才出现 UTF-8 / GBK 正文 → 各自判对
 *
 * 用法：node bench/encoding.js [--port 9720]
 * ========================================================================== */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { CDP, launchBrowser, waitForDevTools, findPageTarget, killBrowser, sleep } = require('./lib/cdp');

const ROOT = path.resolve(__dirname, '..');
const MAIN_HTML = path.join(ROOT, 'txt-reader.html');
const TMP = path.join(__dirname, '.tmp-enc');

/* GBK 样本：手工构造字节（Node 无内置 GBK 编码器）
   "中文。" = D6 D0 CE C4 A1 A3；"测试" = B2 E2 CA D4 */
function makeGbk() {
  const unit = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xa1, 0xa3, 0x0a,
                            0xb2, 0xe2, 0xca, 0xd4, 0xa3, 0xac, 0x0a]);
  const parts = [];
  for (let i = 0; i < 200; i++) parts.push(unit);
  return Buffer.concat(parts);
}
/* 小 UTF-8 样本（< 64KB，不触发截断路径） */
function makeSmallUtf8() {
  return Buffer.from('第一章　车削基础\n' + '车床是切削加工的主要设备，用来加工回转表面。\n'.repeat(200), 'utf8');
}
/* 大 UTF-8 样本：确保第 65536 字节切在 3 字节汉字中间（尾部字节为 0x80-0xBF） */
function makeBigUtf8() {
  const body = '第一章　编码检测\n' + '这是用于验证 UTF-8 自动识别的中文正文，包含足量汉字让采样截断点落在多字节字符内部。\n'.repeat(5000);
  let buf = Buffer.from(body, 'utf8');
  for (let pad = 0; pad < 8 && (buf[65535] < 0x80); pad++) buf = Buffer.from('X'.repeat(pad) + '\n' + body, 'utf8');
  return buf;
}
/* UTF-8 正文中夹一个坏字节（0xFF，模拟下载 / 转码残留） */
function makeUtf8OneBad() {
  const base = Buffer.concat(Array(60).fill(makeSmallUtf8()));
  const at = 30000;
  return Buffer.concat([base.subarray(0, at), Buffer.from([0xff]), base.subarray(at)]);
}
/* 超过 64KB 的纯 ASCII 前缀 + 给定正文 */
function makeAsciiPrefixBody(body) {
  const line = 'ASCII-PREFIX ' + 'a'.repeat(70) + '\n';
  const prefix = Buffer.from(line.repeat(Math.ceil(70000 / line.length)), 'ascii');
  return Buffer.concat([prefix, body]);
}

function parseArgs(argv) {
  const o = { port: 9720 };
  for (let i = 2; i < argv.length; i++) if (argv[i] === '--port') o.port = parseInt(argv[++i], 10);
  return o;
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name + (detail ? '  ' + detail : '')); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  ' + detail : '')); }
}

async function main() {
  const port = parseArgs(process.argv).port;
  fs.mkdirSync(TMP, { recursive: true });
  const bigUtf8 = path.join(TMP, 'big-utf8.txt');
  const gbkFile = path.join(TMP, 'gbk-sample.txt');
  const smallUtf8 = path.join(TMP, 'small-utf8.txt');
  const utf8Bad = path.join(TMP, 'utf8-one-bad.txt');
  const asciiOnly = path.join(TMP, 'ascii-only.txt');
  const asciiUtf8 = path.join(TMP, 'ascii-prefix-utf8.txt');
  const asciiGbk = path.join(TMP, 'ascii-prefix-gbk.txt');
  fs.writeFileSync(bigUtf8, makeBigUtf8());
  fs.writeFileSync(gbkFile, makeGbk());
  fs.writeFileSync(smallUtf8, makeSmallUtf8());
  fs.writeFileSync(utf8Bad, makeUtf8OneBad());
  fs.writeFileSync(asciiOnly, Buffer.from('ASCII only text, 1234567890.\n'.repeat(40), 'ascii'));
  fs.writeFileSync(asciiUtf8, makeAsciiPrefixBody(makeSmallUtf8()));
  fs.writeFileSync(asciiGbk, makeAsciiPrefixBody(makeGbk()));

  const cases = [
    { file: bigUtf8,   enc: 'utf-8', label: '~877KB UTF-8（截断点落在汉字内部）' },
    { file: gbkFile,   enc: 'gbk',   label: '真 GBK 文件' },
    { file: smallUtf8, enc: 'utf-8', label: '小于 64KB 的 UTF-8（不触发截断）' },
    { file: utf8Bad,   enc: 'utf-8', label: 'UTF-8 正文夹个别坏字节' },
    { file: asciiOnly, enc: 'utf-8', label: '纯 ASCII 文件', firstAscii: true },
    { file: asciiUtf8, enc: 'utf-8', label: '64KB 纯 ASCII 前缀 + UTF-8 正文', firstAscii: true },
    { file: asciiGbk,  enc: 'gbk',   label: '64KB 纯 ASCII 前缀 + GBK 正文', firstAscii: true },
  ];

  const child = await launchBrowser({
    port, profileDir: path.join(__dirname, '.profile', 'e' + port),
    url: pathToFileURL(MAIN_HTML).href,
  });
  let cdp;
  try {
    await waitForDevTools(port);
    const target = await findPageTarget(port, 'txt-reader');
    cdp = await CDP.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');

    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      console.log('\n=== 用例 ' + (i + 1) + ' · ' + c.label + ' ===');
      // 每个样本前重载页面：DOM.setFileInputFiles 对同一 input 的第二次设置
      // 不一定会触发 change（head-title 已踩过），重载是最稳的重开路径。
      await cdp.send('Page.reload', { ignoreCache: false });
      await cdp.waitFor(`document.getElementById('fileInput') !== null`, { timeoutMs: 30000, label: '页面标记' });
      await sleep(300);

      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileInput' });
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [c.file] });
      await cdp.waitFor(`document.querySelector('#content .row .tx') !== null`, { timeoutMs: 120000, label: '首屏' });
      await sleep(500);

      const got = await cdp.eval(`(() => {
        const rows = [...document.querySelectorAll('#content .row .tx')].slice(0, 4);
        const text = rows.map(r => r.textContent).join('');
        return {
          enc: document.getElementById('encSelect').value,
          text: text.slice(0, 30),
          bad: text.indexOf('\\uFFFD') >= 0,
        };
      })()`, { awaitPromise: false, returnByValue: true });

      check('编码判定为 ' + c.enc, got.enc === c.enc, '实际 ' + got.enc);
      check('正文无替换字符（不乱码）', got.bad === false, '首段「' + got.text + '」');
      if (c.firstAscii) check('首屏 ASCII 前缀正常显示', got.text.indexOf('ASCII') >= 0 || /^[\x20-\x7E]+/.test(got.text), '首段「' + got.text + '」');
      else if (c.enc === 'gbk') check('GBK 解码出正确中文', got.text.indexOf('中文') >= 0, '首段「' + got.text + '」');
      else check('UTF-8 解码出合法中文', /[\u4e00-\u9fff]/.test(got.text), '首段「' + got.text + '」');
    }
  } finally {
    try { if (cdp) await cdp.close(); } catch (e) {}
    killBrowser(child);
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log('\nPASS ' + pass + ' FAIL ' + fail);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
