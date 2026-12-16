import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderMarkdown } from "./renderMarkdown";
import { previewDiagrams } from "./previewDiagrams";

const render = vi.hoisted(() => vi.fn());
vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), render } }));

function article(markdown: string): HTMLElement {
  const root = document.createElement("article");
  root.innerHTML = renderMarkdown(markdown, { documentPath: "/a.md", toAssetUrl: (path) => path });
  return root;
}

beforeEach(() => {
  render.mockReset().mockResolvedValue({ svg: "<svg></svg>" });
  vi.stubGlobal("Image", class {
    constructor() {
      const image = document.createElement("img");
      image.decode = async () => {};
      return image;
    }
  });
});

afterEach(() => vi.unstubAllGlobals());

it("渲染 Mermaid 和未标注语言的流程图，不改动其他代码块", async () => {
  const source = 'flowchart TD\nA["入口"] -->|确认| B["执行"]';
  const root = article(["mermaid", "", "text"].map((lang) => "~~~" + lang + "\n" + source + "\n~~~").join("\n\n"));
  const cleanup = previewDiagrams(root, "light");
  await vi.waitFor(() => expect(root.querySelectorAll("figure img")).toHaveLength(2));
  expect(render).toHaveBeenCalledWith(expect.any(String), source + "\n");
  expect(root.querySelectorAll("pre[hidden]")).toHaveLength(2);
  expect(root.querySelector("svg")).toBeNull();
  cleanup();
  expect(root.querySelector("figure, pre[hidden]")).toBeNull();
});

it("无效语法回退到源码，不影响后续图表", async () => {
  render.mockRejectedValueOnce(new Error("invalid diagram"));
  const root = article("~~~mermaid\n错误\n~~~\n\n~~~mermaid\ngraph LR; A-->B\n~~~");
  previewDiagrams(root, "dark");
  await vi.waitFor(() => expect(root.querySelector("figure img")).not.toBeNull());
  expect(root.querySelector("pre:not([hidden])")).toHaveTextContent("错误");
});

it("切换文档后丢弃迟到的渲染结果", async () => {
  const root = article("~~~mermaid\ngraph TD; A-->B\n~~~");
  const cleanup = previewDiagrams(root, "light");
  cleanup();
  await vi.dynamicImportSettled();
  expect(root.querySelector("figure, pre[hidden]")).toBeNull();
});
