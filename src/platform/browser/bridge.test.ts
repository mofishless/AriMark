import { afterEach, describe, expect, it } from "vitest";
import { toCommandError } from "../../shared/errors";
import type { FileChangeEvent, Unsubscribe } from "../bridge";
import { createBrowserBridge, type BrowserBridge } from "./bridge";

const FILES = { "/docs/a.md": "first", "/docs/中文.md": "你好" };

let bridge: BrowserBridge | null = null;
const unsubscribers: Unsubscribe[] = [];

async function create(): Promise<BrowserBridge> {
  bridge = createBrowserBridge({ files: FILES });
  return bridge;
}

afterEach(() => {
  unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
  bridge?.dispose();
  bridge = null;
  localStorage.clear();
});

async function codeOf(action: () => Promise<unknown>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    return toCommandError(error)?.code ?? `非预期的错误：${String(error)}`;
  }
}

describe("createBrowserBridge", () => {
  it("读取文档：文件名、字节数与修改时间", async () => {
    const current = await create();
    const snapshot = await current.readDocument("/docs/中文.md");
    expect(snapshot).toMatchObject({ path: "/docs/中文.md", name: "中文.md", text: "你好", size: 6 });
    expect(snapshot.modifiedAt).toBeGreaterThan(0);
  });

  it("读取失败时给出与 Rust 侧一致的结构化错误", async () => {
    const current = await create();
    expect(await codeOf(() => current.readDocument("/docs/missing.md"))).toBe("notFound");
    expect(await codeOf(() => bridge!.readDocument("relative.md"))).toBe("invalidPath");
  });

  it("保存后可以读回新内容，版本与内容一致", async () => {
    const current = await create();
    const meta = await current.writeDocument("/docs/a.md", "changed", "first");
    expect(meta).toMatchObject({ path: "/docs/a.md", size: 7, revision: "changed" });
    expect((await current.readDocument("/docs/a.md")).text).toBe("changed");
  });

  it("保存要求磁盘版本与预期一致，否则拒绝且不覆盖", async () => {
    const current = await create();
    // 预期版本已过期：磁盘上是 first，却声称基于 other 保存
    expect(await codeOf(() => current.writeDocument("/docs/a.md", "mine", "other"))).toBe(
      "documentChanged",
    );
    expect((await current.readDocument("/docs/a.md")).text).toBe("first");

    // null 表示只允许创建不存在的文件；文件仍在时同样拒绝
    expect(await codeOf(() => current.writeDocument("/docs/a.md", "mine", null))).toBe(
      "documentChanged",
    );

    // 预期版本正确时正常写入；对不存在的文件，null 允许创建
    await current.writeDocument("/docs/a.md", "mine", "first");
    await window.__arimarkTest!.deleteFile("/docs/a.md");
    await current.writeDocument("/docs/a.md", "recreated", null);
    expect((await current.readDocument("/docs/a.md")).text).toBe("recreated");
  });

  it("列出工作区文件树并识别路径", async () => {
    const current = await create();
    expect(await current.listWorkspace("/docs")).toEqual({
      root: "/docs",
      entries: [
        { name: "a.md", path: "/docs/a.md", kind: "file" },
        { name: "中文.md", path: "/docs/中文.md", kind: "file" },
      ],
    });
    expect(await current.inspectPath("/docs")).toEqual({ kind: "directory", isMarkdown: false });
    expect(await current.inspectPath("/docs/a.md")).toEqual({ kind: "file", isMarkdown: true });
    expect(await current.inspectPath("/docs/nope")).toEqual({ kind: "missing", isMarkdown: false });
  });

  it("设置窗口标题", async () => {
    document.title = "old";
    const current = await create();
    await current.setTitle("新标题");
    expect(document.title).toBe("新标题");
  });

  it("本地图片返回占位图", () => {
    expect(createBrowserBridge().toAssetUrl("/docs/a.png")).toMatch(/^data:image\//);
  });
});

describe("文件变更事件", () => {
  async function collect(current: BrowserBridge): Promise<string[]> {
    const events: string[] = [];
    unsubscribers.push(
      await current.onFileChange((event: FileChangeEvent) => events.push(event.path)),
    );
    return events;
  }

  it("只有被监听目录内的变化才会触发事件", async () => {
    const current = await create();
    const events = await collect(current);

    await current.writeDocument("/docs/a.md", "one", "first");
    expect(events).toEqual([]);

    await current.setWatches([{ path: "/other", recursive: true }]);
    await current.writeDocument("/docs/a.md", "two", "one");
    expect(events).toEqual([]);

    await current.setWatches([{ path: "/docs", recursive: false }]);
    await current.writeDocument("/docs/a.md", "three", "two");
    expect(events).toEqual(["/docs/a.md"]);
  });

  it("取消监听后不再收到事件", async () => {
    const current = await create();
    const events = await collect(current);
    const stop = unsubscribers.pop()!;
    await current.setWatches([{ path: "/docs", recursive: true }]);
    stop();
    await current.writeDocument("/docs/a.md", "x", "first");
    expect(events).toEqual([]);
  });
});

describe("测试钩子 window.__arimarkTest", () => {
  it("模拟外部写入与删除，并触发文件变更事件", async () => {
    const current = await create();
    const events = await collectEvents(current);
    await current.setWatches([{ path: "/docs", recursive: true }]);

    await window.__arimarkTest!.writeFile("/docs/a.md", "external");
    await window.__arimarkTest!.deleteFile("/docs/a.md");

    expect(events).toEqual(["/docs/a.md", "/docs/a.md"]);
    expect((await current.inspectPath("/docs/a.md")).kind).toBe("missing");
    expect(window.__arimarkTest!.listFiles()).toEqual(["/docs/中文.md"]);
  });

  it("模拟拖入路径", async () => {
    const current = await create();
    const drops: string[][] = [];
    unsubscribers.push(
      await current.onOpenPaths((paths) => drops.push([...paths])),
    );
    await window.__arimarkTest!.dropPaths(["/docs", "/x/a.md"]);
    expect(drops).toEqual([["/docs", "/x/a.md"]]);
  });

  it("dispose 之后移除测试钩子", async () => {
    await create();
    expect(window.__arimarkTest).toBeDefined();
    bridge!.dispose();
    expect(window.__arimarkTest).toBeUndefined();
  });
});

async function collectEvents(current: BrowserBridge): Promise<string[]> {
  const events: string[] = [];
  unsubscribers.push(
    await current.onFileChange((event: FileChangeEvent) => events.push(event.path)),
  );
  return events;
}

describe("设置持久化", () => {
  it("保存后可以读回", async () => {
    const current = await create();
    await current.saveSettings({ theme: "dark" });
    expect(await current.loadSettings()).toEqual({ theme: "dark" });
  });

  it("没有设置或内容损坏时返回 null", async () => {
    const current = await create();
    expect(await current.loadSettings()).toBeNull();
    localStorage.setItem("arimark.settings", "{not json");
    expect(await current.loadSettings()).toBeNull();
  });
});

describe("关闭守卫", () => {
  function fireBeforeUnload(): BeforeUnloadEvent {
    const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
    window.dispatchEvent(event);
    return event;
  }

  it("守卫允许关闭时不阻止", async () => {
    await create();
    unsubscribers.push(await bridge!.onCloseRequested(() => true));
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });

  it("守卫返回 false 或需要异步决定时阻止关闭", async () => {
    await create();
    unsubscribers.push(await bridge!.onCloseRequested(() => false));
    expect(fireBeforeUnload().defaultPrevented).toBe(true);

    unsubscribers.pop()!();
    unsubscribers.push(await bridge!.onCloseRequested(() => Promise.resolve(false)));
    expect(fireBeforeUnload().defaultPrevented).toBe(true);
  });

  it("dispose 之后不再拦截", async () => {
    await create();
    unsubscribers.push(await bridge!.onCloseRequested(() => false));
    bridge!.dispose();
    expect(fireBeforeUnload().defaultPrevented).toBe(false);
  });
});
