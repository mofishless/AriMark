import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BridgeProvider } from "../platform/bridgeContext";
import { createBridgeStub, type BridgeStub } from "../test/bridgeStub";
import { MarkdownViewer } from "./MarkdownViewer";
import { findHeadingIndexAbove, findHeadingIndexAtLine, scrollHeadingIntoView } from "./outline";
import type { HeadingRef } from "./scanHeadings";

let bridge: BridgeStub;

beforeEach(() => {
  bridge = createBridgeStub();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  bridge.dispose();
});

function renderViewer(markdown: string) {
  const onOpenDocument = vi.fn();
  const view = render(
    <BridgeProvider bridge={bridge}>
      <MarkdownViewer
        markdown={markdown}
        documentPath="/notes/a.md"
        onOpenDocument={onOpenDocument}
      />
    </BridgeProvider>,
  );
  return { ...view, onOpenDocument };
}

describe("MarkdownViewer", () => {
  it("渲染 Markdown", () => {
    const { container } = renderViewer("# 一\n\n正文 **加粗**\n\n## 二");
    expect(container.querySelector("h1")).toHaveTextContent("一");
    expect(container.querySelector("p strong")).toHaveTextContent("加粗");
    expect(container.querySelector("h2")).toHaveTextContent("二");
  });

  it("标题带有与大纲一致的 id，可以作为滚动目标", () => {
    const { container } = renderViewer("# 一\n\n## 使用 `pnpm dev`");
    expect(container.querySelector("h1")).toHaveAttribute("id", "一");
    expect(container.querySelector("h2")).toHaveAttribute("id", "使用-pnpm-dev");
  });
});

describe("MarkdownViewer 的链接处理", () => {
  it("外部链接交给系统浏览器，并阻止页面内跳转", () => {
    const { getByText } = renderViewer("[x](https://example.com)");
    expect(fireEvent.click(getByText("x"))).toBe(false);
    expect(bridge.openExternal).toHaveBeenCalledWith("https://example.com");
  });

  it("指向其他 Markdown 文件的链接交给应用在内部打开", () => {
    const { getByText, onOpenDocument } = renderViewer("[x](sub/b.md#intro)");
    expect(fireEvent.click(getByText("x"))).toBe(false);
    expect(onOpenDocument).toHaveBeenCalledWith("/notes/sub/b.md", "intro");
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });

  it("页内锚点链接滚动到对应标题", () => {
    const { getByText, container } = renderViewer("[t](#二)\n\n## 二");
    fireEvent.click(getByText("t"));
    expect(container.querySelector("h2")?.scrollIntoView).toHaveBeenCalledWith({
      behavior: "smooth",
      block: "start",
    });
  });

  it("锚点匹配不区分大小写", () => {
    const { getByText, container } = renderViewer("[t](#intro)\n\n## Intro");
    fireEvent.click(getByText("t"));
    expect(container.querySelector("h2")?.scrollIntoView).toHaveBeenCalled();
  });

  it("原始 HTML 链接作为文本显示，不会成为应用链接", () => {
    const raw = '<a href="other.md">原始链接</a>';
    const { getByText, queryByRole, onOpenDocument } = renderViewer(raw);
    expect(queryByRole("link")).not.toBeInTheDocument();
    fireEvent.click(getByText(raw));
    expect(onOpenDocument).not.toHaveBeenCalled();
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });

  it("不可点击的地址点击后什么都不发生", () => {
    const { getByText, onOpenDocument } = renderViewer("[x](ftp://x.com/a)");
    expect(fireEvent.click(getByText("x"))).toBe(false);
    expect(onOpenDocument).not.toHaveBeenCalled();
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });

  it("点击正文不会触发任何动作", () => {
    const { getByText, onOpenDocument } = renderViewer("[x](https://e.com)\n\n正文");
    expect(fireEvent.click(getByText("正文"))).toBe(true);
    expect(onOpenDocument).not.toHaveBeenCalled();
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });

  it("中键点击链接同样被阻止", () => {
    const { getByText } = renderViewer("[x](https://example.com)");
    const event = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    expect(fireEvent(getByText("x"), event)).toBe(false);
    expect(bridge.openExternal).not.toHaveBeenCalled();
  });
});

describe("outline 位置计算", () => {
  const headings: HeadingRef[] = [
    { id: "a", text: "a", level: 1, line: 3 },
    { id: "b", text: "b", level: 2, line: 20 },
    { id: "c", text: "c", level: 2, line: 40 },
  ];

  it("findHeadingIndexAbove 找到滚动位置之上最近的标题", () => {
    const offsets = [100, 500, 900];
    expect(findHeadingIndexAbove(headings, offsets, 0)).toBe(-1);
    expect(findHeadingIndexAbove(headings, offsets, 120)).toBe(0);
    expect(findHeadingIndexAbove(headings, offsets, 900)).toBe(2);
    expect(findHeadingIndexAbove(headings, offsets, 5000)).toBe(2);
  });

  it("findHeadingIndexAbove 在位置信息缺失时不越界", () => {
    expect(findHeadingIndexAbove(headings.slice(0, 1), [10, 20, 30], 100)).toBe(0);
    expect(findHeadingIndexAbove([], [], 100)).toBe(-1);
  });

  it("findHeadingIndexAtLine 找到该行或其上方最近的标题", () => {
    expect(findHeadingIndexAtLine(headings, 1)).toBe(-1);
    expect(findHeadingIndexAtLine(headings, 3)).toBe(0);
    expect(findHeadingIndexAtLine(headings, 39)).toBe(1);
    expect(findHeadingIndexAtLine(headings, 999)).toBe(2);
  });

  it("scrollHeadingIntoView 在找不到标题时静默返回", () => {
    expect(() => scrollHeadingIntoView(null, "x")).not.toThrow();
  });
});
