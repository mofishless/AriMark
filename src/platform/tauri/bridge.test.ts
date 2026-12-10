import type { DownloadEvent } from "@tauri-apps/plugin-updater";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBridge, selectBridge, setBridge } from "../runtime";
import { createTauriBridge, isTauriRuntime } from "./bridge";

interface CloseEvent {
  preventDefault(): void;
}

type DropEvent = { type: "over" } | { type: "drop"; paths: string[] };

const native = vi.hoisted(() => {
  const stop = vi.fn();
  const store = {
    get: vi.fn<(key: string) => Promise<unknown>>(),
    set: vi.fn<(key: string, value: unknown) => Promise<void>>(),
    save: vi.fn<() => Promise<void>>(),
  };
  return {
    stop,
    store,
    load: vi.fn(async () => store),
    invoke: vi.fn<(command: string, args: Record<string, unknown>) => Promise<unknown>>(),
    convertFileSrc: vi.fn((path: string) => `asset://localhost/${path}`),
    listen: vi.fn(async (_name: string, _handler: (event: { payload: unknown }) => void) => stop),
    onDragDropEvent: vi.fn(async (_handler: (event: { payload: DropEvent }) => void) => stop),
    onCloseRequested: vi.fn(async (_handler: (event: CloseEvent) => Promise<void>) => stop),
    setTitle: vi.fn(async (_title: string) => undefined),
    open: vi.fn<() => Promise<string | string[] | null>>(),
    openUrl: vi.fn(async (_url: string) => undefined),
    check: vi.fn<(options?: { timeout?: number }) => Promise<unknown>>(),
    getBundleType: vi.fn(async (): Promise<string> => "nsis"),
    getVersion: vi.fn<() => Promise<string>>(),
    relaunch: vi.fn(async () => undefined),
  };
});

vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke, convertFileSrc: native.convertFileSrc }));
vi.mock("@tauri-apps/api/event", () => ({ listen: native.listen }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: native.onDragDropEvent }) }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onCloseRequested: native.onCloseRequested, setTitle: native.setTitle }),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: native.open }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: native.openUrl }));
vi.mock("@tauri-apps/plugin-store", () => ({ load: native.load }));
vi.mock("@tauri-apps/api/app", () => ({
  BundleType: { Nsis: "nsis" },
  getBundleType: native.getBundleType,
  getVersion: native.getVersion,
}));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: native.check }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: native.relaunch }));

const PATH = "/notes/读我.md";
const REVISION = "a".repeat(64);
const META = { path: PATH, modifiedAt: 5, size: 7, revision: REVISION };

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  setBridge(null);
});

describe("Tauri 桥接", () => {
  it("只在 Tauri 环境中选用桌面实现", async () => {
    expect(isTauriRuntime()).toBe(false);
    expect(() => getBridge()).toThrow("平台适配层尚未初始化");

    vi.stubGlobal("__TAURI_INTERNALS__", {});
    expect(isTauriRuntime()).toBe(true);
    const bridge = await selectBridge();
    expect(bridge.kind).toBe("tauri");
    expect(getBridge()).toBe(bridge);
    expect(bridge.demo).toBeNull();
  });

  it("读写文档并保留磁盘文本，保存时携带预期版本", async () => {
    const bridge = await createTauriBridge();
    const snapshot = { ...META, name: "读我.md", text: "﻿# A\r\n" };
    native.invoke.mockResolvedValueOnce(snapshot).mockResolvedValueOnce(META);

    await expect(bridge.readDocument(PATH)).resolves.toEqual(snapshot);
    await expect(bridge.writeDocument(PATH, snapshot.text, null)).resolves.toEqual(META);
    expect(native.invoke).toHaveBeenNthCalledWith(1, "read_document", { path: PATH });
    expect(native.invoke).toHaveBeenNthCalledWith(2, "write_document", {
      path: PATH,
      text: snapshot.text,
      expectedRevision: null,
    });
  });

  it("接受规范化的工作区根目录及嵌套目录", async () => {
    const bridge = await createTauriBridge();
    const listing = {
      root: "/notes",
      entries: [{
        name: "子目录",
        path: "/notes/子目录",
        kind: "directory",
        children: [{ name: "读我.md", path: "/notes/子目录/读我.md", kind: "file" }],
      }],
    };
    native.invoke.mockResolvedValueOnce(listing);
    await expect(bridge.listWorkspace("/alias")).resolves.toEqual(listing);
    expect(native.invoke).toHaveBeenCalledWith("list_workspace", { root: "/alias" });
  });

  it.each([
    { root: "", entries: [] },
    { root: "/notes", entries: [{ name: "a.md", path: PATH, kind: "unknown" }] },
    { root: "/notes", entries: [{ name: "sub", path: "/notes/sub", kind: "directory", children: [null] }] },
  ])("拒绝不符合契约的工作区响应", async (listing) => {
    const bridge = await createTauriBridge();
    native.invoke.mockResolvedValueOnce(listing);
    await expect(bridge.listWorkspace("/notes")).rejects.toThrow("list_workspace");
  });

  it("保留 Rust 返回的文件错误码", async () => {
    const bridge = await createTauriBridge();
    const error = { code: "notFound", message: "文件或目录不存在" };
    native.invoke.mockRejectedValueOnce(error);
    await expect(bridge.readDocument(PATH)).rejects.toEqual(error);
  });

  it("探测路径并整体替换文件监听集合", async () => {
    const bridge = await createTauriBridge();
    const info = { kind: "directory", isMarkdown: false };
    const watches = [{ path: "/notes", recursive: true }];
    native.invoke.mockResolvedValueOnce(info).mockResolvedValueOnce(undefined);

    await expect(bridge.inspectPath("/notes")).resolves.toEqual(info);
    await bridge.setWatches(watches);
    expect(native.invoke).toHaveBeenNthCalledWith(1, "inspect_path", { path: "/notes" });
    expect(native.invoke).toHaveBeenNthCalledWith(2, "set_watches", { watches });
  });

  it("只向应用传递合法文件事件，并能取消订阅", async () => {
    const bridge = await createTauriBridge();
    const handler = vi.fn();
    const stop = await bridge.onFileChange(handler);
    const [name, emit] = native.listen.mock.calls[0]!;
    expect(name).toBe("fs-change");

    emit({ payload: { path: "" } });
    emit({ payload: { path: PATH } });
    expect(handler.mock.calls).toEqual([[{ path: PATH }]]);
    stop();
    expect(native.stop).toHaveBeenCalledOnce();
  });

  it("拖入时只处理实际放下的路径", async () => {
    const bridge = await createTauriBridge();
    const handler = vi.fn();
    await bridge.onOpenPaths(handler);
    const [emit] = native.onDragDropEvent.mock.calls[0]!;

    emit({ payload: { type: "over" } });
    emit({ payload: { type: "drop", paths: [PATH] } });
    expect(handler.mock.calls).toEqual([[[PATH]]]);
  });

  it("打开文档对话框仅选择一个 Markdown 文件，取消时返回空", async () => {
    const bridge = await createTauriBridge();
    native.open.mockResolvedValueOnce(PATH).mockResolvedValueOnce(null);
    await expect(bridge.pickDocument()).resolves.toBe(PATH);
    await expect(bridge.pickDocument()).resolves.toBeNull();
    expect(native.open).toHaveBeenCalledWith(expect.objectContaining({
      directory: false,
      multiple: false,
      filters: [{ name: "Markdown", extensions: ["md", "markdown"] }],
    }));
  });

  it("打开文件夹对话框仅选择一个目录，取消时返回空", async () => {
    const bridge = await createTauriBridge();
    native.open.mockResolvedValueOnce("/notes").mockResolvedValueOnce(null);
    await expect(bridge.pickFolder()).resolves.toBe("/notes");
    await expect(bridge.pickFolder()).resolves.toBeNull();
    expect(native.open).toHaveBeenCalledWith(expect.objectContaining({ directory: true, multiple: false }));
  });

  it("由桌面平台处理图片地址、外部链接和窗口标题", async () => {
    const bridge = await createTauriBridge();
    const image = "/notes/图片.png";
    const url = "https://example.com/";
    expect(bridge.toAssetUrl(image)).toBe(`asset://localhost/${image}`);
    await bridge.openExternal(url);
    await bridge.setTitle("读我.md - AriMark");
    expect(native.convertFileSrc).toHaveBeenCalledWith(image);
    expect(native.openUrl).toHaveBeenCalledWith(url);
    expect(native.setTitle).toHaveBeenCalledWith("读我.md - AriMark");
  });

  it("窗口关闭守卫只在用户拒绝时阻止关闭", async () => {
    const bridge = await createTauriBridge();
    const guard = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await bridge.onCloseRequested(guard);
    const [close] = native.onCloseRequested.mock.calls[0]!;
    const preventDefault = vi.fn();

    await close({ preventDefault });
    await close({ preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it("从同一个设置存储读取和保存，并明确刷新到磁盘", async () => {
    const bridge = await createTauriBridge();
    const settings = { theme: "dark" };
    native.store.get.mockResolvedValueOnce(undefined).mockResolvedValueOnce(settings);
    await expect(bridge.loadSettings()).resolves.toBeNull();
    await bridge.saveSettings(settings);
    await expect(bridge.loadSettings()).resolves.toEqual(settings);
    expect(native.load).toHaveBeenCalledExactlyOnceWith("settings.json", { autoSave: false });
    expect(native.store.set).toHaveBeenCalledWith("settings", settings);
    expect(native.store.save).toHaveBeenCalledOnce();
  });

  describe("更新", () => {
    /** 插件返回的更新对象：桥接层只用到这里的几个字段与方法 */
    function fakeUpdate(version: string) {
      return {
        rid: 1,
        currentVersion: "0.2.0",
        version,
        date: "2026-12-10T00:00:00Z",
        body: "## 更新内容",
        rawJson: {},
        close: vi.fn(async () => undefined),
        download: vi.fn<(onEvent?: (event: DownloadEvent) => void, options?: unknown) => Promise<void>>(),
        install: vi.fn(async () => undefined),
      };
    }

    it("有新版本时返回版本信息与发布说明", async () => {
      const bridge = await createTauriBridge();
      native.check.mockResolvedValueOnce(fakeUpdate("0.3.0"));

      await expect(bridge.checkForUpdate()).resolves.toEqual({
        kind: "available",
        currentVersion: "0.2.0",
        update: { version: "0.3.0", notes: "## 更新内容", date: "2026-12-10T00:00:00Z" },
      });
      expect(native.check).toHaveBeenCalledWith({ timeout: 15_000 });
    });

    it("已是最新时返回当前版本，并释放上一次的更新", async () => {
      const bridge = await createTauriBridge();
      const update = fakeUpdate("0.3.0");
      native.check.mockResolvedValueOnce(update).mockResolvedValueOnce(null);
      native.getVersion.mockResolvedValueOnce("0.3.0");
      await bridge.checkForUpdate();

      await expect(bridge.checkForUpdate()).resolves.toEqual({
        kind: "up-to-date",
        currentVersion: "0.3.0",
      });
      expect(update.close).toHaveBeenCalledOnce();
    });

    it("读取当前版本失败时仍然报告已是最新", async () => {
      const bridge = await createTauriBridge();
      native.check.mockResolvedValueOnce(null);
      native.getVersion.mockRejectedValueOnce(new Error("not allowed"));

      await expect(bridge.checkForUpdate()).resolves.toEqual({
        kind: "up-to-date",
        currentVersion: null,
      });
    });

    it("下载时汇报进度，之后可以安装并重启", async () => {
      const bridge = await createTauriBridge();
      const update = fakeUpdate("0.3.0");
      native.check.mockResolvedValueOnce(update);
      await bridge.checkForUpdate();
      const onProgress = vi.fn();
      update.download.mockImplementationOnce(async (onEvent) => {
        onEvent?.({ event: "Started", data: { contentLength: 100 } });
        onEvent?.({ event: "Progress", data: { chunkLength: 30 } });
        onEvent?.({ event: "Progress", data: { chunkLength: 70 } });
        onEvent?.({ event: "Finished" });
      });

      await bridge.downloadUpdate(onProgress);
      await bridge.installUpdate();
      await bridge.relaunch();

      expect(onProgress.mock.calls).toEqual([
        [{ downloaded: 0, total: 100 }],
        [{ downloaded: 30, total: 100 }],
        [{ downloaded: 100, total: 100 }],
      ]);
      expect(update.download).toHaveBeenCalledWith(expect.any(Function), { timeout: 600_000 });
      expect(update.install).toHaveBeenCalledOnce();
      expect(native.relaunch).toHaveBeenCalledOnce();
    });

    it("服务器没有给出总长度时，进度只有已下载的字节数", async () => {
      const bridge = await createTauriBridge();
      const update = fakeUpdate("0.3.0");
      native.check.mockResolvedValueOnce(update);
      await bridge.checkForUpdate();
      const onProgress = vi.fn();
      update.download.mockImplementationOnce(async (onEvent) => {
        onEvent?.({ event: "Started", data: {} });
        onEvent?.({ event: "Progress", data: { chunkLength: 30 } });
      });

      await bridge.downloadUpdate(onProgress);

      expect(onProgress.mock.calls).toEqual([[{ downloaded: 0, total: null }], [{ downloaded: 30, total: null }]]);
    });

    it("还没检查或还没下载时，下载与安装给出明确的原因", async () => {
      const bridge = await createTauriBridge();
      await expect(bridge.downloadUpdate(vi.fn())).rejects.toThrow("没有可下载的更新");

      native.check.mockResolvedValueOnce(null);
      native.getVersion.mockResolvedValueOnce("0.2.0");
      await bridge.checkForUpdate();

      await expect(bridge.installUpdate()).rejects.toThrow("更新尚未下载完成");
    });
  });
});
