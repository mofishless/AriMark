/// <reference lib="dom" />

import { expect, test, type Locator, type Page } from "@playwright/test";
// 仅加载浏览器桥接对 Window 的类型声明，不在测试进程中运行桥接代码。
import type {} from "../src/platform/browser/bridge";

const GUIDE_FILE = "写作指南.md";
const GUIDE_HEADING = "写作指南";
const GUIDE_PATH = `/示例/${GUIDE_FILE}`;
const LOCAL_HEADING = "我的未保存修改";
const LOCAL_MARKDOWN = `# ${LOCAL_HEADING}`;
const EXTERNAL_HEADING = "外部改写后的标题";
const EXTERNAL_MARKDOWN = `# ${EXTERNAL_HEADING}`;
const WIDE_HEADING = "宽表格与长代码行";
const WIDE_PATH = `/示例/宽内容.md`;
/** 表格最宽的一列远超任何窗口，用来确认内容不会把界面撑出窗口 */
const WIDE_MARKDOWN = [
  `# ${WIDE_HEADING}`,
  "",
  "```text",
  "x".repeat(6000),
  "```",
  "",
  "| 模块 | 需求 | 说明 |",
  "| --- | --- | --- |",
  ...Array.from(
    { length: 20 },
    (_, index) => `| 模块 ${index} | ${"需求".repeat(40)} | ${"说明".repeat(200)} |`,
  ),
].join("\n");

type ThemeLabel = "跟随系统" | "浅色" | "深色";

function button(scope: Page | Locator, name: string): Locator {
  return scope.getByRole("button", { name, exact: true });
}

function arimarkPage(page: Page) {
  const main = page.getByRole("main");
  const toolbar = page.getByRole("banner");
  const modes = toolbar.getByRole("group", { name: "模式", exact: true });
  const workspace = page.getByRole("complementary", { name: "工作区文件", exact: true });
  const viewer = main.getByRole("article");
  return {
    main,
    workspace,
    viewer,
    fileLabel: toolbar.getByTestId("file-label"),
    demo: button(main, "浏览内置的示例文档"),
    view: button(modes, "视图"),
    edit: button(modes, "编辑"),
    save: button(toolbar, "保存"),
    editor: main.getByRole("textbox"),
    conflict: main.getByRole("alert"),
    file: (name: string): Locator => button(workspace, name),
    heading: (name: string): Locator => viewer.getByRole("heading", { name, level: 1, exact: true }),
    theme: (name: ThemeLabel): Locator => button(toolbar, `主题：${name}`),
    checkUpdates: button(toolbar, "检查更新"),
  };
}

type AriMarkPage = ReturnType<typeof arimarkPage>;

async function openGuide({ demo, file, heading }: AriMarkPage): Promise<void> {
  await demo.click();
  await file(GUIDE_FILE).click();
  await expect(heading(GUIDE_HEADING)).toBeVisible();
}

async function reopenGuide({ file, heading }: AriMarkPage): Promise<void> {
  // 刷新页面会重建内存文件系统；切换文件再打开才能读回本次写入。
  await file("欢迎.md").click();
  await expect(heading("欢迎使用 AriMark")).toBeVisible();
  await file(GUIDE_FILE).click();
}

async function triggerConflict(page: Page, app: AriMarkPage): Promise<void> {
  const { edit, editor, save, conflict } = app;
  await openGuide(app);
  await edit.click();
  await editor.fill(LOCAL_MARKDOWN);
  await expect(save).toBeEnabled();

  await page.evaluate(async ({ path, text }) => {
    const hooks = window.__arimarkTest;
    if (hooks === undefined) {
      throw new Error("浏览器 mock 模式未提供 window.__arimarkTest");
    }
    await hooks.writeFile(path, text);
  }, { path: GUIDE_PATH, text: EXTERNAL_MARKDOWN });

  await expect(conflict).toContainText("文件已被其他程序修改，而你还有未保存的修改");
  await expect(editor).toHaveText(LOCAL_MARKDOWN);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("首次启动显示欢迎页，尚未打开文档", async ({ page }) => {
  const { main, demo, fileLabel, view, edit, save } = arimarkPage(page);
  await expect(main.getByRole("heading", { name: "AriMark", level: 1, exact: true })).toBeVisible();
  await expect(main.getByText("轻量的 Markdown 阅读器与编辑器", { exact: true })).toBeVisible();
  await expect(button(main, "打开文件")).toBeEnabled();
  await expect(button(main, "打开文件夹")).toBeEnabled();
  await expect(demo).toBeVisible();
  await expect(fileLabel).toHaveText("未打开文件");
  await expect(view).toBeDisabled();
  await expect(edit).toBeDisabled();
  await expect(save).toBeDisabled();
});

test("浏览内置示例，通过文件树打开嵌套文档", async ({ page }) => {
  const { demo, workspace, file, fileLabel, heading } = arimarkPage(page);
  const folder = button(workspace, "进阶");
  const nestedFile = file("快捷键.md");

  await demo.click();
  await expect(workspace.getByText("示例", { exact: true })).toBeVisible();
  await expect(file("欢迎.md")).toBeVisible();
  await expect(file(GUIDE_FILE)).toBeVisible();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await expect(nestedFile).toBeVisible();
  await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await expect(nestedFile).toBeHidden();
  await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");

  await nestedFile.click();
  await expect(nestedFile).toHaveAttribute("aria-current", "page");
  await expect(fileLabel).toHaveText("快捷键.md");
  await expect(heading("快捷键")).toBeVisible();
});

test("在视图与编辑模式之间往返切换", async ({ page }) => {
  const app = arimarkPage(page);
  const { view, edit, viewer, editor, heading } = app;
  await openGuide(app);
  await expect(view).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toBeHidden();

  await edit.click();
  await expect(edit).toHaveAttribute("aria-pressed", "true");
  await expect(editor).toBeEditable();
  await expect(editor).toContainText(`# ${GUIDE_HEADING}`);
  await expect(viewer).toBeHidden();

  await view.click();
  await expect(view).toHaveAttribute("aria-pressed", "true");
  await expect(heading(GUIDE_HEADING)).toBeVisible();
  await expect(editor).toBeHidden();
});

test("编辑保存后，重新打开文档能读回新内容", async ({ page }) => {
  const app = arimarkPage(page);
  const { edit, editor, save, view, heading, viewer } = app;
  const savedHeading = "保存后的标题";
  const savedParagraph = "重新打开文档后仍能读到这段正文。";

  await openGuide(app);
  await expect(save).toBeDisabled();
  await edit.click();
  await editor.fill(`# ${savedHeading}\n\n${savedParagraph}`);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(save).toBeDisabled();

  await view.click();
  await expect(heading(savedHeading)).toBeVisible();
  await reopenGuide(app);
  await expect(heading(savedHeading)).toBeVisible();
  await expect(viewer.getByText(savedParagraph, { exact: true })).toBeVisible();
});

test("外部改写冲突：重新加载采用外部版本", async ({ page }) => {
  const app = arimarkPage(page);
  const { conflict, editor, save, view, heading } = app;
  await triggerConflict(page, app);

  await button(conflict, "重新加载").click();
  await expect(conflict).toBeHidden();
  await expect(editor).toHaveText(EXTERNAL_MARKDOWN);
  await expect(save).toBeDisabled();
  await view.click();
  await expect(heading(EXTERNAL_HEADING)).toBeVisible();
});

test("外部改写冲突：保留我的修改后可显式保存并读回", async ({ page }) => {
  const app = arimarkPage(page);
  const { conflict, editor, save, view, heading } = app;
  await triggerConflict(page, app);

  await button(conflict, "保留我的修改").click();
  await expect(conflict).toBeHidden();
  await expect(editor).toHaveText(LOCAL_MARKDOWN);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(save).toBeDisabled();

  await view.click();
  await reopenGuide(app);
  await expect(heading(LOCAL_HEADING)).toBeVisible();
});

test("主题在跟随系统、浅色与深色之间循环切换", async ({ page }) => {
  const { theme } = arimarkPage(page);
  const root = page.locator("html");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(theme("跟随系统")).toBeVisible();
  await expect(root).toHaveAttribute("data-theme", "dark");

  await theme("跟随系统").click();
  await expect(theme("浅色")).toBeVisible();
  await expect(root).toHaveAttribute("data-theme", "light");

  await theme("浅色").click();
  await expect(theme("深色")).toBeVisible();
  await expect(root).toHaveAttribute("data-theme", "dark");

  await theme("深色").click();
  await expect(theme("跟随系统")).toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "light");
});

test("宽表格与长代码行不会把界面撑出窗口，正文随窗口变宽", async ({ page }) => {
  const { viewer, heading } = arimarkPage(page);
  await page.evaluate(async ({ path, text }) => {
    const hooks = window.__arimarkTest;
    if (hooks === undefined) {
      throw new Error("浏览器 mock 模式未提供 window.__arimarkTest");
    }
    await hooks.writeFile(path, text);
    await hooks.dropPaths([path]);
  }, { path: WIDE_PATH, text: WIDE_MARKDOWN });
  await expect(heading(WIDE_HEADING)).toBeVisible();

  const outline = page.getByRole("navigation", { name: "大纲", exact: true });
  const measure = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    const outlineBox = await outline.boundingBox();
    const viewerBox = await viewer.boundingBox();
    if (outlineBox === null || viewerBox === null) {
      throw new Error("大纲面板或正文不可见");
    }
    return {
      viewportWidth: await page.evaluate(() => window.innerWidth),
      pageWidth: await page.evaluate(() => document.documentElement.scrollWidth),
      outlineRight: outlineBox.x + outlineBox.width,
      viewerWidth: viewerBox.width,
    };
  };

  const compact = await measure(1280, 720);
  const large = await measure(1920, 1080);

  for (const { viewportWidth, pageWidth, outlineRight } of [compact, large]) {
    // 页面不比窗口宽，大纲面板完整留在窗口内
    expect(pageWidth).toBe(viewportWidth);
    expect(outlineRight).toBeLessThanOrEqual(viewportWidth);
  }
  // 窗口放宽多少，正文就跟着放宽多少
  expect(large.viewerWidth - compact.viewerWidth).toBe(large.viewportWidth - compact.viewportWidth);
});

test("检查更新：浏览器预览提供发布页面入口", async ({ page }) => {
  const { checkUpdates } = arimarkPage(page);
  const dialog = page.getByRole("dialog", { name: "软件更新" });

  await checkUpdates.click();
  await expect(dialog).toContainText("当前在浏览器预览中运行，无法自动更新");
  await expect(dialog.getByRole("button", { name: "打开发布页面" })).toBeVisible();

  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
