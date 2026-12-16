import { create } from "zustand";
import { getBridge } from "../platform/runtime";
import { reportError } from "../shared/report";
import {
  defaultSettings,
  parseSettings,
  upsertRecentFile,
  type RecentFile,
  type Settings,
  type ThemeMode,
} from "./settingsSchema";

/** 设置变化后延迟写入，避免连续操作时频繁落盘。 */
const PERSIST_DELAY_MS = 300;

export interface SettingsState extends Settings {
  /** 是否已从存储中读取过 */
  loaded: boolean;
  hydrate(): Promise<void>;
  setTheme(theme: ThemeMode): void;
  setPanelWidth(key: "sidebarWidth" | "outlineWidth", width: number): void;
  rememberDocument(path: string, name: string): void;
  forgetRecentFile(path: string): void;
  setLastDocumentPath(path: string | null): void;
  setWorkspaceRoot(root: string | null): void;
  /** 启动时是否在后台检查并下载更新 */
  setAutoCheckUpdates(enabled: boolean): void;
  /** 立即写入待保存的设置；应用即将退出、等不到延迟写入时使用 */
  flush(): Promise<void>;
  /** 仅供测试：恢复默认值并取消待写入的任务 */
  reset(): void;
}

type SettingsKey = keyof Settings;

/**
 * 把存储里的设置与当前状态合并：`touched` 里的字段以当前状态为准。
 * 读取存储是异步的，期间用户可能已经改过某些设置，迟到的读取结果不应覆盖它们。
 */
export function mergeStoredSettings(
  stored: Settings,
  current: Settings,
  touched: ReadonlySet<SettingsKey>,
): Settings {
  return {
    theme: touched.has("theme") ? current.theme : stored.theme,
    sidebarWidth: touched.has("sidebarWidth") ? current.sidebarWidth : stored.sidebarWidth,
    outlineWidth: touched.has("outlineWidth") ? current.outlineWidth : stored.outlineWidth,
    recentFiles: touched.has("recentFiles") ? current.recentFiles : stored.recentFiles,
    lastDocumentPath: touched.has("lastDocumentPath")
      ? current.lastDocumentPath
      : stored.lastDocumentPath,
    workspaceRoot: touched.has("workspaceRoot") ? current.workspaceRoot : stored.workspaceRoot,
    autoCheckUpdates: touched.has("autoCheckUpdates")
      ? current.autoCheckUpdates
      : stored.autoCheckUpdates,
  };
}

export function createSettingsStore() {
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  /** 读取存储期间被用户改动过的字段 */
  const touched = new Set<SettingsKey>();

  const useSettings = create<SettingsState>()((set, get) => {
    const persist = async (): Promise<void> => {
      const { theme, sidebarWidth, outlineWidth, recentFiles, lastDocumentPath, workspaceRoot, autoCheckUpdates } = get();
      try {
        await getBridge().saveSettings({
          theme,
          sidebarWidth,
          outlineWidth,
          recentFiles,
          lastDocumentPath,
          workspaceRoot,
          autoCheckUpdates,
        });
      } catch (error) {
        // 设置写不进去不影响当前使用，留痕即可
        reportError("保存设置失败", error);
      }
    };
    const schedulePersist = (): void => {
      if (persistTimer !== null) {
        clearTimeout(persistTimer);
      }
      persistTimer = setTimeout(() => {
        persistTimer = null;
        void persist();
      }, PERSIST_DELAY_MS);
    };
    /** 更新一个字段：记下它被改过，并安排写入。 */
    const update = (key: SettingsKey, patch: Partial<Settings>): void => {
      touched.add(key);
      set(patch);
      schedulePersist();
    };

    return {
      ...defaultSettings,
      loaded: false,

      hydrate: async () => {
        let raw: unknown = null;
        try {
          raw = await getBridge().loadSettings();
        } catch (error) {
          reportError("读取设置失败", error);
        }
        const stored = parseSettings(raw);
        set({ ...mergeStoredSettings(stored, get(), touched), loaded: true });
      },

      setTheme: (theme) => update("theme", { theme }),
      setPanelWidth: (key, width) => update(key, { [key]: width }),

      rememberDocument: (path, name) => {
        const file: RecentFile = { path, name, openedAt: Date.now() };
        update("recentFiles", {
          recentFiles: upsertRecentFile(get().recentFiles, file),
        });
      },

      forgetRecentFile: (path) => {
        update("recentFiles", {
          recentFiles: get().recentFiles.filter((entry) => entry.path !== path),
        });
      },

      setLastDocumentPath: (lastDocumentPath) => {
        if (get().lastDocumentPath !== lastDocumentPath) {
          update("lastDocumentPath", { lastDocumentPath });
        }
      },

      setWorkspaceRoot: (workspaceRoot) => {
        if (get().workspaceRoot !== workspaceRoot) {
          update("workspaceRoot", { workspaceRoot });
        }
      },

      setAutoCheckUpdates: (autoCheckUpdates) => update("autoCheckUpdates", { autoCheckUpdates }),

      flush: async () => {
        if (persistTimer !== null) {
          clearTimeout(persistTimer);
          persistTimer = null;
          await persist();
        }
      },

      reset: () => {
        if (persistTimer !== null) {
          clearTimeout(persistTimer);
          persistTimer = null;
        }
        touched.clear();
        set({ ...defaultSettings, loaded: false });
      },
    };
  });

  return useSettings;
}

export const useSettingsStore = createSettingsStore();
