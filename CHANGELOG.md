# Changelog

本文件记录面向用户的版本变更；更早的逐版本细目仍保留在 `README.md` 的版本历史表。

## [1.34.0] - 2026-12-24

### Added
- `APP_VERSION` 常量作为版本唯一来源，帮助卡片版本号由脚本回填。
- `tools/` 自动化护栏：`extract-check.mjs`（内联脚本语法）、`dom-smoke.mjs`（#app 结构与顶栏控件断言，固化 v1.33 事故验收）、`build.mjs`（单一真源 txt-reader.html 同步两份副本并校验哈希）、`hash-sync.mjs`（只读校验）；对应 `npm run verify`。
- `package.json`、`LICENSE`（MIT）、本 `CHANGELOG.md`。

### Changed
- 19 处空 `catch` 改为统一 `safe()` 入口（至少 `console.warn`，用户可感知的写入失败补 toast）。
- 打开文件改用 `Promise.allSettled` 单文件失败隔离，增加 50 MB 确认 / 200 MB 拒绝阈值与失败汇总提示。
- `escapeHtml` 补全五个字符（`& < > " '`）。
- toast 加 `role="status" aria-live="polite" aria-atomic="true"`；表单标签补齐 `for` / `aria-labelledby` 关联。
- 进度读写收敛到 `progressStore`，LRU 淘汰只保留一套实现。
- 摘录迁至 IndexedDB（`txtreader-excerpts` / `files`，按文件 key 分键 upsert），首次启动自动迁移并清理旧 `localStorage['txtreader-excerpts-v1']`。
- 搜索改为 12 ms 分片扫描 + 分片渲染，可被新输入 / 换文件取消；含大小写匹配改用正则避免逐行分配。
- `buildFileList` 的 `indexOf` 改为一次性 `Map`（避免 O(n²)）。
- 目录当前章节自动跟随主窗体，并在高亮章节上方保留两章；面板标题横排修复。

## [1.33.0] - 2026-12-24
- 修复顶栏多余的 `</div>` 导致 `#app` 提前闭合、页面出现大片空白。

## [1.32.0] - 2026-12-24
- 章节标题行自动高亮（`.hd` / `.hd-t`）。

## [1.31.0] - 2026-12-05
- 视觉统一美化层、编码检测采样截断修复、窄屏顶栏间距修复、移动端侧栏抽屉高度修复、可访问性补充。
