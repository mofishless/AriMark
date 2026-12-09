import { useEffect } from "react";
import type { PlatformBridge } from "../platform/bridge";
import { getBridge } from "../platform/runtime";
import { useDocumentStore } from "../document/useDocumentStore";
import { reportError } from "../shared/report";
import { useSettingsStore } from "../settings/useSettingsStore";
import { useWorkspaceStore } from "./useWorkspaceStore";

type SessionSettings = {
  workspaceRoot: string | null;
  lastDocumentPath: string | null;
};

/**
 * 恢复上次的会话：先打开工作区，再打开上次的文档。
 * 路径已经不存在（文件被移动或删除）时，只是清掉对应记录，不打扰用户。
 */
export async function restoreSession(
  settings: SessionSettings,
  bridge: PlatformBridge,
): Promise<void> {
  const { workspaceRoot, lastDocumentPath } = settings;
  try {
    if (workspaceRoot !== null) {
      const info = await bridge.inspectPath(workspaceRoot);
      if (info.kind === "directory") {
        await useWorkspaceStore.getState().openWorkspace(workspaceRoot);
      } else {
        useSettingsStore.getState().setWorkspaceRoot(null);
      }
    }
    if (lastDocumentPath !== null) {
      const info = await bridge.inspectPath(lastDocumentPath);
      if (info.kind === "file" && info.isMarkdown) {
        await useDocumentStore.getState().openPath(lastDocumentPath);
      } else {
        useSettingsStore.getState().setLastDocumentPath(null);
      }
    }
  } catch (error) {
    reportError("恢复上次会话失败", error);
  }
}

/** 创建一个只执行一次的会话恢复入口：先读取设置，再恢复工作区与文档。 */
export function createSessionRestorer() {
  let promise: Promise<void> | null = null;
  return (): Promise<void> => {
    if (promise === null) {
      promise = (async () => {
        const settings = useSettingsStore.getState();
        if (!settings.loaded) {
          await settings.hydrate();
        }
        await restoreSession(useSettingsStore.getState(), getBridge());
      })();
    }
    return promise;
  };
}

let restorer = createSessionRestorer();

/** 仅供测试：让下一次调用重新执行会话恢复。 */
export function resetSessionRestorerForTests(): void {
  restorer = createSessionRestorer();
}

/** 应用启动后恢复上次的会话。 */
export function useSessionRestore(): void {
  useEffect(() => {
    restorer().catch((error: unknown) => reportError("恢复上次会话失败", error));
  }, []);
}
