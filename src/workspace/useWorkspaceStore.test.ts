import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileEntry, WorkspaceListing } from "../platform/bridge";
import { setBridge } from "../platform/runtime";
import { useSettingsStore } from "../settings/useSettingsStore";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import { createWorkspaceStore } from "./useWorkspaceStore";

const FILES = { "/notes/b.md": "b", "/notes/sub/a.md": "a", "/other.md": "x" };
const TREE: FileEntry[] = [
  {
    name: "sub",
    path: "/notes/sub",
    kind: "directory",
    children: [{ name: "a.md", path: "/notes/sub/a.md", kind: "file" }],
  },
  { name: "b.md", path: "/notes/b.md", kind: "file" },
];
const LISTING: WorkspaceListing = { root: "/notes", entries: TREE };

let bridge: BridgeStub;
let store: ReturnType<typeof createWorkspaceStore>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  bridge = createBridgeStub({ ...FILES });
  setBridge(bridge);
  useSettingsStore.getState().reset();
  store = createWorkspaceStore();
});

afterEach(() => {
  store.getState().closeWorkspace();
  useSettingsStore.getState().reset();
  bridge.dispose();
  setBridge(null);
  vi.useRealTimers();
});

describe("createWorkspaceStore", () => {
  it("打开工作区后得到文件树，并记入设置", async () => {
    await store.getState().openWorkspace("/notes");
    expect(store.getState()).toMatchObject({
      root: "/notes",
      tree: TREE,
      loading: false,
      error: null,
    });
    expect(useSettingsStore.getState().workspaceRoot).toBe("/notes");
  });

  it("根目录以平台层返回的规范化路径为准，并记入设置", async () => {
    // 用户选中的可能是一个符号链接，文件变更事件里的路径用的是它指向的真实路径
    bridge.listWorkspace.mockResolvedValueOnce({ root: "/real/notes", entries: TREE });

    await store.getState().openWorkspace("/notes");

    expect(store.getState()).toMatchObject({ root: "/real/notes", tree: TREE });
    expect(useSettingsStore.getState().workspaceRoot).toBe("/real/notes");

    await store.getState().refresh();
    expect(bridge.listWorkspace).toHaveBeenLastCalledWith("/real/notes");
  });

  it("加载期间处于 loading 状态", async () => {
    const pending = createDeferred<WorkspaceListing>();
    bridge.listWorkspace.mockImplementationOnce(() => pending.promise);
    const opening = store.getState().openWorkspace("/notes");
    expect(store.getState()).toMatchObject({ root: "/notes", loading: true });
    pending.resolve(LISTING);
    await opening;
    expect(store.getState().loading).toBe(false);
  });

  it("无法读取时给出错误信息", async () => {
    bridge.listWorkspace.mockRejectedValueOnce({ code: "permissionDenied", message: "没有权限" });
    await store.getState().openWorkspace("/notes");
    expect(store.getState()).toMatchObject({ root: "/notes", tree: [], loading: false, error: "没有权限" });
  });

  it("快速切换工作区时，先发起的结果被丢弃", async () => {
    const slow = createDeferred<WorkspaceListing>();
    bridge.listWorkspace.mockImplementationOnce(() => slow.promise);
    const first = store.getState().openWorkspace("/notes");
    await store.getState().openWorkspace("/other");
    slow.resolve({ root: "/notes", entries: TREE });
    await first;

    expect(store.getState().root).toBe("/other");
    expect(bridge.listWorkspace).toHaveBeenLastCalledWith("/other");
  });

  it("关闭工作区会清空状态与设置", async () => {
    await store.getState().openWorkspace("/notes");
    await store.getState().closeWorkspace();
    expect(store.getState()).toMatchObject({ root: null, tree: [], error: null });
    expect(useSettingsStore.getState().workspaceRoot).toBeNull();
  });

  it("scheduleRefresh 会在延迟后刷新一次，期间的多次请求被合并", async () => {
    await store.getState().openWorkspace("/notes");
    bridge.listWorkspace.mockClear();

    store.getState().scheduleRefresh();
    store.getState().scheduleRefresh();
    store.getState().scheduleRefresh();
    await vi.advanceTimersByTimeAsync(299);
    expect(bridge.listWorkspace).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(bridge.listWorkspace).toHaveBeenCalledTimes(1);
  });

  it("scheduleRefresh 在没有打开工作区时不做任何事", async () => {
    store.getState().scheduleRefresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge.listWorkspace).not.toHaveBeenCalled();
  });
});
