/**
 * 浏览器环境下的替身实现。
 *
 * 用一个内存文件系统模拟 Rust 侧的行为（包括错误码与「保存后触发文件变更事件」），
 * 让界面开发、单元测试和端到端测试在没有桌面外壳时也能跑通完整流程。
 */

import { isMarkdownPath } from "../../shared/paths";
import { reportError } from "../../shared/report";
import type {
  CloseGuard,
  DocumentMeta,
  DocumentSnapshot,
  DownloadProgress,
  FileChangeHandler,
  OpenPathsHandler,
  PathInfo,
  PlatformBridge,
  Unsubscribe,
  WatchRequest,
  WorkspaceListing,
} from "../bridge";
import { DEMO_ROOT, demoFiles } from "./demoFiles";
import { isWatchedPath, MemoryFileSystem, type StoredFile } from "./memoryFs";

export interface AriMarkTestApi {
  /** 模拟外部程序写入文件；和真实环境一样会触发文件变更事件 */
  writeFile(path: string, text: string): Promise<void>;
  /** 模拟外部程序删除文件 */
  deleteFile(path: string): Promise<void>;
  /** 模拟用户把文件或文件夹拖入窗口 */
  dropPaths(paths: readonly string[]): Promise<void>;
  listFiles(): string[];
}

export interface BrowserBridge extends PlatformBridge {
  /** 移除挂载在 window 上的监听器与测试钩子 */
  dispose(): void;
}

export interface BrowserBridgeOptions {
  /** 初始文件；默认使用内置的示例文档 */
  files?: Record<string, string>;
  /** 模拟 IO 延迟（毫秒） */
  latencyMs?: number;
}

declare global {
  interface Window {
    __arimarkTest?: AriMarkTestApi;
  }
}

const SETTINGS_KEY = "arimark.settings";
const UPLOAD_DIR = "/打开的文件";

/** 1×1 的透明 GIF：浏览器替身没有真实的本地图片，用它占位 */
const PLACEHOLDER_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/** 浏览器预览没有桌面外壳，替换不了应用本身 */
async function rejectUpdate(): Promise<never> {
  throw new Error("浏览器预览不支持自动更新");
}

export function createBrowserBridge(options: BrowserBridgeOptions = {}): BrowserBridge {
  const fs = new MemoryFileSystem(options.files ?? demoFiles);
  const fileChangeHandlers = new Set<FileChangeHandler>();
  const openPathsHandlers = new Set<OpenPathsHandler>();
  /** dispose 时需要逐个执行的清理函数 */
  const disposers: Unsubscribe[] = [];
  let watches: readonly WatchRequest[] = [];

  const emitChange = (path: string): void => {
    if (isWatchedPath(path, watches)) {
      fileChangeHandlers.forEach((handler) => handler({ path }));
    }
  };
  const picker = createPicker(fs);
  track(registerDragDrop(picker.importFiles, openPathsHandlers), disposers);

  const bridge: BrowserBridge = {
    kind: "browser",
    demo: { label: "浏览内置的示例文档", root: DEMO_ROOT },

    readDocument: async (path): Promise<DocumentSnapshot> => {
      await delay(options.latencyMs);
      const { path: resolved, file } = fs.read(path);
      return toDocumentSnapshot(resolved, file);
    },

    writeDocument: async (path, text, expectedRevision): Promise<DocumentMeta> => {
      await delay(options.latencyMs);
      const { path: resolved, file } = fs.write(path, text, expectedRevision);
      emitChange(resolved);
      return toDocumentMeta(resolved, file);
    },

    listWorkspace: async (root): Promise<WorkspaceListing> => {
      await delay(options.latencyMs);
      return { root, entries: fs.list(root) };
    },

    inspectPath: async (path): Promise<PathInfo> => {
      await delay(options.latencyMs);
      return fs.inspect(path);
    },

    setWatches: async (next) => {
      watches = next;
    },

    onFileChange: (handler) => subscribe(fileChangeHandlers, handler, disposers),
    onOpenPaths: (handler) => subscribe(openPathsHandlers, handler, disposers),
    onSystemOpen: async () => () => undefined,
    takeSystemOpenPath: async () => null,

    pickDocument: async () => (await picker.pickDocuments())[0] ?? null,
    pickFolder: () => picker.pickFolder(),

    toAssetUrl: () => PLACEHOLDER_IMAGE,
    openExternal: async (url) => {
      window.open(url, "_blank", "noopener,noreferrer");
    },
    setTitle: async (title) => {
      document.title = title;
    },
    onCloseRequested: (guard) => Promise.resolve(track(registerBeforeUnload(guard), disposers)),

    checkForUpdate: async () => ({ kind: "unsupported" }),
    downloadUpdate: (_onProgress: (progress: DownloadProgress) => void) => rejectUpdate(),
    installUpdate: () => rejectUpdate(),
    relaunch: () => rejectUpdate(),

    loadSettings: async () => parseJson(localStorage.getItem(SETTINGS_KEY)),
    saveSettings: async (settings) => {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    },

    dispose: () => {
      disposers.splice(0).forEach((dispose) => dispose());
      delete window.__arimarkTest;
    },
  };

  window.__arimarkTest = {
    writeFile: async (path, text) => {
      const { path: resolved } = fs.write(path, text);
      emitChange(resolved);
    },
    deleteFile: async (path) => {
      fs.delete(path);
      emitChange(path);
    },
    dropPaths: async (paths) => {
      openPathsHandlers.forEach((handler) => handler(paths));
    },
    listFiles: () => fs.snapshot(),
  };

  return bridge;
}

function toDocumentSnapshot(path: string, file: StoredFile): DocumentSnapshot {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const { text } = file;
  return { ...toDocumentMeta(path, file), name, text };
}

function toDocumentMeta(path: string, { text, modifiedAt }: StoredFile): DocumentMeta {
  // 内存替身直接用原字符串比对，不必模仿桌面端的摘要算法。
  return { path, modifiedAt, size: byteLength(text), revision: text };
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

async function delay(ms: number | undefined): Promise<void> {
  if (ms) {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function parseJson(raw: string | null): unknown {
  if (raw === null) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // 存储内容损坏时按「没有设置」处理，由上层回落到默认值
    return null;
  }
}

function subscribe<T>(
  handlers: Set<T>,
  handler: T,
  disposers: Unsubscribe[],
): Promise<Unsubscribe> {
  handlers.add(handler);
  const unsubscribe = (): void => {
    handlers.delete(handler);
  };
  return Promise.resolve(track(unsubscribe, disposers));
}

/** 登记一个清理函数：dispose 时会被调用，调用方也可以提前手动调用。 */
function track(unsubscribe: Unsubscribe, disposers: Unsubscribe[]): Unsubscribe {
  disposers.push(unsubscribe);
  return unsubscribe;
}

interface Picker {
  /** 把浏览器给出的文件读入内存文件系统，返回它们的路径 */
  importFiles(files: readonly File[]): Promise<string[]>;
  pickDocuments(): Promise<string[]>;
  pickFolder(): Promise<string | null>;
}

function createPicker(fs: MemoryFileSystem): Picker {
  const importFiles = async (files: readonly File[]): Promise<string[]> => {
    const paths: string[] = [];
    for (const file of files) {
      if (!isMarkdownPath(file.name)) {
        continue;
      }
      const path = `${UPLOAD_DIR}/${file.name}`;
      fs.write(path, await file.text());
      paths.push(path);
    }
    return paths;
  };

  return {
    importFiles,
    pickDocuments: async () => importFiles(await chooseFiles(".md,.markdown", true)),
    pickFolder: () => pickDirectory(fs),
  };
}

function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    const finish = (): void => {
      const files = Array.from(input.files ?? []);
      input.remove();
      resolve(files);
    };
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    input.addEventListener("change", finish);
    input.addEventListener("cancel", finish);
    document.body.append(input);
    input.click();
  });
}

interface FileHandleLike {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

interface DirectoryHandleLike {
  kind: "directory";
  name: string;
  values(): AsyncIterable<FileHandleLike | DirectoryHandleLike>;
}

type PickerWindow = Window & {
  showDirectoryPicker?: () => Promise<DirectoryHandleLike>;
};

async function pickDirectory(fs: MemoryFileSystem): Promise<string | null> {
  const showPicker = (window as PickerWindow).showDirectoryPicker;
  if (!showPicker) {
    window.alert("当前浏览器不支持选择文件夹，请使用桌面应用打开。");
    return null;
  }
  try {
    const root = await showPicker.call(window);
    await importDirectory(fs, `${UPLOAD_DIR}/${root.name}`, root);
    return `${UPLOAD_DIR}/${root.name}`;
  } catch (error) {
    // 用户取消选择时浏览器抛出 AbortError
    if (error instanceof DOMException && error.name === "AbortError") {
      return null;
    }
    throw error;
  }
}

async function importDirectory(
  fs: MemoryFileSystem,
  path: string,
  directory: DirectoryHandleLike,
): Promise<void> {
  for await (const entry of directory.values()) {
    const entryPath = `${path}/${entry.name}`;
    if (entry.kind === "file") {
      if (isMarkdownPath(entry.name)) {
        fs.write(entryPath, await entry.getFile().then((file) => file.text()));
      }
    } else {
      await importDirectory(fs, entryPath, entry);
    }
  }
}

function registerDragDrop(
  importFiles: (files: readonly File[]) => Promise<string[]>,
  handlers: Set<OpenPathsHandler>,
): Unsubscribe {
  const onDragOver = (event: DragEvent): void => event.preventDefault();
  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    if (dropped.length === 0) {
      return;
    }
    importFiles(dropped)
      .then((paths) => {
        if (paths.length > 0) {
          handlers.forEach((handler) => handler(paths));
        }
      })
      .catch((error: unknown) => reportError("处理拖入的文件失败", error));
  };
  window.addEventListener("dragover", onDragOver);
  window.addEventListener("drop", onDrop);
  return () => {
    window.removeEventListener("dragover", onDragOver);
    window.removeEventListener("drop", onDrop);
  };
}

/**
 * 浏览器的 beforeunload 是同步的，无法等待用户做决定：
 * 守卫同步返回 false 予以阻止；返回 Promise 说明有未保存的修改、需要用户决定，
 * 此时同样阻止离开，由浏览器原生的离开确认接管。
 */
function registerBeforeUnload(guard: CloseGuard): Unsubscribe {
  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    const allowed = guard();
    if (allowed === false || allowed instanceof Promise) {
      event.preventDefault();
      event.returnValue = "";
    }
  };
  window.addEventListener("beforeunload", onBeforeUnload);
  return () => window.removeEventListener("beforeunload", onBeforeUnload);
}
