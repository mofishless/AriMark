# AriMark 任务清单

> 配套文档：[产品需求](./prd.md) · [架构设计](./architecture.md) · [系统设计](./system-design.md) · [技术文档](./tech-doc.md)

## P0 工程底座

- [x] Tauri 2 + React + TypeScript + pnpm 工程与依赖锁定
- [x] Windows / macOS 窗口、CSP、资源协议配置与插件权限
- [x] Vitest + jsdom + Testing Library
- [x] 产品需求、架构、系统设计与技术文档
- [ ] ESLint / Prettier 配置（被本机的 config-protection 钩子拦截，未修改钩子）

## P1 Rust 文件访问

- [x] 类型化错误、绝对路径校验与路径规范化
- [x] UTF-8 Markdown 读写、10 MiB 字节限制和同目录原子替换
- [x] 工作区列举、规范化根目录、路径探测
- [x] 文件监听的整体替换、事件去重、前端刷新
- [x] 插件、IPC 命令与窗口导航白名单

## P2 平台适配与文档状态

- [x] Tauri 桥接（动态导入）、Zod IPC 校验、浏览器内存替身
- [x] LF / CRLF 与 UTF-8 BOM 处理
- [x] 打开、编辑、保存、切换与关闭时的未保存确认
- [x] 外部修改自动重读、冲突通知与文件删除提示

## P3 阅读与编辑界面

- [x] Markdown 渲染、相对图片与文档链接、原始 HTML 以文本显示
- [x] 共用标题索引、可跳转大纲、CodeMirror 源码编辑
- [x] 打开文件与文件夹、拖放、文件树、快捷键
- [x] 中文界面、浅色 / 深色 / 跟随系统、最近文件与会话恢复

## P4 验证与交付

- [x] TypeScript 检查、Vite 生产构建、前端单元与集成覆盖率四项 ≥ 80%
- [x] Playwright 关键流程（Chromium 浏览器替身）
- [x] Windows 上的 Rust 格式、Clippy 与测试
- [x] Windows 实机冒烟：开发窗口的原生对话框及隔离 Release 窗口的读写、图片与关闭确认
- [x] Windows Release 可执行文件、Windows 与 macOS GitHub Actions 构建配置、README
- [x] 完成本机 NSIS 打包
- [ ] 在 macOS 实际运行构建流程并验收 WKWebView、原生对话框与文件监听

## P5 应用内更新

- [x] 基于 GitHub Release 的更新检查、下载与签名校验，`pnpm release` 发布流程
- [x] 未保存修改的安装前确认、自动检查开关、手动检查入口
- [ ] macOS 的应用内更新

资源授权和文件权限的已知边界见 [README 安全说明](../README.md#安全说明)。
