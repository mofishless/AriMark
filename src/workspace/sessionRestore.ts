import { useEffect } from "react";
import type { PlatformBridge, Unsubscribe } from "../platform/bridge";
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
  if (workspaceRoot !== null) {
    try {
      const info = await bridge.inspectPath(workspaceRoot);
      if (info.kind === "directory") {
        await useWorkspaceStore.getState().openWorkspace(workspaceRoot);
      } else {
        useSettingsStore.getState().setWorkspaceRoot(null);
      }
    } catch (error) {
      reportError("恢复上次工作区失败", error);
    }
  }
  const requestedPath = await bridge.takeSystemOpenPath().catch((error: unknown) => {
    reportError("读取系统打开请求失败", error);
    return null;
  });
  if (requestedPath !== null) {
    await useDocumentStore.getState().openPath(requestedPath);
    return;
  }
  try {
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
  return (bridge: PlatformBridge): Promise<void> => {
    if (promise === null) {
      promise = (async () => {
        const settings = useSettingsStore.getState();
        if (!settings.loaded) {
          await settings.hydrate();
        }
        await restoreSession(useSettingsStore.getState(), bridge);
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
export function useSessionRestore(bridge: PlatformBridge): void {
  useEffect(() => {
    let disposed = false;
    let unsubscribe: Unsubscribe | undefined;

    const openPendingDocument = async (): Promise<void> => {
      await restorer(bridge);
      if (disposed) return;
      const path = await bridge.takeSystemOpenPath();
      if (!disposed && path !== null) {
        await useDocumentStore.getState().openPath(path);
      }
    };
    const onSystemOpen = (): void => {
      if (!disposed) {
        openPendingDocument().catch((error: unknown) => reportError("处理系统打开请求失败", error));
      }
    };

    bridge.onSystemOpen(onSystemOpen).then(
      (stop) => {
        if (disposed) {
          stop();
        } else {
          unsubscribe = stop;
          onSystemOpen();
        }
      },
      (error: unknown) => reportError("注册系统打开监听失败", error),
    );
    restorer(bridge).catch((error: unknown) => reportError("恢复上次会话失败", error));

    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [bridge]);
}
