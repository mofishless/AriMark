# AriMark

AriMark 是一款面向 Windows 与 macOS 的本地 Markdown 阅读器与轻量编辑器，当前版本为 **0.2.1**。

以阅读为主，按需编辑：应用初始进入视图模式，需要修改时再切换到源码编辑器，切回视图即可预览尚未保存的内容。无需账号，未接入云同步，适合阅读和维护本地笔记、项目文档。

基于 Tauri 2 复用系统 WebView，而不是随应用捆绑完整浏览器内核。「轻量」是设计目标，目前不提供未经测量的安装包体积、启动时间或内存占用承诺。

## 快速开始

先准备下文的[开发环境](#开发环境)，然后在仓库根目录安装依赖。桌面开发与浏览器预览都需要这一步。

```bash
pnpm install
```

### 启动桌面应用

```bash
pnpm tauri dev
```

`pnpm tauri dev` 会自动启动 Vite 开发服务器，无需再单独运行 `pnpm dev`。开发端口固定为 `1420`，被占用时会直接报错。

启动后，可通过工具栏打开 `.md` / `.markdown` 文件，或打开文件夹作为工作区；也可以将文件或文件夹拖入窗口。进入编辑模式后，使用保存按钮或 `Ctrl/Cmd + S` 写回文件。

### 仅在浏览器中预览界面

```bash
pnpm dev
```

访问 <http://localhost:1420>，可从欢迎页浏览内置示例文档，也可导入 Markdown 文件。

> 浏览器模式使用内存文件系统，是界面开发与测试替身，不是完整桌面应用。导入的是文件副本，点击「保存」只更新内存，不会回写原文件；刷新页面会丢失内存中的修改。本地图片使用透明占位图，文件变更也由替身模拟，不能据此验证桌面端图片加载或系统文件监听。选择文件夹依赖浏览器的目录选择能力。

## 核心功能

以下描述对应当前代码中的能力，不代表这些能力已在所有目标平台完成验收。

| 功能 | 当前实现 |
|---|---|
| 打开本地文档 | 系统文件选择框、工作区文件树、拖放；支持 `.md` / `.markdown`，扩展名不区分大小写 |
| 工作区 | 递归展示 Markdown 文件及包含它们的目录，文件变更后防抖刷新 |
| Markdown 阅读 | 表格、删除线、只读任务列表、脚注、定义列表和自动链接。原始 HTML 以文本显示 |
| 代码高亮 | 使用 highlight.js 的 common 语言子集，未识别的代码按纯文本显示 |
| 流程图预览 | 在视图模式下渲染 `mermaid` 代码块，也能识别未标注语言且以 `flowchart TD`、`graph LR` 等方向声明开头的流程图。渲染失败时保留源码 |
| 图片与链接 | Markdown 图片语法支持授权范围内的本地相对路径图片和 HTTPS 图片；相对 Markdown 链接在应用内打开，页内锚点可跳转 |
| 标题大纲 | 视图与编辑模式均可使用，点击标题定位到对应位置 |
| 侧栏宽度 | 拖动文件树或大纲与正文之间的分界线调整宽度，最小宽度为 180 像素。左右侧栏分别记住宽度，双击分界线恢复默认宽度 |
| 源码编辑 | CodeMirror 6 提供语法高亮、撤销/重做和当前文档内搜索；切回视图可预览当前草稿，无需先保存 |
| 保存保护 | 标记未保存修改；切换文档或关闭窗口前提供「保存 / 不保存 / 取消」；保存时保留 LF / CRLF 风格与 UTF-8 BOM |
| 外部修改处理 | 无本地草稿时自动重载；有草稿时提示选择「重新加载」或「保留我的修改」；文件被移动或删除时提示 |
| 最近文件与会话 | 最近文件最多保留 10 项；启动时尝试恢复上次工作区与文档，已不存在的路径会被跳过 |
| 外观与窗口 | 中文界面，跟随系统 / 浅色 / 深色主题；桌面端使用窗口状态插件记住尺寸与位置 |
| 应用内更新 | 启动时在后台检查 GitHub Release 上的新版本并预先下载，下载后提示重启安装；工具栏可手动检查 |

外部网页链接交给系统浏览器，`mailto:` / `tel:` 链接交给系统对应的处理程序，应用窗口不用于浏览外部网页。

### 常用快捷键

| 操作 | Windows | macOS |
|---|---|---|
| 打开文件 | `Ctrl + O` | `Cmd + O` |
| 打开文件夹 | `Ctrl + Shift + O` | `Cmd + Shift + O` |
| 切换视图 / 编辑模式 | `Ctrl + E` | `Cmd + E` |
| 保存 | `Ctrl + S` | `Cmd + S` |

## 技术栈

| 层次 | 技术 |
|---|---|
| 桌面外壳 | Tauri 2、Rust（2024 edition）；Windows 使用 WebView2，macOS 使用 WKWebView |
| 前端 | React 19、TypeScript 6、Vite 8 |
| 编辑器 | CodeMirror 6 |
| Markdown 渲染 | markdown-it、任务列表 / 脚注 / 定义列表插件、DOMPurify、highlight.js、Mermaid |
| 状态与边界校验 | Zustand 5、Zod 4 |
| 原生能力 | 自定义 Rust 文件 IO 命令、notify 文件监听，以及 dialog、store、opener、window-state 插件 |
| 测试 | Vitest、Testing Library、jsdom、Playwright、Rust 内置测试与 tempfile |

应用按领域组织：`src/document/` 管理文档状态与保存，`src/workspace/` 管理文件树，`src/viewer/` 与 `src/editor/` 分别负责阅读和编辑。`src/platform/` 提供统一平台接口及 Tauri / 浏览器两个实现；原生文件操作位于 `src-tauri/src/`。

前端依赖版本见 `package.json` 与 `pnpm-lock.yaml`，Rust 依赖见 `src-tauri/Cargo.toml`。

## 开发环境

| 组件 | 要求与说明 |
|---|---|
| Node.js | 项目声明 `>=22.12.0`；完整开发与测试建议使用 **22.x 的 22.22.2 或更新版本**，或 **24.x 的 24.15.0 或更新版本**，以满足当前锁定的 jsdom 测试依赖 |
| pnpm | **11.1.3**，与 `package.json` 的 `packageManager` 一致 |
| Rust / Cargo | 使用支持 Rust 2024 edition 的 stable 工具链。技术文档建议以 `>=1.94` 为环境基线；仓库未固定工具链或声明 `rust-version`，最低可用版本尚未验证 |
| Windows 原生工具 | Visual Studio C++ Build Tools，包含 C++ 桌面开发工具与 Windows SDK；运行应用需要 WebView2 Runtime |
| macOS 原生工具 | Xcode Command Line Tools；当前应用配置的最低系统版本为 **macOS 13.0** |

当前锁定的 `jsdom@31.0.1` 声明 Node.js 范围为 `^22.22.2 || ^24.15.0 || >=26.0.0`，因此只满足项目声明的 Node.js 最低版本，不一定足以运行测试。

仅开发浏览器界面、运行前端检查时无需 Rust 和原生构建工具；运行 Rust 检查或桌面应用则需要相应平台的工具链。原生依赖安装可参考 [Tauri 2 环境准备](https://v2.tauri.app/start/prerequisites/)。

推荐 IDE 为 [VS Code](https://code.visualstudio.com/)，配合 [Tauri 扩展](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) 与 [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)。

## 常用命令

以下命令均在仓库根目录执行。

| 命令 | 用途 |
|---|---|
| `pnpm install` | 安装前端及 Tauri CLI 依赖 |
| `pnpm dev` | 启动浏览器预览模式，不启动 Rust 外壳 |
| `pnpm tauri dev` | 启动桌面开发模式，自动启动前端开发服务器 |
| `pnpm build` | 先执行 TypeScript 类型检查，再构建前端至 `dist/`；不生成桌面安装包 |
| `pnpm preview` | 预览已构建的前端，仍使用浏览器替身，不启动桌面应用 |
| `pnpm tauri build` | 构建当前平台的桌面应用与安装包，自动先执行 `pnpm build` |
| `pnpm release --notes <发布说明>` | 构建、签名并发布到 GitHub Release，供应用内更新使用；需要 `TAURI_SIGNING_PRIVATE_KEY` |
| `pnpm typecheck` | 检查应用及构建/测试配置的 TypeScript 类型 |
| `pnpm test` | 单次运行 Vitest 单元与组件测试 |
| `pnpm test:watch` | 以监听模式运行 Vitest |
| `pnpm test:coverage` | 运行 Vitest、生成覆盖率报告，并检查已配置的覆盖率阈值 |
| `pnpm test:rust` | 通过 Cargo 运行 Rust 测试 |
| `pnpm clippy` | 对 Rust 所有 target 执行 Clippy，将告警视为错误 |
| `pnpm fmt` | 检查 Rust 格式，**不会自动修改文件** |
| `pnpm e2e` | 运行 Playwright 浏览器端到端测试；首次运行前执行 `pnpm exec playwright install chromium` |

## 测试与质量门禁

### 已配置的检查

| 检查 | 命令与要求 |
|---|---|
| TypeScript | `pnpm typecheck`；启用 `strict`、`noUncheckedIndexedAccess`、`verbatimModuleSyntax` 等检查 |
| 前端单元 / 组件测试 | `pnpm test`；测试位于 `src/` 下的 `*.test.ts` / `*.test.tsx`，使用 jsdom 和平台替身 |
| 前端覆盖率 | `pnpm test:coverage`；V8 覆盖率的**行、函数、分支、语句四项均要求 ≥80%** |
| Rust 测试 | `pnpm test:rust`；核心用例位于 `src-tauri/src/tests/`，涉及真实文件 IO 与 notify 的用例使用临时目录 |
| Rust lint | `pnpm clippy`；`cargo clippy --all-targets -- -D warnings` |
| Rust 格式 | `pnpm fmt`；`cargo fmt --check` |
| 前端生产构建 | `pnpm build`；类型检查与 Vite 构建 |

建议在交付变更前运行以下检查；其中覆盖率命令已包含一次前端测试运行。

```bash
pnpm typecheck
pnpm test:coverage
pnpm test:rust
pnpm clippy
pnpm fmt
pnpm build
```

### 验证范围

- `pnpm test:coverage` 检查前端四项覆盖率门禁；Rust 侧目前未配置覆盖率门禁。
- `pnpm e2e` 覆盖打开示例、文件树、切换模式、保存读回、外部改写冲突和主题。它使用浏览器替身，不替代桌面端对话框、资源协议和系统监听测试。
- Windows 已在开发窗口验证原生文件与文件夹选择；在使用隔离设置的 Release 窗口复验了会话恢复、本地图片、编辑保存、外部修改和关闭确认。当前未接入 ESLint / Prettier，`pnpm fmt` 仅检查 Rust。
- [桌面构建工作流](.github/workflows/desktop.yml) 配置了 Windows 与 macOS 的测试和打包。工作流配置不代表各平台已完成安装与运行验收。

## Windows / macOS 构建

### Windows

在 Windows 上准备好 Node.js、pnpm、Rust、C++ 构建工具和 WebView2，然后运行：

```powershell
pnpm install --frozen-lockfile
pnpm tauri build --no-bundle
```

可直接运行 `src-tauri/target/release/arimark.exe`，它需要系统已安装 WebView2 Runtime。如需生成 NSIS 安装程序，运行 `pnpm tauri build --bundles nsis`，产物位于 `src-tauri/target/release/bundle/nsis/`。首次打包可能需要从 GitHub 下载 NSIS。

安装后，AriMark 会出现在 `.md` 和 `.markdown` 的「打开方式」中。如果 Windows 已为该扩展名选择其他默认应用，右键文件，选择「打开方式」→「选择其他应用」→「AriMark」→「始终」。双击文档时，AriMark 会打开该文件，应用已运行时会复用现有窗口。

### 发布新版本与自动更新

应用内更新以 GitHub Release 为更新源：启动约两秒后在后台读取最新 Release 中的 `latest.json`，发现更新的版本就下载安装包，并用内置的公钥校验签名。下载完成后出现提示条，什么时候「安装并重启」由用户决定；文档有未保存的修改时，安装前会先询问。工具栏最右侧的按钮可以手动检查更新，同一个对话框里可以关闭启动时的自动检查。

发布新版本：

1. 统一版本号：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`，以及本文开头标注的当前版本。
2. 写一份面向用户的发布说明（Markdown）。
3. 把签名私钥（内容或文件路径）设为 `TAURI_SIGNING_PRIVATE_KEY`。PowerShell 中可执行 `$env:TAURI_SIGNING_PRIVATE_KEY = "$env:USERPROFILE\.tauri\arimark-updater.key"`。
4. 运行 `pnpm release --notes <发布说明>`。

`pnpm release` 会确认工作区干净且已推送，构建安装包并核对签名里的密钥编号和版本，生成 `latest.json`。上传安装包、`.sig` 和 `latest.json` 后公开发布，再从 GitHub 下载安装包核对文件内容。

签名私钥不在仓库里，生成于 `~/.tauri/arimark-updater.key`。**私钥丢失后，已安装的应用将无法再接受任何新版本**，请另行备份。

Windows x64 的 NSIS 安装版支持应用内更新。`latest.json` 取自最新发布的 Release，请按版本顺序发布。0.2.1 更换了更新签名密钥。使用 0.2.0 或更早版本的用户需要[手动安装一次 0.2.1](https://github.com/mofishless/AriMark/releases/tag/v0.2.1)，之后可以在应用内更新。

### macOS

**macOS 原生构建与平台行为只能在 macOS CI runner 或真实 macOS 环境中验证，不能在 Windows 上完成验证。** Windows 上的 `pnpm build` 只检查并构建前端，不能验证 WKWebView、macOS 文件监听、原生打包、签名或公证。

在 Mac 上运行：

```bash
pnpm install --frozen-lockfile
APPLE_SIGNING_IDENTITY=- pnpm tauri build --bundles dmg
```

- 当前配置的最低系统版本为 macOS 13.0；磁盘映像通常位于 `src-tauri/target/release/bundle/dmg/`。
- CI 配置构建 Apple Silicon 与 Intel 通用 `.dmg`，并采用 ad-hoc 签名，不执行公证。macOS 构建和真机运行尚未验证。

## 已知限制

- **文件类型与大小**：桌面端支持 UTF-8（可带 BOM）的 `.md` / `.markdown` 文件，读取和保存上限均为 **10 MiB**；不支持 GBK / GB18030。大小上限不是大文档性能保证。
- **工作区规模与筛选**：最多遍历 **20,000 个条目**，预算包括访问到的非 Markdown 条目，而不仅是最终显示的文件。跳过名称以 `.` 开头的条目、`node_modules` 和符号链接，不展示没有 Markdown 后代的目录；无法读取的子目录会被跳过。
- **图片路径**：使用 Markdown 的 `![]()` 语法插入图片；原始 HTML 标签不会渲染。本地图片须位于已授权的资源目录范围；远程图片只支持 HTTPS。
- **文本格式**：保留 LF / CRLF 风格和 BOM，但混合换行会统一为检测到的风格，单独的 CR 会归一化，不保证原始文件逐字节不变。
- **单文档工作流**：不支持多标签页；一次拖入多个路径时，仅处理第一个路径。
- **没有自动保存或草稿持久化**：会话恢复记录的是路径，不是未保存内容；异常退出后不提供草稿恢复。文件被删除后，可在继续编辑产生修改后保存以重新创建，前提是原父目录仍存在且可写。
- **本期未提供**：所见即所得编辑、分屏与同步滚动、公式、新建 / 重命名 / 删除文件、另存为、PDF / HTML 导出、工作区全文搜索及 macOS 系统文件关联。
- **验证范围有限**：浏览器替身测试不覆盖原生对话框、真实资源协议、系统文件监听或安装包；macOS 兼容性必须按上述方式另行验证。
- **应用内更新的范围**：目前只有 Windows x64，且需要能访问 GitHub；检查或下载失败时不会打扰使用，手动检查会显示原因。macOS 的应用内更新尚未提供。

## 安全说明

### 不可信 Markdown 的渲染

渲染管线为 `markdown-it → DOMPurify → 页面`。文档中的原始 HTML 会显示为文本，不参与页面布局或链接处理；渲染器生成的 HTML 仍会经过净化。生产包通过 CSP 限制脚本、连接与资源来源；Rust 侧的导航守卫仅放行应用入口。

这些是当前实现的防护机制，不等于已经完成全面安全审计，也不应被理解为对任意恶意内容的绝对安全保证。开发服务器模式不等同于生产包的 CSP 环境。

### 本地文件与资源授权的边界

- 文档读写走自定义 Rust 命令，不向前端提供通用文件系统插件；文档命令检查绝对路径、规范化路径和 Markdown 文件类型，读取时检查大小与 UTF-8 编码。IPC 返回值与设置数据使用 Zod 校验。
- Tauri asset 资源协议的静态 scope 为空，读取文档后递归授权其父目录，打开工作区后递归授权工作区根目录，用于加载本地图片。**这是目录级资源授权，不是仅针对单张图片的授权。**
- 资源 scope 在一次运行内只增不减，切换或关闭文档不会撤销先前目录的授权；重启后清空，恢复会话时重新加入所需范围。
- **asset scope 不等于 Rust 文档 IO 的目录沙箱。** 当前自定义命令没有维护「用户已授权目录」白名单，不能把它描述为只能读写用户主动选择的目录。建议使用独立文档目录，不依赖该机制隔离敏感文件。

### 网络、存储与保存

- 文档中的 HTTPS 远程图片可以发起网络请求；外部链接可调用系统处理程序。因此「本地优先」不等于「绝不联网」。阅读敏感文档时应留意其中的远程资源。
- 应用更新只从 GitHub Release 读取更新清单并下载安装包，地址均为 HTTPS；安装前用内置公钥校验签名，签名不符不会安装。签名私钥不在仓库中。
- 桌面端将主题、最近文件和上次会话路径写入本地设置存储；浏览器模式使用 `localStorage`。这些记录包含本地路径，当前未配置加密存储。
- 保存使用同目录临时文件、`sync_all` 和重命名替换，并对部分 Windows 共享冲突进行有限重试。保存是条件写入：替换文件前会校验磁盘内容版本（SHA-256），与打开或上次确认时的版本不符则拒绝写入并提示冲突，因此不会覆盖外部程序较新的修改。Windows 保存不保留原文件单独设置的访问控制列表（ACL）；对共享目录中的敏感文件，应先确认目录权限并保留备份。
- 外部修改提示不是文件锁或自动合并机制。「保留我的修改」只针对横幅展示时确认的那个磁盘版本；此后磁盘若再变化，保存仍会被拒绝并重新提示。Windows 窗口已禁用 WebView2 的浏览器加速键（F5 / Ctrl+R），避免刷新页面丢失未保存的修改。重要文件建议另有备份或版本管理。

## 项目文档

- [产品需求](docs/prd.md)：定位、需求、非目标与验收标准。
- [架构设计](docs/architecture.md)：分层、平台适配及技术选择。
- [系统设计](docs/system-design.md)：IPC、状态机、监听、文本格式与安全设计。
- [技术文档](docs/tech-doc.md)：开发环境、命令、测试策略与后续路线。

设计文档包含目标与规划；若与当前实现不一致，以源码、实际配置和可复现的验证结果为准。
