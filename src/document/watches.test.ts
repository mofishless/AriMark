import { describe, expect, it } from "vitest";
import { computeWatches } from "./watches";

describe("computeWatches", () => {
  it("只打开单个文件时监听其父目录（非递归）", () => {
    expect(computeWatches("/notes/sub/a.md", null)).toEqual([
      { path: "/notes/sub", recursive: false },
    ]);
  });

  it("只打开文件夹时递归监听根目录", () => {
    expect(computeWatches(null, "/notes")).toEqual([{ path: "/notes", recursive: true }]);
  });

  it("文档位于工作区内时不重复监听", () => {
    expect(computeWatches("/notes/sub/a.md", "/notes")).toEqual([
      { path: "/notes", recursive: true },
    ]);
  });

  it("文档位于工作区之外时两者都监听", () => {
    expect(computeWatches("/other/a.md", "/notes")).toEqual([
      { path: "/notes", recursive: true },
      { path: "/other", recursive: false },
    ]);
  });

  it("什么都没打开时不监听任何目录", () => {
    expect(computeWatches(null, null)).toEqual([]);
  });

  it("Windows 路径下忽略大小写判断是否位于工作区内", () => {
    expect(computeWatches("D:\\Notes\\sub\\a.md", "d:/notes")).toEqual([
      { path: "d:/notes", recursive: true },
    ]);
  });

  it("监听盘符根目录下的文件", () => {
    expect(computeWatches("D:\\a.md", null)).toEqual([{ path: "D:\\", recursive: false }]);
  });
});
