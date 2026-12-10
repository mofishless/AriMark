/**
 * Tauri 实现。
 *
 * 这是整个前端里唯一允许出现 `@tauri-apps/*` 的地方，并且一律使用动态 import：
 * 纯浏览器环境下这段代码永远不会被执行，Tauri 的模块也就不会被加载。
 */

import type { Update } from "@tauri-apps/plugin-updater";
import type { Store } from "@tauri-apps/plugin-store";
import { z } from "zod";
import type {
  CloseGuard,
  FileChangeHandler,
  OpenPathsHandler,
  PlatformBridge,
  WatchRequest,
} from "../bridge";
import {
  documentMetaSchema,
  documentSnapshotSchema,
  fileChangeEventSchema,
  pathInfoSchema,
  workspaceListingSchema,
} from "../schemas";

const SETTINGS_FILE = "settings.json";
const SETTINGS_KEY = "settings";
const FILE_CHANGE_EVENT = "fs-change";
const MARKDOWN_FILTER = [{ name: "Markdown", extensions: ["md", "markdown"] }];
/** 查询更新信息与下载安装包各自的超时时间（毫秒） */
const UPDATE_CHECK_TIMEOUT_MS = 15_000;
const UPDATE_DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** 当前是否运行在 Tauri 应用中。 */
export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let storePromise: Promise<Store> | null = null;

/** 插件对同一个文件只会加载一次，这里缓存 Promise 以复用同一个实例。 */
function getStore(): Promise<Store> {
  if (!storePromise) {
    storePromise = import("@tauri-apps/plugin-store").then((module) =>
      module.load(SETTINGS_FILE, { autoSave: false }),
    );
  }
  return storePromise;
}

async function invokeChecked<T>(
  command: string,
  args: Record<string, unknown>,
  schema: z.ZodType<T>,
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  const raw = await invoke<unknown>(command, args);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`“${command}”返回的数据格式不符合预期`);
  }
  return parsed.data;
}

export async function createTauriBridge(): Promise<PlatformBridge> {
  // 官方的「路径转 URL」函数是同步的，创建适配层时先取出来，供 toAssetUrl 使用
  const { convertFileSrc } = await import("@tauri-apps/api/core");
  /** 最近一次检查到的更新；安装包下载后也由它保管 */
  let pendingUpdate: Update | null = null;

  return {
    kind: "tauri",
    demo: null,

    readDocument: (path) => invokeChecked("read_document", { path }, documentSnapshotSchema),

    writeDocument: (path, text, expectedRevision) =>
      invokeChecked("write_document", { path, text, expectedRevision }, documentMetaSchema),

    listWorkspace: (root) =>
      invokeChecked("list_workspace", { root }, workspaceListingSchema),

    inspectPath: (path) => invokeChecked("inspect_path", { path }, pathInfoSchema),

    setWatches: async (watches: readonly WatchRequest[]) => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("set_watches", { watches });
    },

    onFileChange: async (handler: FileChangeHandler) => {
      const { listen } = await import("@tauri-apps/api/event");
      return listen(FILE_CHANGE_EVENT, (event) => {
        const parsed = fileChangeEventSchema.safeParse(event.payload);
        if (parsed.success) {
          handler(parsed.data);
        }
      });
    },

    onOpenPaths: async (handler: OpenPathsHandler) => {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      return getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === "drop") {
          handler(event.payload.paths);
        }
      });
    },

    onSystemOpen: async (handler) => {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      return getCurrentWebview().listen("system-open", handler);
    },

    takeSystemOpenPath: () =>
      invokeChecked("take_system_open_path", {}, z.string().min(1).nullable()),

    pickDocument: async () => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({
        multiple: false,
        directory: false,
        title: "打开 Markdown 文件",
        filters: MARKDOWN_FILTER,
      });
      return typeof selected === "string" ? selected : null;
    },

    pickFolder: async () => {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const selected = await open({ multiple: false, directory: true, title: "打开文件夹" });
      return typeof selected === "string" ? selected : null;
    },

    toAssetUrl: (path) => convertFileSrc(path),

    openExternal: async (url) => {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    },

    setTitle: async (title) => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().setTitle(title);
    },

    onCloseRequested: async (guard: CloseGuard) => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      return getCurrentWindow().onCloseRequested(async (event) => {
        if (!(await guard())) {
          event.preventDefault();
        }
      });
    },

    checkForUpdate: async () => {
      const { BundleType, getBundleType, getVersion } = await import("@tauri-apps/api/app");
      // GitHub 目前只发布 NSIS 更新包。避免其它安装类型误用这个更新源。
      if ((await getBundleType().catch(() => null)) !== BundleType.Nsis) {
        return { kind: "unsupported" };
      }
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });
      // 上一次的更新不再需要：释放它在 Rust 侧占着的资源
      void pendingUpdate?.close().catch(() => undefined);
      pendingUpdate = update;
      if (update === null) {
        return { kind: "up-to-date", currentVersion: await getVersion().catch(() => null) };
      }
      return {
        kind: "available",
        currentVersion: update.currentVersion,
        update: { version: update.version, notes: update.body ?? "", date: update.date ?? null },
      };
    },

    downloadUpdate: async (onProgress) => {
      if (pendingUpdate === null) {
        throw new Error("没有可下载的更新，请先检查更新");
      }
      let downloaded = 0;
      let total: number | null = null;
      const report = (): void => onProgress({ downloaded, total });
      await pendingUpdate.download(
        (event) => {
          if (event.event === "Started") {
            downloaded = 0;
            total = event.data.contentLength ?? null;
            report();
          } else if (event.event === "Progress") {
            downloaded += event.data.chunkLength;
            report();
          }
        },
        { timeout: UPDATE_DOWNLOAD_TIMEOUT_MS },
      );
    },

    installUpdate: async () => {
      if (pendingUpdate === null) {
        throw new Error("更新尚未下载完成");
      }
      await pendingUpdate.install();
    },

    relaunch: async () => {
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },

    loadSettings: async () => {
      const store = await getStore();
      return (await store.get<unknown>(SETTINGS_KEY)) ?? null;
    },

    saveSettings: async (settings: unknown) => {
      const store = await getStore();
      await store.set(SETTINGS_KEY, settings);
      await store.save();
    },
  };
}
