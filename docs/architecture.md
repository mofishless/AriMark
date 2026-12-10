# AriMark 架构设计

> 配套文档：[产品需求](./prd.md) · [系统设计](./system-design.md) · [技术文档](./tech-doc.md) · [任务清单](./task-list.md)

## 1. 技术选型

| 层 | 选型 | 理由 |
|---|---|---|
| 应用外壳 | **Tauri 2**（Rust） | 复用系统 WebView（Windows 的 WebView2、macOS 的 WKWebView），不捆绑完整浏览器内核 |
| 界面 | React 19 + TypeScript + Vite | 生态成熟；编辑器与渲染器几乎都来自 Web 生态 |
| 编辑器 | CodeMirror 6 | 模块化、体积小、对中文输入法支持好 |
| 渲染 | markdown-it + DOMPurify + highlight.js | CommonMark 兼容、插件齐全；DOMPurify 负责净化不可信内容 |
| 状态管理 | zustand | 足够小；状态逻辑的核心是纯函数，与框架解耦 |
| 边界校验 | zod | 所有来自 IPC 与持久化存储的数据在进入应用前先校验 |

调研过的其他方案：Electron（体积与内存占用与「轻量」相悖）、Flutter / .NET（本机未安装 Flutter，且 Markdown 编辑器生态弱于 Web 方案）。

GitHub 上已有多个同栈项目（MarkFlowy、Paperling、markamd、mdhero 等），但普遍偏重（AI、WYSIWYG、MCP）。
AriMark 不 fork 它们，而是复用同一套成熟的底层库，保持代码量小、职责单一。

## 2. 分层与职责

```
┌──────────────────────────────────────────────────────────────┐
│  src/app         应用外壳：布局、主题、快捷键、关闭守卫、错误边界   │
├──────────────────────────────────────────────────────────────┤
│  src/document    文档领域：状态机、打开/保存编排、冲突横幅         │
│  src/workspace   工作区领域：文件树、最近文件                     │
│  src/viewer      视图模式：渲染管线、大纲                        │
│  src/editor      编辑模式：CodeMirror 封装                      │
│  src/settings    用户设置                                        │
├──────────────────────────────────────────────────────────────┤
│  src/platform    平台适配层：PlatformBridge 接口 + 两个实现        │
│                    （Tauri 实现 / 浏览器 mock 实现）               │
├──────────────────────────────────────────────────────────────┤
│  src-tauri       Rust 侧：文件 IO command、文件监听、插件注册      │
└──────────────────────────────────────────────────────────────┘
```

### 关键原则

1. **平台适配层是唯一知道 Tauri 存在的地方。** 其余代码只依赖 `PlatformBridge` 接口。
   `@tauri-apps/*` 只允许在 `src/platform/tauri/` 内**动态** `import`。
   这样做有两个好处：纯浏览器环境下页面不会崩溃（可用于开发和端到端测试）；日后更换外壳只需替换这一个目录。
2. **文件读写全部走自定义 Rust command**，不使用 fs 插件做 IO。
   文档命令校验路径、文件类型和字节数，最近文件可以跨重启打开。资源协议的授权不限制这些命令的访问目录，因此不将应用视为文件系统沙箱。
3. **状态逻辑的核心是纯函数。** 文档状态机（`documentSession.ts`）、路径处理、Markdown 渲染管线都不依赖 React，
   可以直接做单元测试；React 组件与 zustand store 只负责接线和编排。
4. **按领域组织目录**，而不是按「组件 / 钩子 / 工具」分层。

## 3. 前端目录结构

```
src/
├── main.tsx               入口：选择平台实现并挂载应用
├── app/                   应用外壳
│   ├── App.tsx              整体布局与各面板的组合
│   ├── Toolbar.tsx          顶部工具栏：打开、模式切换、保存、大纲、主题、检查更新
│   ├── useAppShortcuts.ts   全局快捷键
│   ├── useAppTheme.ts       主题解析（跟随系统 / 手动）
│   ├── useWindowIntegration.ts  关闭窗口前的未保存确认、文件变更与拖放
│   └── ErrorBoundary.tsx
├── document/              文档领域
│   ├── documentSession.ts   纯函数状态机（reducer）
│   ├── useDocumentStore.ts  zustand store：IO 编排
│   ├── documentText.ts      换行符与 BOM 的编解码
│   ├── watches.ts           根据当前状态计算需要监听的目录
│   ├── ConflictBanner.tsx   外部修改 / 文件被删除的提示条
│   └── UnsavedChangesDialog.tsx
├── workspace/             工作区领域
│   ├── useWorkspaceStore.ts
│   ├── FileTree.tsx
│   └── WelcomeScreen.tsx
├── viewer/                视图模式
│   ├── MarkdownViewer.tsx
│   ├── OutlinePanel.tsx
│   ├── scanHeadings.ts       视图与编辑共用的标题索引
│   ├── outline.ts
│   ├── render/              renderMarkdown · sanitize · resolveUrl · slugify · highlight
│   └── viewer.css
├── editor/                编辑模式
│   ├── MarkdownEditor.tsx
│   ├── extensions.ts
│   └── navigation.ts
├── settings/
│   ├── settingsSchema.ts    设置数据结构与 zod 校验
│   └── useSettingsStore.ts
├── updater/
│   ├── useUpdateStore.ts        检查、下载、安装的状态与重试
│   ├── useStartupUpdateCheck.ts 启动后的后台检查与下载
│   └── UpdateDialog.tsx · UpdateBanner.tsx · updates.css
├── platform/
│   ├── bridge.ts            接口与领域类型
│   ├── schemas.ts           IPC 载荷的 zod 校验
│   ├── runtime.ts           当前平台实现的注册与获取
│   ├── tauri/bridge.ts      Tauri 实现
│   └── browser/bridge.ts    浏览器 mock 实现
├── shared/
│   ├── paths.ts             路径处理（按路径自身语法区分 Windows / POSIX）
│   ├── errors.ts            错误消息归一化
│   ├── IconButton.tsx
│   └── icons.tsx
├── styles/                tokens.css · base.css
└── test/                  setup.ts · 测试辅助
```

## 4. Rust 侧目录结构

```
src-tauri/src/
├── main.rs                程序入口
├── lib.rs                 插件注册、command 挂载、状态托管
├── error.rs               AppError（thiserror + Serialize）
├── paths.rs               路径解析与规范化（dunce）
├── commands/
│   ├── document.rs        read_document · write_document
│   ├── workspace.rs       list_workspace · inspect_path
│   └── watch.rs           set_watches
└── watcher.rs             基于 notify 的文件监听（时间窗去重后发出 fs-change）
```

## 5. 第三方插件与用途

| 插件 | 用途 | 授予前端的权限 |
|---|---|---|
| `tauri-plugin-dialog` | 系统文件 / 文件夹选择框 | 仅 `dialog:allow-open` |
| `tauri-plugin-store` | 最近文件、设置、上次会话的持久化 | `store:default` |
| `tauri-plugin-opener` | 用系统浏览器打开外部链接 | `allow-open-url` + 默认 URL 范围（http / https / mailto / tel） |
| `tauri-plugin-window-state` | 记住窗口大小与位置 | 无需前端权限（纯 Rust 侧行为） |
| `tauri-plugin-updater` | 检查、下载并安装 GitHub Release 上的新版本 | `updater:allow-check`、`updater:allow-download`、`updater:allow-install` |
| `tauri-plugin-process` | macOS / Linux 上安装完成后重启应用 | 仅 `process:allow-restart` |

## 6. 构建与分发

- Windows：`pnpm tauri build --no-bundle` 生成 Release 可执行文件，`pnpm tauri build --bundles nsis` 生成安装程序。
- 应用内更新：`pnpm release` 构建带签名的安装包与 `latest.json` 并发布到 GitHub Release，已安装的应用据此发现并下载新版本。
- macOS：GitHub Actions 配置在 `macos-15` 上构建兼容 Apple Silicon 与 Intel 的 `.dmg`，使用 ad-hoc 签名，不公证；仍需实际运行验证。
