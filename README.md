# OWNPCHWIIJR

读取 JSON（放在 `data/` 目录），在浏览器中检索与对比 CPU、GPU、SoC 规格。

## 多语言维护（assets/i18n/）

| 文件 | 职责 |
|---|---|
| `assets/i18n/zh.js` | 简体中文资源，**只有数据**：`ui` 界面词条、`socFamily` SoC 家族名、`fields` 字段名、`overrides` 分类型字段名、`htmlLang`、`langName`（下拉框选项名） |
| `assets/i18n/en.js` | English 资源，结构与 `zh.js` 完全对应，键名一一相同 |
| `assets/i18n/index.js` | 语言引擎：初始化 / 读取 `localStorage['hwdb-lang']`、`t()`、`labelFor()`、`familyLabel()`、`segmentLabel()`、`launchText()`、`optionText()`、`langName()`、`available()` 等 |

加载顺序（`index.html` 底部）：`zh.js` → `en.js` → `index.js` → `app.js`。`app.js` 顶部从 `window.HWDB_I18N` 取别名（`t`、`labelFor` 等），不再包含任何文案数据。

- **改文案 / 加文案**：只需编辑 `zh.js` 与 `en.js` 中同名的 key（当前各 164 条 ui、136 个字段名）；`index.js` 无需改动。
- **加字段译名**：同时加到 `zh.js` / `en.js` 的 `fields`（或 `overrides.cpu/gpu/soc`）即可，缺失时回退为原始字段名。
- **加一种语言**：复制 `zh.js` 为 `assets/i18n/ja.js`，改 `HWDB_I18N_RES.ja` 内文案、`htmlLang: "ja"` 与 `langName: "日本語"`，在 `index.html` 的 `index.js` 之前加一行 `<script src="assets/i18n/ja.js"></script>`。页头语言下拉框会自动列出所有已加载资源（`中文 / English / 日本語`），浏览器语言为 `ja-*` 且无已保存偏好时也会自动选中。
- 下拉框由 `populateLangSelect()` 按引擎 `available()` / `langName()` 生成，`<select id="lang-select">` 的 `change` 事件调用 `setLanguage()`；选项名使用各语言的自称，不随界面语言变化。
- 语言相关格式（如选项括号全角/半角、预计时间后缀）也放在 `ui` 的 `optionCount`、`launchExpectedSuffix` 中，可在各自资源里独立调整。

## 定时更新工作流

`.github/workflows/update-db.yml`：

- 触发：每周一 UTC 02:23（北京时间 10:23）定时执行，也可在 Actions 页手动 `Run workflow`。
- `check` job：运行 `scripts/check_update.py` 对比 release。
- `update` job：`needs: check` 且 `if: needs.check.outputs.update == 'true'`。
  - **没有更新时该 job 直接跳过，workflow 结束**，不会下载、不会产生提交。
  - 有更新时：安装 `cryptography` → 执行 `bash scripts/decryptAll.sh`（输出到 `data/`）→ 运行 `python scripts/check_update.py --write-meta` → `git add data/` 下 6 个 JSON 与 `data/db_meta.json` → 提交并推送。
- 不安装 `openpyxl`，不生成 xlsx（xlsx 由本地 `convertToXlsx.bat` / `.sh` 负责）。
- 需要仓库 **Settings → Actions → General → Workflow permissions** 允许读写（工作流内已声明 `permissions: contents: write`）；若默认分支有保护规则，请允许 `github-actions[bot]` 推送。
- 推送后 Pages 按分支自动重新发布，页面「最后更新」随 `data/db_meta.json` 更新。
- 提示：GitHub 对长期无提交的仓库会暂停定时工作流（约 60 天），可在 Actions 中手动触发一次恢复。
