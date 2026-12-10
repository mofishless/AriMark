# AriMark 系统设计

> 配套文档：[产品需求](./prd.md) · [架构设计](./architecture.md) · [技术文档](./tech-doc.md) · [任务清单](./task-list.md)

## 1. IPC 契约

前端通过 `invoke` 调用 Rust command。所有结构体字段使用 camelCase。

| 调用 | 返回 | 说明 |
|---|---|---|
| `read_document({ path })` | `{ path, name, text, modifiedAt, size, revision }` | 读取文档；同时把文档所在目录递归加入 asset scope。`revision` 是磁盘原始字节的 SHA-256（十六进制），作为版本标识 |
| `write_document({ path, text, expectedRevision })` | `{ path, modifiedAt, size, revision }` | 条件写入：先写临时文件 → fsync → 校验磁盘版本仍为 `expectedRevision` → 重命名覆盖。`expectedRevision` 为 `null` 表示只允许创建尚不存在的文件；版本不符返回 `documentChanged`，不覆盖磁盘内容 |
| `list_workspace({ root })` | `{ root, entries: FileEntry[] }` | 规范化后的根目录与文件树；前端用该根目录比对文件变更事件 |
| `inspect_path({ path })` | `{ kind, isMarkdown }` | 判断路径是文件、目录还是不存在 |
| `set_watches({ watches })` | `void` | 整体替换监听集合 |
| 事件 `fs-change` | `{ path }` | 受影响条目的绝对路径 |

`FileEntry = { name, path, kind: 'file' | 'directory', children? }`，`WatchRequest = { path, recursive }`。

命令失败时 reject 出 `{ code, message }`，`code` 取值：
`invalidPath`、`notFound`、`unsupportedType`、`isDirectory`、`notDirectory`、`notUtf8`、`tooLarge`、`tooManyEntries`、`permissionDenied`、`documentChanged`、`io`。

限制：文档读取和保存的上限均为 10 MiB，按 UTF-8 字节计（含 BOM）；支持 `.md` / `.markdown`。工作区遍历上限为 20,000 个条目（含扫描到的非 Markdown 文件）。文件树只显示 Markdown 文件及包含这些文件的目录；无法读取的子目录会被跳过，根目录不可读时返回错误。

## 2. 文档状态机

状态机是纯函数 `reduceDocument(session, event) → session`，位于 `src/document/documentSession.ts`。

```
             load-started
   closed ───────────────▶ loading ──load-succeeded──▶ open
     ▲                       │                          │  │
     │                 load-failed                edited │  │ save-started
     └───────────────────────┘                          ▼  ▼
                                                   draftText≠null  saving=true
```

会话中与「修改」相关的字段：

| 字段 | 含义 |
|---|---|
| `savedText` | 基线：上次从磁盘加载、或上次保存成功时的文本（换行已归一为 LF） |
| `draftText` | 当前草稿；为 `null` 表示与基线一致（干净） |
| `externalChange` | `null` / `'modified'` / `'deleted'`，磁盘上发生了与本地修改冲突的变化 |
| `diskRevision` | 基线对应的磁盘字节版本；`null` 表示磁盘上没有该文件，下次保存只允许创建。保存时作为 `expectedRevision` 传给 Rust |
| `conflictRevision` | 冲突横幅展示给用户时的磁盘版本；「保留我的修改」把它采纳为新的 `diskRevision` |
| `generation` | 每次打开新文档递增，用于丢弃过期的异步结果 |

### 关键规则

1. **过期的异步结果一律丢弃。** `load-succeeded`、`save-succeeded` 等事件都带着发起时的 `generation`，与当前值不一致则状态不变。
   这解决了「加载途中切换文件」「保存途中切换文件」的竞态。
2. **用实际写入的文本更新保存基线。** 若当前显示的文本与新基线不同（包括保存途中撤回到旧基线），保留草稿。为切换文件或关闭窗口发起保存时，只要仍有草稿，就继续停留在当前文档。
3. **是否发生外部修改，由磁盘字节版本（`revision`）决定，而不是由文件事件或规范化文本决定。** `fs-change` 只用来触发一次重新读取；读到的 `revision` 与 `diskRevision` 相同就什么都不做——即使仅 BOM 或换行风格变化（规范化文本相同）也能识别为版本变化。
   应用自己保存文件也会产生 `fs-change`，此时读到的 `revision` 恰好等于保存成功时记录的新版本，因此天然不会被误报，不依赖时间窗或 mtime。
4. **保存是条件写入。** 保存请求携带 `expectedRevision`；Rust 在替换文件前校验磁盘版本，不符则返回 `documentChanged`、不覆盖磁盘内容。前端随即退出保存状态、重新读取磁盘归类冲突。因此即使文件事件迟到或丢失，也不会覆盖外部程序的修改。
   「保留我的修改」只采纳用户在横幅上确认过的那个版本（`conflictRevision`）；此后磁盘若再变化，下一次保存仍会被拒绝并重新提示。存在未处理的 `modified` 冲突时保存被挡下，先在横幅上做出选择。
   残余风险（显式接受）：校验通过到重命名替换之间存在毫秒级窗口，此刻恰好在磁盘上完成「写入并立即释放句柄」的外部修改仍可能被覆盖。这是不使用操作系统文件锁时的原语限制；Windows 上若外部写者仍持有句柄，重命名的共享冲突重试会重新校验并拒绝。
5. **保存过程中到达的磁盘事件延后处理。** IO 编排层会等正在进行的保存结束后再重新读取，避免基线更新前后的短暂窗口造成误判。
6. **同一文件重复打开不重新加载**，避免打断正在进行的编辑。

路径比较统一经过 `pathKey()`：分隔符归一为 `/`，Windows 路径额外转为小写（文件系统不区分大小写），macOS 路径保持原样。

## 3. 文件监听

前端根据当前状态计算监听集合（`watches.ts`），交给 `set_watches` 整体替换：

- 当前文档的**父目录**，非递归。监听父目录而不是文件本身，是因为「写临时文件 + 重命名」的保存方式会替换文件实体，文件级监听会失效。
- 工作区根目录，递归（用于刷新文件树）。若文档就在工作区内，父目录已被覆盖，不重复添加。

Rust 侧在一个约 200ms 的时间窗内按路径去重后发出 `fs-change`；前端再做一次防抖，然后：
路径等于当前文档 → 触发文档的磁盘检查；路径位于工作区内 → 刷新文件树。

## 4. 文本编解码

磁盘上的原始文本与编辑器内部文本之间有一层转换（`documentText.ts`）：

- 读取：去掉 UTF-8 BOM，`\r\n` 与 `\r` 统一为 `\n`，并记录原有的换行风格。
- 写入：按记录的换行风格与 BOM 还原。

因此重新保存不会改变文件的换行符，也不会丢失 BOM。

## 5. 安全设计

### 5.1 渲染不可信内容

Markdown 文件可能来自任何地方，一律视为不可信输入。渲染管线：

```
Markdown 源文本
  → markdown-it（原始 HTML 当作文本；把 Markdown 相对链接与图片解析为类型化目标）
  → 生成的 HTML 字符串
  → DOMPurify 净化（放行图片所需的 asset: 资源协议）
  → 供阅读视图显示的净化结果
```

URL 在进入 DOMPurify **之前**就已经被解析成明确的几种类型（外部链接、本地图片、站内文档、页内锚点、不支持），
不支持的 URL 直接去掉 `href` / `src`。链接点击由容器统一拦截，不使用浏览器的默认跳转。

### 5.2 Tauri 权限

- **CSP 与导航**：生产构建的脚本限制为同源，`connect-src` 限制为 IPC；图片可从资源协议等配置允许的来源加载。Rust 侧限制主窗口导航，外部网页链接交给系统浏览器。
- **插件权限**：文件选择框只开 `allow-open`，打开器只开默认范围内的 URL。窗口操作额外开启 `destroy`（关闭守卫放行后关闭窗口）与 `set-title`。
- **asset scope**：静态范围为空。文档读取或工作区列举成功后，Rust 授权文档父目录或工作区根目录，用于加载本地图片。这是运行时的目录级资源授权，不等于文档读写沙箱。
- **文件命令**：文档读写由 Rust 自定义命令完成，检查绝对路径、规范化路径及 Markdown 文件类型。路径和文件类型校验与证明用户授权是两回事。

### 5.3 保存的原子性

写入目标目录下的临时文件，`sync_all` 后重命名覆盖目标。替换前发生错误时会尝试清理临时文件，不会覆盖原文件。Windows 不保留目标文件单独设置的 ACL；该机制也不替代备份。

### 5.4 应用更新

- **更新源**：GitHub 上最新发布的 Release 中的 `latest.json`，由 `scripts/release.mjs` 在发布时生成。清单给出新版本号、发布说明和各平台的下载地址与签名。
- **签名校验**：公钥内置在应用中，安装包由发布时的私钥签名。更新插件下载后先校验签名，不符则不会进入安装。
- **安装由用户触发**：启动后的后台检查只做到下载为止，之后用提示条通知。点击「安装并重启」才调用安装；此时先走与关闭窗口相同的未保存确认，并立即写入待保存的设置，然后由插件启动安装程序并结束当前进程。
- **失败处理**：后台检查失败时保持安静，留到下次启动或手动检查；手动流程按出错的步骤重试，不重复已经完成的下载。
- **可关闭**：「启动时自动检查并下载更新」保存在设置里，关闭后只保留手动检查。

## 6. 平台差异处理

| 差异 | 处理方式 |
|---|---|
| 路径语法 | `shared/paths.ts` 根据路径自身的写法（盘符、反斜杠）决定按 Windows 还是 POSIX 规则处理，不依赖运行环境判断 |
| `\\?\` 前缀 | Rust 侧统一用 `dunce::canonicalize`，返回给前端的路径不带前缀 |
| 图片 URL | Windows 为 `http://asset.localhost/...`，macOS 为 `asset://localhost/...`；CSP 两种都放行，前端统一用 `convertFileSrc` 生成 |
| 修饰键 | Windows 用 `Ctrl`，macOS 用 `Cmd` |
| 文件系统事件 | macOS 的 FSEvents 有延迟且会合并事件；Windows 一次保存会产生多条事件。两侧统一经过时间窗去重 + 前端防抖 |
| 文件被占用 | Windows 上读写遇到共享冲突时短暂重试 |
| 系统字体 | 字体栈同时包含 Windows（微软雅黑、等宽字体）与 macOS（PingFang SC、SF Mono）的字体 |
