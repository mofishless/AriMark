import { describe, expect, it } from "vitest";
import { resolveUrl, toImageSource } from "./resolveUrl";

const DOC = "/notes/docs/a.md";
const asset = (path: string): string => `asset://${path}`;

describe("resolveUrl", () => {
  it("http、https、mailto、tel 交给系统处理", () => {
    expect(resolveUrl("https://example.com/a?b=1", DOC)).toEqual({
      kind: "external",
      url: "https://example.com/a?b=1",
    });
    expect(resolveUrl("mailto:me@example.com", DOC)).toEqual({
      kind: "external",
      url: "mailto:me@example.com",
    });
  });

  it("协议相对地址按 https 处理", () => {
    expect(resolveUrl("//cdn.example.com/x.png", DOC)).toEqual({
      kind: "external",
      url: "https://cdn.example.com/x.png",
    });
  });

  it.each(["javascript:alert(1)", "JavaScript:alert(1)", "file:///etc/passwd", "data:text/html,x", "vbscript:x"])(
    "不支持的协议 %s",
    (url) => {
      expect(resolveUrl(url, DOC)).toEqual({ kind: "unsupported" });
    },
  );

  it("只有锚点的地址指向本文标题", () => {
    expect(resolveUrl("#sec", DOC)).toEqual({ kind: "anchor", id: "sec" });
    expect(resolveUrl("#%E6%A0%87%E9%A2%98", DOC)).toEqual({ kind: "anchor", id: "标题" });
  });

  it("指向其他 Markdown 文件的相对链接，解析出绝对路径与锚点", () => {
    expect(resolveUrl("sub/b.md#intro", DOC)).toEqual({
      kind: "document",
      path: "/notes/docs/sub/b.md",
      hash: "intro",
    });
    expect(resolveUrl("../c.md", DOC)).toEqual({ kind: "document", path: "/notes/c.md", hash: "" });
  });

  it("指向非 Markdown 的本地文件视为资源（图片）", () => {
    expect(resolveUrl("images/pic%20a.png", DOC)).toEqual({
      kind: "asset",
      path: "/notes/docs/images/pic a.png",
    });
  });

  it("Windows 路径下按盘符规则解析", () => {
    expect(resolveUrl("img/x.png", "D:\\notes\\a.md")).toEqual({
      kind: "asset",
      path: "D:\\notes\\img\\x.png",
    });
  });

  it("URL 两端的空白被忽略", () => {
    expect(resolveUrl("  b.md  ", DOC)).toEqual({ kind: "document", path: "/notes/docs/b.md", hash: "" });
  });
});

describe("toImageSource", () => {
  it("本地图片转换为可加载的 URL", () => {
    expect(toImageSource({ kind: "asset", path: "/x/a.png" }, asset)).toBe("asset:///x/a.png");
  });

  it("https 图片原样加载，http 图片不加载", () => {
    expect(toImageSource({ kind: "external", url: "https://x.com/a.png" }, asset)).toBe(
      "https://x.com/a.png",
    );
    expect(toImageSource({ kind: "external", url: "http://x.com/a.png" }, asset)).toBeNull();
  });

  it("链接类的地址不能作为图片", () => {
    expect(toImageSource({ kind: "document", path: "/x/a.md", hash: "" }, asset)).toBeNull();
    expect(toImageSource({ kind: "anchor", id: "x" }, asset)).toBeNull();
    expect(toImageSource({ kind: "unsupported" }, asset)).toBeNull();
  });
});
