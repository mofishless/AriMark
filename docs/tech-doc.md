# AriMark 技术文档

> 配套文档：[产品需求](./prd.md) · [架构设计](./architecture.md) · [系统设计](./system-design.md) · [任务清单](./task-list.md)

## 1. 环境要求

| 组件 | 版本 | 用途 |
|---|---|---|
| Node.js | 完整开发与测试推荐 24.x（≥ 24.15） | 前端构建与测试；采用锁定的 jsdom 版本 |
| pnpm | 11.1.3（见 `package.json` 的 `packageManager`） | 包管理 |
| Rust | ≥ 1.94（fs 依赖的最低要求；本机 1.100） | Tauri 外壳 |
| Windows | Visual Studio C++ 构建工具、WebView2 Runtime | 编译与运行 |
| macOS | Xcode Command Line Tools | 编译与运行 |

## 2. 常用命令

```bash
pnpm install                 # 安装前端依赖
pnpm dev                     # 仅启动前端（浏览器 mock 模式，用于界面开发）
pnpm tauri dev               # 启动桌面应用（开发模式，支持热更新）
pnpm build                   # 类型检查 + 构建前端
pnpm tauri build             # 构建安装包
pnpm release --notes <文件>  # 构建、签名并发布到 GitHub Release（应用内更新使用）

pnpm typecheck               # TypeScript 严格类型检查
pnpm test                    # 前端单元 / 组件测试
pnpm test:coverage           # 覆盖率报告（阈值 80%）
pnpm exec playwright install chromium # 首次运行 E2E 前安装浏览器
pnpm e2e                     # Playwright 端到端测试

pnpm test:rust               # Rust 测试
pnpm clippy                  # Rust lint（告警视为错误）
pnpm fmt                     # Rust 格式检查
```

## 3. 质量门禁

| 层 | 工具 | 要求 |
|---|---|---|
| TypeScript | `tsc --strict`，并开启 `noUncheckedIndexedAccess`、`verbatimModuleSyntax` | `pnpm typecheck` 零错误 |
| 前端测试 | Vitest + Testing Library + jsdom | 行 / 函数 / 分支 / 语句覆盖率均 ≥ 80% |
| Rust lint | `cargo clippy --all-targets -- -D warnings` | 零告警 |
| Rust 格式 | `cargo fmt --check` | 无差异 |
| Rust 测试 | `cargo test` | 全部通过 |
| 端到端 | Playwright（浏览器 mock 模式） | 关键流程通过 |

> ESLint 与 Prettier 尚未接入：创建它们的配置文件被本机的 config-protection hook 拦截。
> 在此之前，生产代码中不得出现 `console.log`（允许 `console.warn` / `console.error`），格式遵循现有代码风格（双引号、分号、2 空格缩进、行宽 100）。

## 4. 测试策略

| 类型 | 位置 | 说明 |
|---|---|---|
| 纯函数单元测试 | 与源码同目录的 `*.test.ts` | 状态机、路径、文本编解码、渲染管线、监听集合 |
| 组件测试 | 与源码同目录的 `*.test.tsx` | 工具栏、文件树、横幅、对话框、编辑器、视图 |
| Rust 测试 | `src-tauri/src/**/*.rs` 内的 `#[cfg(test)]` 模块 | 使用 `tempfile` 创建临时目录做真实的文件读写与监听 |
| 端到端 | `e2e/*.spec.ts` | 在浏览器 mock 模式下跑完整流程，CI 中无需桌面环境 |

浏览器 mock 实现（`src/platform/browser/bridge.ts`）在 `window.__arimarkTest` 上暴露测试钩子，
端到端测试通过它模拟「外部修改文件」等在真实环境中难以自动化的场景。

## 5. Tauri 配置要点

| 配置 | 位置 | 说明 |
|---|---|---|
| CSP | `tauri.conf.json` → `app.security.csp` | 仅生产构建生效；开发模式使用 Vite 的模块加载，不套 CSP |
| asset 协议 | `app.security.assetProtocol` | `enable: true`、`scope: []`；范围在运行时由 Rust 授权 |
| Cargo feature | `Cargo.toml` → `tauri.features` | 必须包含 `protocol-asset`，否则运行时授权 API 不存在 |
| 权限 | `capabilities/default.json` | 见系统设计 5.2 |
| 应用标识 | `identifier` | `com.ldli5.arimark`，macOS 上作为 Bundle ID |
| Windows 文件关联 | `tauri.windows.conf.json`、`windows/installer-hooks.nsh` | 注册 `.md` 和 `.markdown`。启动参数由单实例插件转交给现有窗口，显式打开的文档优先于上次会话的文档 |
| 应用内更新 | `tauri.conf.json` → `plugins.updater` | 更新源是 GitHub Release 中的 `latest.json`，公钥内置在应用里。`pnpm release` 使用 `scripts/tauri.release.json` 开启签名产物，需要 `TAURI_SIGNING_PRIVATE_KEY`。日常构建和 CI 无需私钥 |

## 6. 已知限制

1. asset scope 在一次运行内只增不减（切换文档不会收回之前授权的目录）。重启应用后清空。
2. 仅支持 UTF-8（可带 BOM）。GBK 等编码的文件会给出明确的错误提示。
3. 原始 HTML 显示为文本；要加载图片，请使用 Markdown 的 `![]()` 语法。
4. macOS 构建需要 macOS runner 或 Mac；本机（Windows）未进行构建与运行验收。
5. 工作区不显示隐藏目录与 `node_modules`，也不会显示不含 Markdown 文件的空目录。

## 7. 后续路线

1. macOS 系统文件关联。
2. macOS 的应用内更新。
3. GBK / GB18030 编码支持。
4. 代码块复制按钮、图片点击放大。
5. 公式（KaTeX）与 Mermaid。
6. 新建 / 重命名 / 删除文件，另存为。
7. 全文搜索。
