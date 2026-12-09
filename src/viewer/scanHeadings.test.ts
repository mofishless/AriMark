import { describe, expect, it } from "vitest";
import { scanHeadings, uniqueId } from "./scanHeadings";

function scan(markdown: string) {
  return scanHeadings(markdown).map(({ id, text, level, line }) => ({ id, text, level, line }));
}

describe("scanHeadings", () => {
  it("收集顶层标题的层级、行号与 id", () => {
    expect(scan("# 标题一\n\n正文\n\n## 标题二\n### 标题三\n")).toEqual([
      { id: "标题一", text: "标题一", level: 1, line: 1 },
      { id: "标题二", text: "标题二", level: 2, line: 5 },
      { id: "标题三", text: "标题三", level: 3, line: 6 },
    ]);
  });

  it("允许最多三个空格的缩进，并去掉结尾的井号", () => {
    expect(scan("   ##  标题 ###\n")).toEqual([{ id: "标题", text: "标题", level: 2, line: 1 }]);
  });

  it("七个及以上的井号、或井号后没有空格，都不是标题", () => {
    expect(scan("####### 七级\n#没有空格")).toEqual([]);
  });

  it("重名标题的 id 依次加序号", () => {
    expect(scan("# 概述\n# 概述\n## 概述").map((heading) => heading.id)).toEqual([
      "概述",
      "概述-1",
      "概述-2",
    ]);
  });

  it("空标题使用占位 id", () => {
    expect(scan("#\n## ")).toEqual([
      { id: "heading", text: "(无标题)", level: 1, line: 1 },
      { id: "heading-1", text: "(无标题)", level: 2, line: 2 },
    ]);
  });

  it("跳过围栏代码块里形似标题的内容", () => {
    const markdown = "# 真标题\n\n```md\n# 代码里的\n```\n\n~~~\n## 也是代码\n~~~\n\n# 结尾";
    expect(scan(markdown).map((heading) => heading.line)).toEqual([1, 11]);
  });

  it("围栏必须用相同的字符闭合，更短的围栏不能闭合", () => {
    const markdown = "````\n# a\n```\n# b\n````\n# c\n~~~\n# d\n```\n# e\n~~~\n# f";
    expect(scan(markdown).map((heading) => heading.text)).toEqual(["c", "f"]);
  });

  it("以反引号开头的行内代码不是围栏", () => {
    expect(scan("```code```\n# 标题").map((heading) => heading.text)).toEqual(["标题"]);
  });

  it("标题里的行内标记被去掉，id 与渲染结果保持一致的生成规则", () => {
    expect(scan("## 使用 `pnpm dev`\n## **加粗**标题\n## [链接](https://x.com)\n![图](a.png)")).toEqual([
      { id: "使用-pnpm-dev", text: "使用 pnpm dev", level: 2, line: 1 },
      { id: "加粗标题", text: "加粗标题", level: 2, line: 2 },
      { id: "链接", text: "链接", level: 2, line: 3 },
    ]);
  });

  it("没有标题或内容为空时得到空列表", () => {
    expect(scan("只有正文\n")).toEqual([]);
    expect(scan("")).toEqual([]);
  });
});

describe("uniqueId", () => {
  it("记录使用次数并返回带序号的 id", () => {
    const used = new Map<string, number>();
    expect(uniqueId("a", used)).toBe("a");
    expect(uniqueId("a", used)).toBe("a-1");
    expect(uniqueId("a", used)).toBe("a-2");
    expect(uniqueId("b", used)).toBe("b");
    expect([...used.entries()]).toEqual([
      ["a", 3],
      ["b", 1],
    ]);
  });
});
