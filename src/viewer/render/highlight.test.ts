import { describe, expect, it } from "vitest";
import { highlightCode } from "./highlight";

describe("highlightCode", () => {
  it("认识的语言返回带 hljs 类名的 HTML", () => {
    const html = highlightCode("const answer = 42;", "ts");
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("hljs-number");
  });

  it("语言别名不区分大小写并忽略两端空白", () => {
    expect(highlightCode("const a = 1;", "  TypeScript ")).toContain("hljs-keyword");
  });

  it.each(["", "   ", "nope"])("不认识的语言 %j 返回空字符串，交给 markdown-it 转义", (language) => {
    expect(highlightCode("<script>", language)).toBe("");
  });

  it("高亮结果中的代码内容被转义", () => {
    expect(highlightCode("const a = '<b>';", "js")).not.toContain("<b>");
  });
});
