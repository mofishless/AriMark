import { useEffect, useLayoutEffect, useRef } from "react";
import { computeWatches } from "../document/watches";
import { useDocumentStore } from "../document/useDocumentStore";
import type { FileChangeEvent, PlatformBridge, Unsubscribe } from "../platform/bridge";
import { reportError } from "../shared/report";

/**
 * 订阅平台层的事件并自动清理。
 * 处理函数通过 ref 读取，它变化时不需要重新订阅。
 * 桥接只在这里被读取一次：组件卸载或测试清理之后，不会再有代码去碰平台层。
 */
function useBridgeEvent<T>(
  bridge: PlatformBridge,
  select: (bridge: PlatformBridge) => (handler: (event: T) => void) => Promise<Unsubscribe>,
  handler: (event: T) => void,
): void {
  const handlerRef = useRef(handler);

  useLayoutEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    let unsubscribe: Unsubscribe | null = null;
    let disposed = false;
    select(bridge)((event) => handlerRef.current(event))
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unsubscribe = stop;
        }
      })
      .catch((error: unknown) => reportError("注册事件监听失败", error));
    return () => {
      disposed = true;
      unsubscribe?.();
    };
    // 只订阅一次：桥接在应用的生命周期内不会变化
  }, []);
}

/** 窗口请求关闭时，先让用户处理未保存的修改。 */
export function useCloseGuard(bridge: PlatformBridge): void {
  useEffect(() => {
    let unsubscribe: Unsubscribe | null = null;
    let disposed = false;
    bridge
      .onCloseRequested(() => useDocumentStore.getState().confirmClose())
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unsubscribe = stop;
        }
      })
      .catch((error: unknown) => reportError("注册关闭监听失败", error));
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [bridge]);
}

/** 文件系统发生变化：更新文档与文件树。 */
export function useFileChangeEvents(bridge: PlatformBridge): void {
  useBridgeEvent<FileChangeEvent>(
    bridge,
    (target) => target.onFileChange,
    (event) => {
      useDocumentStore.getState().handleFileChange(event);
    },
  );
}

/** 用户把文件或文件夹拖入窗口。 */
export function useOpenPathsEvents(bridge: PlatformBridge): void {
  useBridgeEvent<readonly string[]>(bridge, (target) => target.onOpenPaths, (paths) => {
    void useDocumentStore.getState().openPaths(paths);
  });
}

/** 文档或工作区变化后，把需要监听的目录同步给平台层。 */
export function useWatchesSync(
  bridge: PlatformBridge,
  documentPath: string | null,
  workspaceRoot: string | null,
): void {
  useEffect(() => {
    bridge
      .setWatches(computeWatches(documentPath, workspaceRoot))
      .catch((error: unknown) => reportError("设置文件监听失败", error));
  }, [bridge, documentPath, workspaceRoot]);
}

/** 窗口标题跟随当前文档，有未保存修改时带圆点。 */
export function useWindowTitle(bridge: PlatformBridge, title: string): void {
  useEffect(() => {
    bridge.setTitle(title).catch((error: unknown) => reportError("设置窗口标题失败", error));
  }, [bridge, title]);
}
