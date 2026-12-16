import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setBridge } from "../platform/runtime";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import { createSettingsStore, mergeStoredSettings } from "./useSettingsStore";
import { defaultSettings, parseSettings, upsertRecentFile } from "./settingsSchema";

describe("parseSettings", () => {
  it("解析合法的设置", () => {
    const raw = {
      sidebarWidth: defaultSettings.sidebarWidth,
      outlineWidth: 350,
      theme: "dark",
      recentFiles: [{ path: "/a.md", name: "a.md", openedAt: 5 }],
      lastDocumentPath: "/a.md",
      workspaceRoot: "/notes",
      autoCheckUpdates: false,
    };
    expect(parseSettings(raw)).toEqual(raw);
  });

  it("整体不可用时使用默认值", () => {
    expect(parseSettings(null)).toEqual(defaultSettings);
    expect(parseSettings("garbage")).toEqual(defaultSettings);
  });

  it("侧栏宽度超出允许范围时回退到默认值", () => {
    expect(parseSettings({ sidebarWidth: 179, outlineWidth: 999 })).toEqual(defaultSettings);
  });

  it("单个字段损坏时只有该字段回落", () => {
    const parsed = parseSettings({
      theme: "neon",
      recentFiles: "nope",
      lastDocumentPath: "/keep.md",
      workspaceRoot: 42,
      autoCheckUpdates: "nope",
    });
    expect(parsed).toEqual({
      sidebarWidth: defaultSettings.sidebarWidth,
      outlineWidth: defaultSettings.outlineWidth,
      theme: "system",
      recentFiles: [],
      lastDocumentPath: "/keep.md",
      workspaceRoot: null,
      autoCheckUpdates: true,
    });
  });

  it("最近文件列表中不合法的条目导致整个列表回落为空", () => {
    expect(parseSettings({ recentFiles: [{ path: "/a.md" }] }).recentFiles).toEqual([]);
  });
});

describe("upsertRecentFile", () => {
  const file = (path: string, openedAt = 1) => ({ path, name: path, openedAt });

  it("新文件排在最前面", () => {
    expect(upsertRecentFile([file("/a.md")], file("/b.md", 2))).toEqual([file("/b.md", 2), file("/a.md")]);
  });

  it("重复的文件只保留最新的一次，并移到最前面", () => {
    const recent = upsertRecentFile([file("/a.md"), file("/b.md")], file("/a.md", 9));
    expect(recent).toEqual([file("/a.md", 9), file("/b.md")]);
  });

  it("不超过数量上限", () => {
    const many = Array.from({ length: 15 }, (_, index) => file(`/f${index}.md`));
    expect(upsertRecentFile(many, file("/new.md"))).toHaveLength(10);
  });

  it("不修改原数组", () => {
    const original = [file("/a.md")];
    upsertRecentFile(original, file("/b.md"));
    expect(original).toEqual([file("/a.md")]);
  });
});

describe("createSettingsStore", () => {
  let bridge: BridgeStub;
  let store: ReturnType<typeof createSettingsStore>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    bridge = createBridgeStub();
    setBridge(bridge);
    store = createSettingsStore();
  });

  afterEach(() => {
    store.getState().reset();
    bridge.dispose();
    setBridge(null);
    vi.useRealTimers();
  });

  it("hydrate 从存储读取设置", async () => {
    bridge.loadSettings.mockResolvedValue({ theme: "dark", lastDocumentPath: "/x/a.md" });
    await store.getState().hydrate();
    expect(store.getState()).toMatchObject({
      loaded: true,
      theme: "dark",
      lastDocumentPath: "/x/a.md",
      recentFiles: [],
    });
  });

  it("存储不可用或读取失败时使用默认值，并同样标记为已加载", async () => {
    bridge.loadSettings.mockRejectedValueOnce(new Error("io"));
    await store.getState().hydrate();
    expect(store.getState()).toMatchObject({ loaded: true, ...defaultSettings });
  });

  it("读取存储期间被改动的设置，不会被迟到的读取结果覆盖", async () => {
    const pending = createDeferred<unknown>();
    bridge.loadSettings.mockImplementationOnce(() => pending.promise);
    const hydrating = store.getState().hydrate();

    // 存储还没读完，用户先改了主题
    store.getState().setTheme("dark");
    pending.resolve({ theme: "light", workspaceRoot: "/notes" });
    await hydrating;

    expect(store.getState()).toMatchObject({
      loaded: true,
      theme: "dark",
      workspaceRoot: "/notes",
    });
  });

  it("mergeStoredSettings：没被碰过的字段以存储为准", () => {
    const stored: typeof defaultSettings = {
      ...defaultSettings,
      theme: "dark",
      workspaceRoot: "/notes",
      autoCheckUpdates: false,
    };
    const current: typeof defaultSettings = { ...defaultSettings, theme: "light", lastDocumentPath: "/a.md" };
    const merged = mergeStoredSettings(stored, current, new Set(["theme", "lastDocumentPath"]));
    expect(merged).toEqual({
      sidebarWidth: defaultSettings.sidebarWidth,
      outlineWidth: defaultSettings.outlineWidth,
      theme: "light",
      workspaceRoot: "/notes",
      lastDocumentPath: "/a.md",
      recentFiles: [],
      autoCheckUpdates: false,
    });
  });

  it("记录打开过的文档：置顶、去重", () => {
    const settings = store.getState();
    settings.rememberDocument("/a.md", "a.md");
    settings.rememberDocument("/b.md", "b.md");
    settings.rememberDocument("/a.md", "a.md");
    expect(store.getState().recentFiles.map((entry) => entry.path)).toEqual(["/a.md", "/b.md"]);
  });

  it("可以移除最近文件", () => {
    store.getState().rememberDocument("/a.md", "a.md");
    store.getState().rememberDocument("/b.md", "b.md");
    store.getState().forgetRecentFile("/a.md");
    expect(store.getState().recentFiles.map((entry) => entry.path)).toEqual(["/b.md"]);
  });

  it("设置变化后延迟写入存储", async () => {
    store.getState().setTheme("dark");
    store.getState().setPanelWidth("sidebarWidth", 340);
    store.getState().setPanelWidth("outlineWidth", 280);
    expect(bridge.saveSettings).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);
    expect(bridge.saveSettings).toHaveBeenCalledWith({
      sidebarWidth: 340,
      outlineWidth: 280,
      theme: "dark",
      recentFiles: [],
      lastDocumentPath: null,
      workspaceRoot: null,
      autoCheckUpdates: true,
    });
  });

  it("可以关闭启动时的自动检查更新，并写入存储", async () => {
    expect(store.getState().autoCheckUpdates).toBe(true);
    store.getState().setAutoCheckUpdates(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(store.getState().autoCheckUpdates).toBe(false);
    expect(bridge.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoCheckUpdates: false }),
    );
  });

  it("flush 立即写入还在等待的设置，之后不再重复写入", async () => {
    store.getState().setTheme("dark");
    expect(bridge.saveSettings).not.toHaveBeenCalled();

    await store.getState().flush();
    expect(bridge.saveSettings).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(300);
    expect(bridge.saveSettings).toHaveBeenCalledTimes(1);
  });

  it("短时间内的连续变化只写入一次", async () => {
    store.getState().setTheme("dark");
    await vi.advanceTimersByTimeAsync(100);
    store.getState().setWorkspaceRoot("/notes");
    await vi.advanceTimersByTimeAsync(300);
    expect(bridge.saveSettings).toHaveBeenCalledTimes(1);
    expect(store.getState().workspaceRoot).toBe("/notes");
  });

  it("值没有变化时不写入", async () => {
    store.getState().setLastDocumentPath(null);
    store.getState().setWorkspaceRoot(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(bridge.saveSettings).not.toHaveBeenCalled();
  });

  it("写入失败不影响当前使用", async () => {
    bridge.saveSettings.mockRejectedValue(new Error("disk full"));
    store.getState().setTheme("light");
    await vi.advanceTimersByTimeAsync(300);
    expect(store.getState().theme).toBe("light");
    expect(console.error).toHaveBeenCalled();
  });
});
