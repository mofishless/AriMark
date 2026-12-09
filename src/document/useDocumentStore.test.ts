import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import type { DocumentMeta, DocumentSnapshot, Unsubscribe } from "../platform/bridge";
import { setBridge } from "../platform/runtime";
import { useSettingsStore } from "../settings/useSettingsStore";
import { useWorkspaceStore } from "../workspace/useWorkspaceStore";
import { createDocumentStore } from "./useDocumentStore";
import { selectIsDirty, selectText } from "./documentSession";

const FILES = { "/notes/a.md": "first", "/notes/b.md": "second" };

let bridge: BridgeStub;
let store: ReturnType<typeof createDocumentStore>;

beforeEach(() => {
  bridge = createBridgeStub({ ...FILES });
  setBridge(bridge);
  useSettingsStore.getState().reset();
  useWorkspaceStore.getState().closeWorkspace();
  store = createDocumentStore();
});

afterEach(() => {
  store.getState().reset();
  useSettingsStore.getState().reset();
  bridge.dispose();
  setBridge(null);
  vi.useRealTimers();
});

const state = () => store.getState().session;

async function openDirty(path = "/notes/a.md"): Promise<void> {
  await store.getState().openPath(path);
  store.getState().edit("mine");
}

async function openClean(path = "/notes/a.md"): Promise<void> {
  await store.getState().openPath(path);
}

/** 让已经排队的微任务先跑完（异步函数在第一个 await 处会让出）。 */
function flushMicrotasks(): Promise<void> {
  return Promise.resolve();
}

describe("openPath", () => {
  it("加载文档并记录到最近文件与上次会话", async () => {
    await openClean();
    expect(state()).toMatchObject({
      status: "open",
      path: "/notes/a.md",
      name: "a.md",
      savedText: "first",
      draftText: null,
    });
    expect(useSettingsStore.getState()).toMatchObject({
      lastDocumentPath: "/notes/a.md",
      recentFiles: [{ path: "/notes/a.md", name: "a.md" }],
    });
  });

  it("打开失败时留下提示，不抛出异常", async () => {
    await store.getState().openPath("/notes/missing.md");
    expect(state()).toMatchObject({
      status: "closed",
      notice: { kind: "load-failed", message: "文件不存在：/notes/missing.md" },
    });
  });

  it("重复打开同一文件不会重新加载", async () => {
    await openClean();
    await openClean();
    await store.getState().openPath("/notes/A.MD".toLowerCase());
    expect(bridge.readDocument).toHaveBeenCalledTimes(1);
  });

  it("加载途中切换到另一个文件时，先发起的加载结果被丢弃", async () => {
    const slow = createDeferred<DocumentSnapshot>();
    bridge.readDocument.mockImplementationOnce(() => slow.promise);

    const first = store.getState().openPath("/notes/a.md");
    await flushMicrotasks();
    expect(state().status).toBe("loading");
    await store.getState().openPath("/notes/b.md");
    slow.resolve({ path: "/notes/a.md", name: "a.md", text: "slow", modifiedAt: 1, size: 4, revision: "slow" });
    await first;

    expect(state()).toMatchObject({ path: "/notes/b.md", savedText: "second" });
    expect(useSettingsStore.getState().lastDocumentPath).toBe("/notes/b.md");
  });

  it("加载途中关闭文档，迟到的结果不会把它重新打开", async () => {
    const slow = createDeferred<DocumentSnapshot>();
    bridge.readDocument.mockImplementationOnce(() => slow.promise);
    const opening = store.getState().openPath("/notes/a.md");
    await store.getState().closeDocument();
    slow.resolve({ path: "/notes/a.md", name: "a.md", text: "late", modifiedAt: 1, size: 4, revision: "late" });
    await opening;
    expect(state().status).toBe("closed");
  });
});

describe("切换或关闭前的未保存确认", () => {
  it("有未保存修改时先询问；选择取消则留在当前文档", async () => {
    await openDirty();
    const opening = store.getState().openPath("/notes/b.md");
    expect(store.getState().pendingDecision).not.toBeNull();

    store.getState().resolveDecision("cancel");
    await opening;

    expect(state()).toMatchObject({ path: "/notes/a.md", draftText: "mine" });
    expect(store.getState().pendingDecision).toBeNull();
    expect(bridge.readDocument).toHaveBeenCalledTimes(1);
  });

  it("等待切换确认时再次请求关窗，只处理先到的请求", async () => {
    await openDirty();
    const actions = store.getState();
    const opening = actions.openPath("/notes/b.md");
    const firstDecision = store.getState().pendingDecision;
    const closing = actions.confirmClose();

    expect(firstDecision).not.toBeNull();
    expect(store.getState().pendingDecision).toBe(firstDecision);
    await expect(closing).resolves.toBe(false);

    actions.resolveDecision("discard");
    await opening;
    expect(state()).toMatchObject({ path: "/notes/b.md", draftText: null });
  });

  it("选择保存：写入成功后再切换", async () => {
    await openDirty();
    const opening = store.getState().openPath("/notes/b.md");
    store.getState().resolveDecision("save");
    await opening;

    expect(bridge.writeDocument).toHaveBeenCalledWith("/notes/a.md", "mine", "first");
    expect(state()).toMatchObject({ path: "/notes/b.md", savedText: "second" });
  });

  it("选择保存但写入失败：留在当前文档并保留修改", async () => {
    await openDirty();
    bridge.writeDocument.mockRejectedValueOnce({ code: "permissionDenied", message: "文件为只读" });
    const opening = store.getState().openPath("/notes/b.md");
    store.getState().resolveDecision("save");
    await opening;

    expect(state()).toMatchObject({
      path: "/notes/a.md",
      draftText: "mine",
      notice: { kind: "save-failed", message: "文件为只读" },
    });
  });

  it("选择保存后若又修改了内容，不切换到另一份文档", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockReturnValueOnce(pending.promise);
    const opening = store.getState().openPath("/notes/b.md");
    store.getState().resolveDecision("save");
    await flushMicrotasks();
    expect(state().saving).toBe(true);

    store.getState().edit("保存期间输入的新内容");
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 4, revision: "r5" });
    await opening;

    expect(state()).toMatchObject({ path: "/notes/a.md", draftText: "保存期间输入的新内容" });
  });

  it("保存尚未完成时撤回到旧基线，等写盘后才决定是否切换", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockReturnValueOnce(pending.promise);
    const actions = store.getState();
    const saving = actions.save();
    actions.edit("first");
    const opening = actions.openPath("/notes/b.md");
    await flushMicrotasks();
    expect(state().path).toBe("/notes/a.md");
    expect(store.getState().pendingDecision).toBeNull();

    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 4, revision: "r5" });
    await saving;
    expect(store.getState().pendingDecision).not.toBeNull();
    actions.resolveDecision("cancel");
    await opening;
    expect(state()).toMatchObject({ path: "/notes/a.md", savedText: "mine", draftText: "first" });
  });

  it("选择不保存：直接切换，不写盘", async () => {
    await openDirty();
    const opening = store.getState().openPath("/notes/b.md");
    store.getState().resolveDecision("discard");
    await opening;

    expect(bridge.writeDocument).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ path: "/notes/b.md", draftText: null });
  });

  it("关闭文档：干净时直接关闭并清除上次会话记录", async () => {
    await openClean();
    await store.getState().closeDocument();
    expect(state().status).toBe("closed");
    expect(useSettingsStore.getState().lastDocumentPath).toBeNull();
  });

  it("关闭文档：有修改且用户取消时保持打开", async () => {
    await openDirty();
    const closing = store.getState().closeDocument();
    store.getState().resolveDecision("cancel");
    await closing;
    expect(state()).toMatchObject({ status: "open", draftText: "mine" });
  });

  it("窗口请求关闭：干净时直接允许", async () => {
    await openClean();
    expect(await store.getState().confirmClose()).toBe(true);
    expect(store.getState().pendingDecision).toBeNull();
  });

  it("窗口请求关闭：有修改时等待用户决定", async () => {
    await openDirty();

    const first = store.getState().confirmClose();
    store.getState().resolveDecision("cancel");
    expect(await first).toBe(false);

    const second = store.getState().confirmClose();
    store.getState().resolveDecision("save");
    expect(await second).toBe(true);
    expect(selectIsDirty(state())).toBe(false);
  });

  it("选择保存后若又产生了草稿，不允许窗口关闭", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockReturnValueOnce(pending.promise);
    const closing = store.getState().confirmClose();
    store.getState().resolveDecision("save");
    await flushMicrotasks();

    store.getState().edit("需要继续保存的草稿");
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 4, revision: "r5" });

    await expect(closing).resolves.toBe(false);
    expect(selectText(state())).toBe("需要继续保存的草稿");
  });
});

describe("save", () => {
  it("没有需要保存的内容时不写盘", async () => {
    await openClean();
    expect(await store.getState().save()).toBe(true);
    expect(bridge.writeDocument).not.toHaveBeenCalled();
  });

  it("保存后不再处于未保存状态，磁盘内容与界面一致", async () => {
    await openClean();
    store.getState().edit("saved");
    expect(selectIsDirty(state())).toBe(true);

    expect(await store.getState().save()).toBe(true);
    expect(selectIsDirty(state())).toBe(false);
    expect(selectText(state())).toBe("saved");
    expect((await bridge.readDocument("/notes/a.md")).text).toBe("saved");
  });

  it("保留文件原有的 CRLF 与 BOM", async () => {
    bridge.dispose();
    bridge = createBridgeStub({ "/notes/crlf.md": "﻿line1\r\nline2\r\n" });
    setBridge(bridge);
    await openClean("/notes/crlf.md");
    store.getState().edit("line1\nline2\nline3\n");
    await store.getState().save();

    expect(bridge.writeDocument).toHaveBeenCalledWith(
      "/notes/crlf.md",
      "﻿line1\r\nline2\r\nline3\r\n",
      "﻿line1\r\nline2\r\n",
    );
  });

  it("保存过程中继续输入：保存完成后仍处于未保存状态", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockImplementationOnce(() => pending.promise);

    const saving = store.getState().save();
    expect(state().saving).toBe(true);
    store.getState().edit("v2");
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 2, revision: "r5" });

    expect(await saving).toBe(true);
    expect(state()).toMatchObject({ savedText: "mine", draftText: "v2", saving: false });
  });

  it("未收到文件事件也不会覆盖外部版本；重新保存前需要确认新版本", async () => {
    await openDirty();
    const actions = store.getState();
    const path = "/notes/a.md";
    const disk = window.__arimarkTest!;
    await disk.writeFile(path, "外部版本一");

    expect(await actions.save()).toBe(false);
    expect(state()).toMatchObject({ externalChange: "modified", draftText: "mine" });
    expect((await bridge.readDocument(path)).text).toBe("外部版本一");
    expect(await actions.save()).toBe(false);
    expect(bridge.writeDocument).toHaveBeenCalledOnce();

    actions.keepMine();
    await disk.writeFile(path, "外部版本二");
    expect(await actions.save()).toBe(false);
    expect(state().externalChange).toBe("modified");
    expect((await bridge.readDocument(path)).text).toBe("外部版本二");

    actions.keepMine();
    expect(await actions.save()).toBe(true);
    expect((await bridge.readDocument(path)).text).toBe("mine");
  });

  it("文档被删除后只允许重建尚不存在的文件", async () => {
    await openDirty();
    const path = "/notes/a.md";
    const disk = window.__arimarkTest!;
    await disk.deleteFile(path);
    expect(await store.getState().save()).toBe(false);
    expect(state().externalChange).toBe("deleted");

    await disk.writeFile(path, "他人重新创建的内容");
    expect(await store.getState().save()).toBe(false);
    expect(state().externalChange).toBe("modified");
    expect((await bridge.readDocument(path)).text).toBe("他人重新创建的内容");
  });

  it("保存被拒后读取磁盘瞬时失败会重试，冲突版本最终可被采纳", async () => {
    await openDirty();
    const actions = store.getState();
    const path = "/notes/a.md";
    await window.__arimarkTest!.writeFile(path, "外部版本");

    // 保存被拒；随后为归类冲突而读取磁盘第一次失败（瞬时占用）
    bridge.readDocument.mockRejectedValueOnce({ code: "io", message: "文件被占用" });
    expect(await actions.save()).toBe(false);
    expect(state().externalChange).toBe("modified");

    // 重试完成后「保留我的修改」应采纳真正的冲突版本，保存得以成功
    await new Promise((resolve) => setTimeout(resolve, 400));
    actions.keepMine();
    expect(await actions.save()).toBe(true);
    expect((await bridge.readDocument(path)).text).toBe("mine");
  });

  it("保存进行中请求重新加载：等保存结束后再读，不复活旧草稿", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockImplementationOnce(() => pending.promise);
    const saving = store.getState().save();
    const reloading = store.getState().reload();
    // mock 拦截了真实写盘，这里手动把保存内容落到内存文件系统
    await window.__arimarkTest!.writeFile("/notes/a.md", "mine");
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 4, revision: "r5" });

    await saving;
    await reloading;
    expect(state()).toMatchObject({ savedText: "mine", draftText: null, externalChange: null });
  });

  it("保存失败：保留修改并给出提示", async () => {
    await openDirty();
    bridge.writeDocument.mockRejectedValueOnce({ code: "io", message: "磁盘已满" });
    expect(await store.getState().save()).toBe(false);
    expect(state()).toMatchObject({
      draftText: "mine",
      saving: false,
      notice: { kind: "save-failed", message: "磁盘已满" },
    });
  });

  it("正在保存时再次保存不会重复写盘", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockImplementationOnce(() => pending.promise);

    const first = store.getState().save();
    const second = store.getState().save();
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 4, revision: "r5" });
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(bridge.writeDocument).toHaveBeenCalledTimes(1);
  });
});

describe("文件系统事件", () => {
  let stopListening: Unsubscribe | null = null;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await bridge.setWatches([{ path: "/notes", recursive: true }]);
    stopListening = await bridge.onFileChange((event) => {
      store.getState().handleFileChange(event);
    });
  });

  afterEach(() => {
    stopListening?.();
  });

  async function settle(ms = 600): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  it("应用自己保存后产生的事件不会被误判为外部修改", async () => {
    await openDirty();
    await store.getState().save();
    await settle();

    expect(state()).toMatchObject({ savedText: "mine", draftText: null, externalChange: null });
  });

  it("文档干净时，外部修改会自动重新加载", async () => {
    await openClean();
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    await settle();

    expect(state()).toMatchObject({ savedText: "external", draftText: null, externalChange: null });
  });

  it("有未保存修改时，外部修改触发冲突标记，本地内容不被覆盖", async () => {
    await openDirty();
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    await settle();

    expect(state()).toMatchObject({
      savedText: "first",
      draftText: "mine",
      externalChange: "modified",
    });

    store.getState().keepMine();
    expect(state()).toMatchObject({ draftText: "mine", externalChange: null });
  });

  it("重新加载会放弃本地修改、采用磁盘内容", async () => {
    await openDirty();
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    await settle();
    await store.getState().reload();

    expect(state()).toMatchObject({ savedText: "external", draftText: null, externalChange: null });
  });

  it("外部删除文件后标记为已删除", async () => {
    await openClean();
    await window.__arimarkTest!.deleteFile("/notes/a.md");
    await settle();
    expect(state()).toMatchObject({ status: "open", externalChange: "deleted" });
  });

  it("短时间内的多次变化只检查一次磁盘", async () => {
    await openClean();
    await window.__arimarkTest!.writeFile("/notes/a.md", "one");
    await window.__arimarkTest!.writeFile("/notes/a.md", "two");
    await settle();

    expect(state().savedText).toBe("two");
    expect(bridge.readDocument).toHaveBeenCalledTimes(2);
  });

  it("保存进行中到达的事件，会等保存结束后再检查磁盘", async () => {
    await openDirty();
    const pending = createDeferred<DocumentMeta>();
    bridge.writeDocument.mockImplementationOnce(() => pending.promise);
    const saving = store.getState().save();

    // 保存还没完成时，外部程序改写了同一个文件
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    pending.resolve({ path: "/notes/a.md", modifiedAt: 5, size: 8, revision: "r5" });
    await saving;
    await settle();

    expect(state().savedText).toBe("external");
    expect(bridge.readDocument).toHaveBeenCalledTimes(2);
  });

  it("读取瞬时失败后重试成功时不打扰用户", async () => {
    await openClean();
    bridge.readDocument.mockRejectedValueOnce({ code: "io", message: "文件被占用" });
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    await settle();

    expect(state()).toMatchObject({ savedText: "external", notice: null });
  });

  it("读取持续失败时给出提示", async () => {
    await openClean();
    bridge.readDocument.mockRejectedValue({ code: "io", message: "文件被占用" });
    await window.__arimarkTest!.writeFile("/notes/a.md", "external");
    await settle(2000);

    expect(state().notice).toEqual({ kind: "read-failed", message: "文件被占用" });
  });

  it("工作区内其他文件的变化会请求刷新文件树", async () => {
    await useWorkspaceStore.getState().openWorkspace("/notes");
    const refresh = vi.spyOn(useWorkspaceStore.getState(), "scheduleRefresh");
    await openClean();
    await window.__arimarkTest!.writeFile("/notes/b.md", "changed");
    await settle();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(state().savedText).toBe("first");
  });
});

describe("openPaths", () => {
  it("Markdown 文件作为文档打开", async () => {
    await store.getState().openPaths(["/notes/b.md"]);
    expect(state()).toMatchObject({ status: "open", path: "/notes/b.md" });
  });

  it("文件夹打开为工作区", async () => {
    await store.getState().openPaths(["/notes"]);
    expect(useWorkspaceStore.getState().root).toBe("/notes");
    expect(useWorkspaceStore.getState().tree).toHaveLength(2);
  });

  it("非 Markdown 文件给出提示", async () => {
    bridge.dispose();
    bridge = createBridgeStub({ "/notes/readme.txt": "x" });
    setBridge(bridge);

    await store.getState().openPaths(["/notes/readme.txt"]);
    expect(state().notice).toEqual({ kind: "info", message: "仅支持打开 Markdown 文件（.md / .markdown）" });
    expect(state().status).toBe("closed");
  });

  it("不存在的路径给出提示", async () => {
    await store.getState().openPaths(["/nowhere"]);
    expect(state().notice).toMatchObject({ kind: "info", message: "文件或文件夹不存在，可能已被移动或删除" });
  });

  it("空列表不做任何事", async () => {
    await store.getState().openPaths([]);
    expect(bridge.inspectPath).not.toHaveBeenCalled();
  });
});

describe("模式", () => {
  it("默认是视图模式，可以切换与指定", async () => {
    expect(store.getState().mode).toBe("view");
    store.getState().toggleMode();
    expect(store.getState().mode).toBe("edit");
    await openClean();
    store.getState().setMode("view");
    expect(store.getState().mode).toBe("view");
  });
});
