import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentStore } from "../document/useDocumentStore";
import type { Unsubscribe } from "../platform/bridge";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import {
  useCloseGuard,
  useFileChangeEvents,
  useOpenPathsEvents,
  useWatchesSync,
  useWindowTitle,
} from "./useWindowIntegration";

let bridge: BridgeStub;

beforeEach(() => {
  bridge = createBridgeStub();
});

afterEach(() => {
  bridge.dispose();
});

describe("应用与平台事件的接线", () => {
  it("窗口卸载后，异步完成的订阅会立即释放", async () => {
    const files = createDeferred<Unsubscribe>();
    const closing = createDeferred<Unsubscribe>();
    const stopFiles = vi.fn();
    const stopClosing = vi.fn();
    bridge.onFileChange.mockReturnValueOnce(files.promise);
    bridge.onCloseRequested.mockReturnValueOnce(closing.promise);
    const { unmount } = renderHook(() => {
      useFileChangeEvents(bridge);
      useCloseGuard(bridge);
    });

    unmount();
    await act(async () => {
      files.resolve(stopFiles);
      closing.resolve(stopClosing);
    });
    expect(stopFiles).toHaveBeenCalledOnce();
    expect(stopClosing).toHaveBeenCalledOnce();
  });

  it("拖入的路径交给文档 store，卸载后不再接收", async () => {
    const openPaths = vi.fn<(paths: readonly string[]) => Promise<void>>().mockResolvedValue(undefined);
    const original = useDocumentStore.getState().openPaths;
    useDocumentStore.setState({ openPaths });
    const { unmount } = renderHook(() => useOpenPathsEvents(bridge));
    try {
      const events = window.__arimarkTest;
      const paths = ["/notes/读我.md"];
      await act(async () => events?.dropPaths(paths));
      expect(openPaths).toHaveBeenCalledExactlyOnceWith(paths);
      unmount();
      await events?.dropPaths(paths);
      expect(openPaths).toHaveBeenCalledOnce();
    } finally {
      useDocumentStore.setState({ openPaths: original });
    }
  });

  it("平台操作失败时留有诊断信息，不抛出未处理异常", async () => {
    const error = new Error("平台暂不可用");
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    bridge.onFileChange.mockRejectedValueOnce(error);
    bridge.onCloseRequested.mockRejectedValueOnce(error);
    bridge.setWatches.mockRejectedValueOnce(error);
    bridge.setTitle.mockRejectedValueOnce(error);

    renderHook(() => {
      useFileChangeEvents(bridge);
      useCloseGuard(bridge);
      useWatchesSync(bridge, null, null);
      useWindowTitle(bridge, "AriMark");
    });

    await waitFor(() => expect(report).toHaveBeenCalledTimes(4));
    expect(report).toHaveBeenCalledWith("[AriMark] 注册事件监听失败", error);
    expect(report).toHaveBeenCalledWith("[AriMark] 注册关闭监听失败", error);
    expect(report).toHaveBeenCalledWith("[AriMark] 设置文件监听失败", error);
    expect(report).toHaveBeenCalledWith("[AriMark] 设置窗口标题失败", error);
  });
});
