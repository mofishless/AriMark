import { describe, expect, it } from "vitest";
import {
  baseName,
  isMarkdownPath,
  isPathInside,
  isSamePath,
  isWindowsPath,
  joinPath,
  parentDir,
  pathKey,
  resolveRelativePath,
  splitUrl,
} from "./paths";

describe("isWindowsPath", () => {
  it("按路径自身写法识别 Windows 路径", () => {
    expect(isWindowsPath("C:\\notes\\a.md")).toBe(true);
    expect(isWindowsPath("d:/notes/a.md")).toBe(true);
    expect(isWindowsPath("\\\\server\\share\\a.md")).toBe(true);
    expect(isWindowsPath("\\\\?\\C:\\a.md")).toBe(true);
  });

  it("POSIX 路径与相对路径不是 Windows 路径", () => {
    expect(isWindowsPath("/Users/me/a.md")).toBe(false);
    expect(isWindowsPath("notes/a.md")).toBe(false);
    expect(isWindowsPath("a.md")).toBe(false);
  });
});

describe("pathKey", () => {
  it("统一分隔符并去掉结尾分隔符", () => {
    expect(pathKey("/Users/me/notes/")).toBe("/Users/me/notes");
    expect(pathKey("/")).toBe("/");
  });

  it("Windows 路径大小写不敏感", () => {
    expect(pathKey("C:\\Notes\\A.md")).toBe("c:/notes/a.md");
    expect(pathKey("c:/notes/A.MD")).toBe(pathKey("C:\\notes\\a.md"));
  });

  it("macOS 路径保持大小写", () => {
    expect(pathKey("/Users/me/Notes/A.md")).toBe("/Users/me/Notes/A.md");
  });
});

describe("isSamePath / isPathInside", () => {
  it("Windows 下忽略大小写与分隔符差异", () => {
    expect(isSamePath("C:\\Notes\\A.md", "c:/notes/a.md")).toBe(true);
  });

  it("判断是否位于目录之内，自身不算在内", () => {
    expect(isPathInside("C:\\notes\\a\\b.md", "c:/notes")).toBe(true);
    expect(isPathInside("C:\\notes\\b.md", "C:\\notes")).toBe(true);
    expect(isPathInside("C:\\notes", "C:\\notes")).toBe(false);
  });

  it("前缀相似但并非子路径时不误判", () => {
    expect(isPathInside("C:\\notes2\\x.md", "C:\\notes")).toBe(false);
    expect(isPathInside("/Users/me2/a.md", "/Users/me")).toBe(false);
  });
});

describe("baseName / parentDir", () => {
  it("提取文件名", () => {
    expect(baseName("C:\\notes\\a b.md")).toBe("a b.md");
    expect(baseName("/Users/me/笔记.md")).toBe("笔记.md");
  });

  it("提取父目录，盘符根与根目录的父目录是自身", () => {
    expect(parentDir("C:\\notes\\a.md")).toBe("C:\\notes");
    expect(parentDir("C:\\a.md")).toBe("C:\\");
    expect(parentDir("/Users/me/a.md")).toBe("/Users/me");
    expect(parentDir("/a.md")).toBe("/");
  });
});

describe("joinPath", () => {
  it("按输入路径的分隔符风格拼接", () => {
    expect(joinPath("C:\\notes", "a.md")).toBe("C:\\notes\\a.md");
    expect(joinPath("C:\\", "a.md")).toBe("C:\\a.md");
    expect(joinPath("C:/notes/", "sub/a.md")).toBe("C:\\notes\\sub\\a.md");
    expect(joinPath("/Users/me", "a b.md")).toBe("/Users/me/a b.md");
    expect(joinPath("\\\\srv\\share", "a.md")).toBe("\\\\srv\\share\\a.md");
  });
});

describe("resolveRelativePath", () => {
  it("解析 Windows 下相对文档目录的路径", () => {
    const base = "D:\\notes\\docs";
    expect(resolveRelativePath(base, "a.md")).toBe("D:\\notes\\docs\\a.md");
    expect(resolveRelativePath(base, "./sub/x.md")).toBe("D:\\notes\\docs\\sub\\x.md");
    expect(resolveRelativePath(base, "../img/pic%20a.png")).toBe("D:\\notes\\img\\pic a.png");
    expect(resolveRelativePath(base, "..\\img\\a.png")).toBe("D:\\notes\\img\\a.png");
  });

  it("越过分隔符编码的中文名保持可读", () => {
    expect(resolveRelativePath("D:\\notes", "%E5%9B%BE%E7%89%87/%E5%B0%81%E9%9D%A2.png")).toBe(
      "D:\\notes\\图片\\封面.png",
    );
  });

  it("向上越过根目录时停在根目录", () => {
    expect(resolveRelativePath("D:\\notes", "../../../x.md")).toBe("D:\\x.md");
    expect(resolveRelativePath("/notes", "../../x.md")).toBe("/x.md");
  });

  it("以斜杠开头的路径相对于当前盘符根", () => {
    expect(resolveRelativePath("D:\\notes", "/abs/x.md")).toBe("D:\\abs\\x.md");
  });

  it("带盘符的绝对路径原样采用", () => {
    expect(resolveRelativePath("D:\\notes", "E:\\other\\y.md")).toBe("E:\\other\\y.md");
    expect(resolveRelativePath("D:\\notes", "F:/other/y.md")).toBe("F:\\other\\y.md");
  });

  it("解析 POSIX 下的相对路径", () => {
    expect(resolveRelativePath("/Users/me/docs", "../img/a.png")).toBe("/Users/me/img/a.png");
    expect(resolveRelativePath("/Users/me/docs", "/abs/a.png")).toBe("/abs/a.png");
    expect(resolveRelativePath("/Users/me", "图片/封面.png")).toBe("/Users/me/图片/封面.png");
  });

  it("非法的百分号编码按字面处理", () => {
    expect(resolveRelativePath("/Users/me", "a%zz.png")).toBe("/Users/me/a%zz.png");
  });

  it("空路径解析为目录自身", () => {
    expect(resolveRelativePath("/Users/me/docs", "")).toBe("/Users/me/docs");
  });
});

describe("isMarkdownPath", () => {
  it("仅接受 md 与 markdown 扩展名，不区分大小写", () => {
    expect(isMarkdownPath("a.md")).toBe(true);
    expect(isMarkdownPath("/x/A.MD")).toBe(true);
    expect(isMarkdownPath("/x/a.markdown")).toBe(true);
    expect(isMarkdownPath("a.txt")).toBe(false);
    expect(isMarkdownPath("a.mdx")).toBe(false);
    expect(isMarkdownPath("a.md.bak")).toBe(false);
    expect(isMarkdownPath("README")).toBe(false);
  });
});

describe("splitUrl", () => {
  it("拆出锚点，且在百分号解码之前拆分", () => {
    expect(splitUrl("a.md#sec")).toEqual({ path: "a.md", hash: "sec" });
    expect(splitUrl("a.md")).toEqual({ path: "a.md", hash: "" });
    expect(splitUrl("#sec")).toEqual({ path: "", hash: "sec" });
    expect(splitUrl("a%23b.md#x")).toEqual({ path: "a%23b.md", hash: "x" });
  });
});
