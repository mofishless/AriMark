import { create } from "zustand";
import type { FileEntry } from "../platform/bridge";
import { getBridge } from "../platform/runtime";
import { toUserMessage } from "../shared/errors";
import { useSettingsStore } from "../settings/useSettingsStore";

/** 文件系统事件在保存时会成串出现，延迟一段时间再刷新文件树。 */
const REFRESH_DEBOUNCE_MS = 300;

export interface WorkspaceState {
  root: string | null;
  tree: FileEntry[];
  loading: boolean;
  error: string | null;
  openWorkspace(root: string): Promise<void>;
  closeWorkspace(): Promise<void>;
  refresh(): Promise<void>;
  /** 请求刷新文件树；短时间内的多次请求会合并为一次 */
  scheduleRefresh(): void;
}

export function createWorkspaceStore() {
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  /** 每次加载递增；过期的加载结果不再写入状态 */
  let loadSequence = 0;

  const useWorkspace = create<WorkspaceState>()((set, get) => {
    const clearRefreshTimer = (): void => {
      if (refreshTimer !== null) {
        clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    };

    const load = async (root: string): Promise<void> => {
      const sequence = ++loadSequence;
      set({ root, loading: true, error: null });
      try {
        const listing = await getBridge().listWorkspace(root);
        if (sequence === loadSequence) {
          // 根目录以平台层给出的规范路径为准，文件变更事件里的路径才和它对得上
          set({ root: listing.root, tree: listing.entries, loading: false });
        }
      } catch (error) {
        if (sequence === loadSequence) {
          set({ tree: [], loading: false, error: toUserMessage(error) });
        }
      }
    };

    return {
      root: null,
      tree: [],
      loading: false,
      error: null,

      openWorkspace: async (root) => {
        await load(root);
        useSettingsStore.getState().setWorkspaceRoot(get().root);
      },

      closeWorkspace: async () => {
        clearRefreshTimer();
        loadSequence += 1;
        set({ root: null, tree: [], loading: false, error: null });
        useSettingsStore.getState().setWorkspaceRoot(null);
      },

      refresh: async () => {
        const root = get().root;
        if (root !== null) {
          await load(root);
        }
      },

      scheduleRefresh: () => {
        clearRefreshTimer();
        refreshTimer = setTimeout(() => {
          refreshTimer = null;
          void get().refresh();
        }, REFRESH_DEBOUNCE_MS);
      },
    };
  });

  return useWorkspace;
}

export const useWorkspaceStore = createWorkspaceStore();
