import { describe, expect, it } from "vitest";
import { slugifyHeading } from "./slugify";

describe("slugifyHeading", () => {
  it("转小写、空白变连字符，中文原样保留", () => {
    expect(slugifyHeading("  Hello World 标题 ")).toBe("hello-world-标题");
  });

  it("去掉标点与符号", () => {
    expect(slugifyHeading("Q&A: 怎么做？（上）")).toBe("qa-怎么做上");
  });

  it("保留连字符与下划线", () => {
    expect(slugifyHeading("snake_case-and-more")).toBe("snake_case-and-more");
  });

  it("连续的空白合并为一个连字符", () => {
    expect(slugifyHeading("a   b\tc")).toBe("a-b-c");
  });

  it("空标题或只剩符号时使用占位，保证 id 不为空", () => {
    expect(slugifyHeading("")).toBe("heading");
    expect(slugifyHeading("!!!")).toBe("heading");
  });
});
