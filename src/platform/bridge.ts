/**
 * 平台适配层接口。
 *
 * 应用的其余部分只依赖这里声明的接口，不知道自己运行在 Tauri 还是浏览器里。
 * 两个实现：`tauri/bridge.ts`（桌面应用）与 `browser/bridge.ts`（开发预览与测试）。
 */

export interface DocumentSnapshot {
  /** 规范化的绝对路径 */
  path: string;
  /** 含扩展名的文件名 */
  name: string;
  /** 磁盘上的原始文本（可能带 BOM 与 CRLF） */
  text: string;
  /** 修改时间，Unix 毫秒时间戳 */
  modifiedAt: number;
  /** 字节数 */
  size: number;
  /** 磁盘原始字节的版本标识（桌面端为 SHA-256）；保存时用于条件写入 */
  revision: string;
}

export interface DocumentMeta {
  path: string;
  modifiedAt: number;
  size: number;
  revision: string;
}

export interface FileEntry {
  name: string;
  path: string;
  kind: "file" | "directory";
  /** 仅目录有 */
  children?: FileEntry[];
}

export interface WorkspaceListing {
  /** 规范化后的绝对路径。之后的路径比较都应以它为准，而不是用户当初选中的那个写法 */
  root: string;
  entries: FileEntry[];
}

export type PathKind = "file" | "directory" | "missing";

export interface PathInfo {
  kind: PathKind;
  isMarkdown: boolean;
}

export interface WatchRequest {
  path: string;
  recursive: boolean;
}

export interface FileChangeEvent {
  /** 受影响条目的绝对路径 */
  path: string;
}

export type FileChangeHandler = (event: FileChangeEvent) => void;
export type OpenPathsHandler = (paths: readonly string[]) => void;
/** 返回 true 表示允许关闭，false 表示阻止关闭 */
export type CloseGuard = () => boolean | Promise<boolean>;
export type Unsubscribe = () => void;

/** 检查更新发现的新版本 */
export interface AvailableUpdate {
  version: string;
  /** 发布说明（Markdown），没有则为空字符串 */
  notes: string;
  /** 发布时间（RFC 3339），没有则为 null */
  date: string | null;
}

/** 检查更新的结果：已是最新、有新版本，或当前环境不支持自动更新 */
export type UpdateCheckResult =
  | { kind: "up-to-date"; currentVersion: string | null }
  | { kind: "available"; currentVersion: string | null; update: AvailableUpdate }
  | { kind: "unsupported" };

export interface DownloadProgress {
  /** 已下载的字节数 */
  downloaded: number;
  /** 安装包的总字节数；服务器没有给出时为 null */
  total: number | null;
}

export interface PlatformBridge {
  readonly kind: "tauri" | "browser";

  /**
   * 可供直接打开的示例内容。
   * 桌面应用没有（用户打开自己的文件）；浏览器预览模式下提供一组内置的示例文档。
   */
  readonly demo: { label: string; root: string } | null;

  readDocument(path: string): Promise<DocumentSnapshot>;
  /** 只保存到预期的磁盘版本；null 表示只允许创建不存在的文件。 */
  writeDocument(path: string, text: string, expectedRevision: string | null): Promise<DocumentMeta>;
  /** 列出文件夹下的 Markdown 文件树，同时给出规范化后的根目录 */
  listWorkspace(root: string): Promise<WorkspaceListing>;
  inspectPath(path: string): Promise<PathInfo>;
  /** 整体替换当前的文件监听集合 */
  setWatches(watches: readonly WatchRequest[]): Promise<void>;
  onFileChange(handler: FileChangeHandler): Promise<Unsubscribe>;
  /** 用户把文件或文件夹拖入窗口 */
  onOpenPaths(handler: OpenPathsHandler): Promise<Unsubscribe>;
  onSystemOpen(handler: () => void): Promise<Unsubscribe>;
  takeSystemOpenPath(): Promise<string | null>;

  pickDocument(): Promise<string | null>;
  pickFolder(): Promise<string | null>;

  /** 把本地文件的绝对路径转换成可以在页面中加载的 URL（用于显示图片） */
  toAssetUrl(path: string): string;
  /** 用系统浏览器打开外部链接 */
  openExternal(url: string): Promise<void>;
  setTitle(title: string): Promise<void>;
  /** 窗口即将关闭时调用 `guard`；返回的函数用于取消监听 */
  onCloseRequested(guard: CloseGuard): Promise<Unsubscribe>;

  /** 向更新源查询有没有新版本 */
  checkForUpdate(): Promise<UpdateCheckResult>;
  /** 下载最近一次检查到的更新 */
  downloadUpdate(onProgress: (progress: DownloadProgress) => void): Promise<void>;
  /** 安装已下载的更新。Windows 上安装程序启动后应用会退出，并由安装程序重新启动 */
  installUpdate(): Promise<void>;
  /** 重新启动应用：macOS / Linux 上安装完成后调用，新版本才会生效 */
  relaunch(): Promise<void>;

  loadSettings(): Promise<unknown>;
  saveSettings(settings: unknown): Promise<void>;
}
