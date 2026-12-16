import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentStore } from "../document/useDocumentStore";
import type { AvailableUpdate, UpdateCheckResult } from "../platform/bridge";
import { demoFiles } from "../platform/browser/demoFiles";
import { BridgeProvider } from "../platform/bridgeContext";
import { setBridge } from "../platform/runtime";
import { useSettingsStore } from "../settings/useSettingsStore";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import { RELEASES_URL } from "../updater/releaseSource";
import { STARTUP_CHECK_DELAY_MS } from "../updater/useStartupUpdateCheck";
import { useUpdateStore } from "../updater/useUpdateStore";
import { useWorkspaceStore } from "../workspace/useWorkspaceStore";
import { resetSessionRestorerForTests } from "../workspace/sessionRestore";
import { App } from "./App";

const NOTES = {
  "/notes/a.md": "# 标题 A\n\n正文 A\n\n## 小节 A\n",
  "/notes/b.md": "# 标题 B\n",
};
const WELCOME = "/示例/欢迎.md";

let bridge: BridgeStub;

beforeEach(() => {
  bridge = createBridgeStub({ ...demoFiles, ...NOTES });
  setBridge(bridge);
  useSettingsStore.getState().reset();
  useUpdateStore.getState().reset();
  useWorkspaceStore.getState().closeWorkspace();
  useDocumentStore.getState().reset();
  resetSessionRestorerForTests();
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  // 让滚动位置的计算同步完成，便于断言
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callback(16);
    return 1;
  });
});

afterEach(() => {
  useDocumentStore.getState().reset();
  useSettingsStore.getState().reset();
  useUpdateStore.getState().reset();
  useWorkspaceStore.getState().closeWorkspace();
  bridge.dispose();
  setBridge(null);
  vi.restoreAllMocks();
  delete document.documentElement.dataset.theme;
});

function renderApp() {
  return render(
    <BridgeProvider bridge={bridge}>
      <App />
    </BridgeProvider>,
  );
}

function press(key: string, modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {}): void {
  fireEvent.keyDown(window, { key, ctrlKey: true, ...modifiers });
}

async function openDemoDocument(path = WELCOME): Promise<HTMLElement> {
  const view = renderApp();
  fireEvent.click(screen.getByText("浏览内置的示例文档"));
  fireEvent.click(await screen.findByRole("button", { name: path.slice(path.lastIndexOf("/") + 1) }));
  // 欢迎页自己也有一级标题，所以要等到文档正文真正出现
  await waitFor(() => expect(useDocumentStore.getState().session.path).toBe(path));
  await screen.findByRole("article");
  return view.container;
}

function editorOf(container: HTMLElement): EditorView {
  const found = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement);
  if (found === null) {
    throw new Error("编辑器没有挂载");
  }
  return found;
}

function typeInEditor(container: HTMLElement, text: string): void {
  const editor = editorOf(container);
  act(() => {
    editor.dispatch({ changes: { from: editor.state.doc.length, insert: text } });
  });
}

function storedSettings(value: unknown): void {
  localStorage.setItem("arimark.settings", JSON.stringify(value));
}

describe("App", () => {
  it("没有打开文档时显示欢迎页", async () => {
    renderApp();
    expect(document.querySelector(".welcome-title")).toHaveTextContent("AriMark");
    expect(screen.getByText("打开文件")).toBeInTheDocument();
    expect(screen.getByText("打开文件夹")).toBeInTheDocument();
    expect(screen.getByText("未打开文件")).toBeInTheDocument();
    expect(document.querySelector(".cm-editor")).toBeNull();
  });

  it("打开文件夹后显示文件树；点击文件在视图模式下打开，并生成大纲", async () => {
    const container = await openDemoDocument();

    expect(useWorkspaceStore.getState().root).toBe("/示例");
    expect(screen.getByRole("button", { name: "写作指南.md" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("欢迎使用 AriMark");

    const outline = screen.getByRole("navigation", { name: "大纲" });
    expect(within(outline).getByRole("button", { name: "常用语法" })).toBeInTheDocument();
    expect(container.querySelector(".cm-editor")).toBeNull();
    expect(useDocumentStore.getState().mode).toBe("view");
  });

  it("切换到编辑模式后可以修改并保存，再切回视图模式能看到新内容", async () => {
    const container = await openDemoDocument();
    const label = screen.getByTestId("file-label");

    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "\n\n新增的一段话");

    expect(label).toHaveClass("is-dirty");
    expect(bridge.setTitle).toHaveBeenLastCalledWith("欢迎.md • - AriMark");

    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(bridge.writeDocument).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(label).not.toHaveClass("is-dirty"));

    fireEvent.click(screen.getByRole("button", { name: "视图" }));
    expect(await screen.findByText("新增的一段话")).toBeInTheDocument();
  });

  it("没有未保存修改时保存按钮不可用", async () => {
    await openDemoDocument();
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  });

  it("有未保存修改时切换文件会先询问；选择取消则留在当前文档", async () => {
    const container = await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "临时修改");

    fireEvent.click(screen.getByRole("button", { name: "写作指南.md" }));
    const dialog = await screen.findByRole("dialog", { name: "是否保存修改？" });
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("file-label")).toHaveTextContent("欢迎.md");
    expect(bridge.writeDocument).not.toHaveBeenCalled();
  });

  it("选择保存后先写盘再切换文件", async () => {
    const container = await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "要保存的修改");

    fireEvent.click(screen.getByRole("button", { name: "写作指南.md" }));
    const dialog = await screen.findByRole("dialog", { name: "是否保存修改？" });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));

    await waitFor(() => expect(screen.getByTestId("file-label")).toHaveTextContent("写作指南.md"));
    expect(bridge.writeDocument).toHaveBeenCalledTimes(1);
  });

  it("快捷键：Ctrl+E 切换模式、Ctrl+S 保存、Ctrl+O 打开文件", async () => {
    const container = await openDemoDocument();

    press("e");
    expect(container.querySelector(".cm-editor")).not.toBeNull();

    typeInEditor(container, "快捷键输入");
    press("s");
    await waitFor(() => expect(bridge.writeDocument).toHaveBeenCalledTimes(1));

    press("o");
    expect(bridge.pickDocument).toHaveBeenCalledTimes(1);

    press("e");
    expect(container.querySelector(".cm-editor")).toBeNull();
  });

  it("没有打开文档时快捷键不切换模式", () => {
    renderApp();
    press("e");
    expect(useDocumentStore.getState().mode).toBe("view");
  });

  it("文档干净时，外部修改会自动重新加载", async () => {
    await openDemoDocument();
    await act(async () => {
      await window.__arimarkTest!.writeFile(WELCOME, "# 外部改写的内容\n");
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: "外部改写的内容" }),
    ).toBeInTheDocument();
  });

  it("有未保存修改时，外部修改显示冲突横幅；保留我的修改后继续编辑", async () => {
    const container = await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "我的修改");

    await act(async () => {
      await window.__arimarkTest!.writeFile(WELCOME, "# 外部改写的内容\n");
    });
    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("文件已被其他程序修改");

    fireEvent.click(within(banner).getByRole("button", { name: "保留我的修改" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByTestId("file-label")).toHaveClass("is-dirty");
    expect(editorOf(container).state.doc.toString()).toContain("我的修改");
  });

  it("冲突时选择重新加载会放弃本地修改", async () => {
    const container = await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "我的修改");

    await act(async () => {
      await window.__arimarkTest!.writeFile(WELCOME, "# 外部改写的内容\n");
    });
    const banner = await screen.findByRole("alert");
    fireEvent.click(within(banner).getByRole("button", { name: "重新加载" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(editorOf(container).state.doc.toString()).toBe("# 外部改写的内容\n");
    expect(screen.getByTestId("file-label")).not.toHaveClass("is-dirty");
  });

  it("文件被外部删除时给出提示", async () => {
    await openDemoDocument();
    await act(async () => {
      await window.__arimarkTest!.deleteFile(WELCOME);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("文件已被移动或删除");
  });

  it("点击站内链接在应用内打开目标文档", async () => {
    await openDemoDocument();
    fireEvent.click(screen.getByRole("link", { name: "写作指南" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "写作指南" }),
    ).toBeInTheDocument();
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });

  it("点击大纲里的标题会滚动到对应位置并高亮", async () => {
    await openDemoDocument();
    const outline = screen.getByRole("navigation", { name: "大纲" });
    const item = within(outline).getByRole("button", { name: "常用语法" });

    fireEvent.click(item);

    expect(item).toHaveAttribute("aria-current", "location");
    expect(screen.getByRole("heading", { level: 2, name: "常用语法" }).scrollIntoView).toHaveBeenCalled();
  });

  it("外部链接交给系统浏览器", async () => {
    await openDemoDocument();
    fireEvent.click(screen.getByRole("link", { name: "CommonMark 规范" }));
    expect(bridge.openExternal).toHaveBeenCalledWith("https://commonmark.org/");
  });

  it("窗口标题跟随当前文档", async () => {
    await openDemoDocument();
    expect(bridge.setTitle).toHaveBeenLastCalledWith("欢迎.md - AriMark");
  });
});

describe("欢迎页的本地文件入口", () => {
  it("通过文件选择器打开文件，并将中文标题显示为正文", async () => {
    bridge.pickDocument.mockResolvedValueOnce("/notes/a.md");
    renderApp();
    const main = screen.getByRole("main");
    fireEvent.click(within(main).getByRole("button", { name: "打开文件" }));
    expect(await screen.findByRole("heading", { name: "标题 A" })).toBeVisible();
  });

  it("工作区选择器被取消时保留欢迎页且不扫描目录", () => {
    bridge.pickFolder.mockResolvedValueOnce(null);
    renderApp();
    const main = screen.getByRole("main");
    fireEvent.click(within(main).getByRole("button", { name: "打开文件夹" }));
    expect(bridge.pickFolder).toHaveBeenCalledOnce();
    expect(bridge.listWorkspace).not.toHaveBeenCalled();
    expect(within(main).getByRole("heading", { name: "AriMark" })).toBeVisible();
  });

  it("文件选择失败时显示可关闭的提示", async () => {
    bridge.pickDocument.mockRejectedValueOnce(new Error("无法打开文件选择器"));
    renderApp();
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "打开文件" }));
    const message = await screen.findByText("无法打开文件选择器");
    const notice = message.closest("[role='status']");
    expect(notice).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "关闭提示" }));
    expect(message).not.toBeInTheDocument();
  });

  it("打开文件失败时显示读取错误，仍能打开另一份文档", async () => {
    bridge.pickDocument.mockResolvedValueOnce("/notes/unreadable.md").mockResolvedValueOnce("/notes/b.md");
    bridge.readDocument.mockRejectedValueOnce({ code: "notUtf8", message: "文件不是 UTF-8 编码" });
    renderApp();
    const open = () => fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "打开文件" }));

    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("文件不是 UTF-8 编码");
    open();
    expect(await screen.findByRole("heading", { name: "标题 B" })).toBeVisible();
  });

  it("可以用最近记录重新打开文件，或仅移除记录", async () => {
    storedSettings({ recentFiles: [
      { path: "/notes/a.md", name: "a.md", openedAt: 2 },
      { path: "/notes/b.md", name: "b.md", openedAt: 1 },
    ] });
    renderApp();
    fireEvent.click(await screen.findByRole("button", { name: "从最近列表中移除 b.md" }));
    expect(screen.queryByRole("button", { name: "从最近列表中移除 b.md" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^a\.md/ }));
    expect(await screen.findByRole("heading", { name: "标题 A" })).toBeVisible();
  });
});

describe("主题", () => {
  function stubMatchMedia(dark: boolean): void {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: dark,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
    });
  }

  it("跟随系统主题", async () => {
    stubMatchMedia(true);
    renderApp();
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  });

  it("点击主题按钮在 跟随系统 → 浅色 → 深色 之间循环", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "主题：跟随系统" }));
    expect(screen.getByRole("button", { name: "主题：浅色" })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: "主题：浅色" }));
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "主题：深色" }));
    expect(screen.getByRole("button", { name: "主题：跟随系统" })).toBeInTheDocument();
  });

  it("主题选择会被保存", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "主题：跟随系统" }));
    fireEvent.click(screen.getByRole("button", { name: "主题：浅色" }));
    await waitFor(() => expect(bridge.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ theme: "dark" })));
  });
});

describe("启动时恢复会话", () => {
  it("恢复上次的文档与工作区", async () => {
    storedSettings({ theme: "system", recentFiles: [], lastDocumentPath: "/notes/a.md", workspaceRoot: "/notes" });
    renderApp();

    expect(await screen.findByRole("heading", { level: 1, name: "标题 A" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "b.md" })).toBeInTheDocument();
    expect(bridge.setTitle).toHaveBeenLastCalledWith("a.md - AriMark");
  });

  it("上次的文档已经不存在时回到欢迎页，并清掉记录", async () => {
    storedSettings({ theme: "light", recentFiles: [], lastDocumentPath: "/notes/gone.md", workspaceRoot: null });
    renderApp();
    await waitFor(() => expect(useSettingsStore.getState().loaded).toBe(true));

    expect(document.querySelector(".welcome")).not.toBeNull();
    expect(useSettingsStore.getState().lastDocumentPath).toBeNull();
    expect(useSettingsStore.getState().theme).toBe("light");
  });

  it("没有存储任何设置时使用默认值", async () => {
    renderApp();
    await waitFor(() => expect(useSettingsStore.getState().loaded).toBe(true));
    expect(document.querySelector(".welcome")).not.toBeNull();
  });

  it("通过系统打开时优先显示指定文件，同时恢复上次的工作区", async () => {
    storedSettings({ lastDocumentPath: "/notes/a.md", workspaceRoot: "/notes" });
    bridge.takeSystemOpenPath.mockResolvedValueOnce("/notes/b.md");
    renderApp();

    expect(await screen.findByRole("heading", { level: 1, name: "标题 B" })).toBeVisible();
    expect(screen.getByRole("button", { name: "a.md" })).toBeInTheDocument();
    expect(bridge.readDocument).not.toHaveBeenCalledWith("/notes/a.md");
  });

  it("运行中收到系统打开请求时，取消切换会保留未保存的编辑", async () => {
    storedSettings({ lastDocumentPath: "/notes/a.md" });
    const { container } = renderApp();
    await screen.findByRole("heading", { level: 1, name: "标题 A" });
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "还没保存的内容");

    bridge.takeSystemOpenPath.mockResolvedValueOnce("/notes/b.md");
    const [systemOpen] = bridge.onSystemOpen.mock.calls[0]!;
    await act(async () => systemOpen());
    const dialog = await screen.findByRole("dialog", { name: "是否保存修改？" });
    fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(editorOf(container).state.doc.toString()).toContain("还没保存的内容");
    expect(bridge.readDocument).not.toHaveBeenCalledWith("/notes/b.md");
  });
});

describe("侧栏宽度和大纲开关", () => {
  it.each([
    { name: "工作区文件", direction: 1, initial: 240 },
    { name: "大纲", direction: -1, initial: 232 },
  ])("拖动$name分界线，达到内置下限后停止，双击恢复默认宽度", async ({ name, direction, initial }) => {
    await openDemoDocument();
    const handle = screen.getByRole("separator", { name: "调整" + name + "宽度" });
    handle.setPointerCapture = vi.fn();
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 600 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 600 + direction * 50 });
    expect(handle).toHaveAttribute("aria-valuenow", String(initial + 50));
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 600 - direction * 200 });
    expect(handle).toHaveAttribute("aria-valuenow", "180");
    fireEvent.lostPointerCapture(handle, { pointerId: 2 });
    fireEvent.pointerMove(handle, { pointerId: 2, clientX: 600 });
    expect(handle).toHaveAttribute("aria-valuenow", "180");
    fireEvent.doubleClick(handle);
    expect(handle).toHaveAttribute("aria-valuenow", String(initial));
  });

  it("键盘调宽后重新打开大纲仍然生效", async () => {
    await openDemoDocument();
    const handle = screen.getByRole("separator", { name: "调整大纲宽度" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    const toggle = screen.getByRole("button", { name: "大纲" });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(screen.getByRole("navigation", { name: "大纲" })).toHaveStyle({ width: "242px" });
  });

  it("点击大纲按钮可以隐藏与显示大纲", async () => {
    await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "大纲" }));
    expect(screen.queryByRole("navigation", { name: "大纲" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "大纲" }));
    expect(screen.getByRole("navigation", { name: "大纲" })).toBeInTheDocument();
  });
});

describe("软件更新", () => {
  const NEW_VERSION: AvailableUpdate = {
    version: "0.3.0",
    notes: "## 更新内容\n\n- 修复了一些问题",
    date: null,
  };
  const AVAILABLE: UpdateCheckResult = {
    kind: "available",
    currentVersion: "0.2.0",
    update: NEW_VERSION,
  };
  const UPDATE_BUTTON = "查看可用更新（新版本 0.3.0）";

  afterEach(() => {
    vi.useRealTimers();
  });

  /** 启动后的后台检查要等一会儿才发生：用假时钟把它推进到位，再换回真实时钟 */
  async function passStartupDelay(): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STARTUP_CHECK_DELAY_MS);
    });
    vi.useRealTimers();
  }

  it("启动后在后台检查并下载更新，下载完成后显示提示条", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    bridge.downloadUpdate.mockImplementation(async (onProgress) => {
      onProgress({ downloaded: 50, total: 100 });
    });
    renderApp();

    await passStartupDelay();

    const message = await screen.findByText("新版本 0.3.0 已下载，安装后会自动重启。");
    expect(message.closest("[role='status']")).not.toBeNull();
    expect(bridge.downloadUpdate).toHaveBeenCalledTimes(1);
    const updateButton = screen.getByRole("button", { name: UPDATE_BUTTON });
    expect(updateButton.querySelector(".update-badge")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "稍后" }));

    expect(screen.queryByText("新版本 0.3.0 已下载，安装后会自动重启。")).toBeNull();
    expect(screen.getByRole("button", { name: UPDATE_BUTTON })).toBeInTheDocument();
  });

  it("关闭自动检查后，启动时不检查更新", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    storedSettings({ autoCheckUpdates: false });
    renderApp();

    await passStartupDelay();

    expect(bridge.checkForUpdate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "检查更新" })).toBeInTheDocument();
  });

  it("后台检查失败不打扰用户；手动检查时显示原因，可以重试", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    bridge.checkForUpdate.mockRejectedValue(new Error("无法连接更新服务器"));
    renderApp();

    await passStartupDelay();

    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const dialog = await screen.findByRole("dialog", { name: "软件更新" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("无法连接更新服务器");

    bridge.checkForUpdate.mockResolvedValue({ kind: "up-to-date", currentVersion: "0.2.0" });
    fireEvent.click(within(dialog).getByRole("button", { name: "重试" }));

    expect(await within(dialog).findByText("已是最新版本 0.2.0。")).toBeInTheDocument();
  });

  it("浏览器预览下说明无法自动更新，可以打开发布页面", async () => {
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const dialog = await screen.findByRole("dialog", { name: "软件更新" });
    expect(dialog).toHaveTextContent("当前在浏览器预览中运行，无法自动更新");
    expect(within(dialog).queryByRole("checkbox")).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "打开发布页面" }));
    expect(bridge.openExternal).toHaveBeenCalledWith(RELEASES_URL);
  });

  it("按 Escape 关闭更新对话框", async () => {
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const dialog = await screen.findByRole("dialog", { name: "软件更新" });

    fireEvent.keyDown(dialog, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("对话框里可以关闭启动时的自动检查，并写入设置", async () => {
    bridge.checkForUpdate.mockResolvedValue({ kind: "up-to-date", currentVersion: "0.2.0" });
    renderApp();
    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const dialog = await screen.findByRole("dialog", { name: "软件更新" });
    const checkbox = within(dialog).getByRole("checkbox", { name: "启动时自动检查并下载更新" });
    expect(checkbox).toBeChecked();

    fireEvent.click(checkbox);

    expect(checkbox).not.toBeChecked();
    await waitFor(() =>
      expect(bridge.saveSettings).toHaveBeenLastCalledWith(
        expect.objectContaining({ autoCheckUpdates: false }),
      ),
    );
  });

  it("在对话框里下载更新：显示进度，安装后重启应用", async () => {
    // 关掉启动时的后台检查，让这里只走手动流程
    storedSettings({ autoCheckUpdates: false });
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    const downloading = createDeferred<void>();
    bridge.downloadUpdate.mockImplementation((onProgress) => {
      onProgress({ downloaded: 100, total: 200 });
      return downloading.promise;
    });
    bridge.installUpdate.mockResolvedValue(undefined);
    bridge.relaunch.mockResolvedValue(undefined);
    renderApp();

    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    const dialog = await screen.findByRole("dialog", { name: "软件更新" });
    expect(dialog).toHaveTextContent("发现新版本 0.3.0（当前 0.2.0）");
    expect(within(dialog).getByRole("heading", { level: 2, name: "更新内容" })).toBeInTheDocument();

    fireEvent.click(await within(dialog).findByRole("button", { name: "下载更新" }));
    const progress = await within(dialog).findByRole("progressbar");
    expect(progress).toHaveAttribute("value", "50");
    expect(dialog).toHaveTextContent("正在下载更新… 50%");

    downloading.resolve();
    fireEvent.click(await within(dialog).findByRole("button", { name: "安装并重启" }));

    await waitFor(() => expect(bridge.installUpdate).toHaveBeenCalledTimes(1));
    expect(bridge.relaunch).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveTextContent("正在安装更新，应用即将重新启动…");
  });

  it("有未保存的修改时，安装更新前先询问", async () => {
    storedSettings({ autoCheckUpdates: false });
    const container = await openDemoDocument();
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    typeInEditor(container, "还没保存的内容");
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    bridge.downloadUpdate.mockResolvedValue(undefined);
    bridge.installUpdate.mockResolvedValue(undefined);
    bridge.relaunch.mockResolvedValue(undefined);

    const requestInstall = async (): Promise<HTMLElement> => {
      if (screen.queryByRole("dialog", { name: "软件更新" }) === null) {
        fireEvent.click(screen.getByRole("button", { name: /^检查更新$|^查看可用更新/ }));
      }
      const dialog = await screen.findByRole("dialog", { name: "软件更新" });
      const next = await within(dialog).findByRole("button", { name: /下载更新|安装并重启/ });
      if (next.textContent === "下载更新") {
        fireEvent.click(next);
      }
      fireEvent.click(await within(dialog).findByRole("button", { name: "安装并重启" }));
      return screen.findByRole("dialog", { name: "是否保存修改？" });
    };
    let savePrompt = await requestInstall();
    expect(screen.queryByRole("dialog", { name: "软件更新" })).toBeNull();
    fireEvent.click(within(savePrompt).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "是否保存修改？" })).toBeNull());
    expect(bridge.installUpdate).not.toHaveBeenCalled();
    expect(editorOf(container).state.doc.toString()).toContain("还没保存的内容");

    savePrompt = await requestInstall();
    fireEvent.click(within(savePrompt).getByRole("button", { name: "保存" }));

    await waitFor(() => expect(bridge.installUpdate).toHaveBeenCalledTimes(1));
    expect(bridge.writeDocument).toHaveBeenCalledTimes(1);
  });
});
