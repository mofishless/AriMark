import { describe, expect, it } from "vitest";
import { toCommandError } from "../../shared/errors";
import { buildTree, isWatchedPath, MemoryFileSystem } from "./memoryFs";

function codeOf(action: () => unknown): string | null {
  try {
    action();
    return null;
  } catch (error) {
    return toCommandError(error)?.code ?? `非预期的错误：${String(error)}`;
  }
}

describe("MemoryFileSystem", () => {
  const fs = new MemoryFileSystem({
    "/notes/a.md": "# A",
    "/notes/sub/b.md": "# B",
    "/notes/readme.txt": "x",
  });

  it("读取文件并返回去掉结尾斜杠的规范路径", () => {
    const { path, file } = fs.read("/notes/a.md/");
    expect(path).toBe("/notes/a.md");
    expect(file.text).toBe("# A");
    expect(file.modifiedAt).toBeGreaterThan(0);
  });

  it("读取不存在的文件、目录或相对路径时给出对应错误码", () => {
    expect(codeOf(() => fs.read("/notes/missing.md"))).toBe("notFound");
    expect(codeOf(() => fs.read("/notes/sub"))).toBe("isDirectory");
    expect(codeOf(() => fs.read("a.md"))).toBe("invalidPath");
  });

  it("写入：新建 Markdown 文件、覆盖已有文件", () => {
    fs.write("/notes/new.md", "hello");
    fs.write("/notes/a.md", "changed");
    expect(fs.read("/notes/new.md").file.text).toBe("hello");
    expect(fs.read("/notes/a.md").file.text).toBe("changed");
  });

  it("拒绝写入非 Markdown 文件与目录", () => {
    expect(codeOf(() => fs.write("/notes/x.txt", "x"))).toBe("unsupportedType");
    expect(codeOf(() => fs.write("/notes/readme.txt", "x"))).toBe("unsupportedType");
    expect(codeOf(() => fs.write("/notes/sub", "x"))).toBe("isDirectory");
  });

  it("识别文件、目录与不存在的路径", () => {
    expect(fs.inspect("/notes/a.md")).toEqual({ kind: "file", isMarkdown: true });
    expect(fs.inspect("/notes/readme.txt")).toEqual({ kind: "file", isMarkdown: false });
    expect(fs.inspect("/notes/sub")).toEqual({ kind: "directory", isMarkdown: false });
    expect(fs.inspect("/nowhere")).toEqual({ kind: "missing", isMarkdown: false });
  });

  it("删除文件后变为不存在", () => {
    fs.delete("/notes/new.md");
    expect(fs.inspect("/notes/new.md").kind).toBe("missing");
  });

  it("列出文件夹下的嵌套文件树", () => {
    expect(fs.list("/notes")).toEqual([
      {
        name: "sub",
        path: "/notes/sub",
        kind: "directory",
        children: [{ name: "b.md", path: "/notes/sub/b.md", kind: "file" }],
      },
      { name: "a.md", path: "/notes/a.md", kind: "file" },
      { name: "readme.txt", path: "/notes/readme.txt", kind: "file" },
    ]);
    expect(codeOf(() => fs.list("/notes/a.md"))).toBe("notDirectory");
    expect(codeOf(() => fs.list("/nowhere"))).toBe("notFound");
  });
});

describe("buildTree", () => {
  it("目录在前，名称不区分大小写排序，并保持完整路径", () => {
    const tree = buildTree("/root", ["zeta.md", "Alpha/beta.md", "alpha.md", "Alpha/gamma/deep.md"]);
    expect(tree.map((entry) => entry.name)).toEqual(["Alpha", "alpha.md", "zeta.md"]);
    expect(tree[0]).toMatchObject({ path: "/root/Alpha", kind: "directory" });
    // 同一层内目录在前
    expect(tree[0]?.children?.map((entry) => entry.name)).toEqual(["gamma", "beta.md"]);
    expect(tree[0]?.children?.[0]?.children).toEqual([
      { name: "deep.md", path: "/root/Alpha/gamma/deep.md", kind: "file" },
    ]);
  });

  it("排序不依赖系统的区域设置", () => {
    const names = buildTree("/root", ["中文.md", "a.md", "B.md"]).map((entry) => entry.name);
    expect(names).toEqual(["a.md", "B.md", "中文.md"]);
  });

  it("没有文件时得到空列表", () => {
    expect(buildTree("/root", [])).toEqual([]);
  });
});

describe("isWatchedPath", () => {
  it("非递归监听只覆盖直接子条目", () => {
    const watches = [{ path: "/notes", recursive: false }];
    expect(isWatchedPath("/notes/a.md", watches)).toBe(true);
    expect(isWatchedPath("/notes/sub/b.md", watches)).toBe(false);
    expect(isWatchedPath("/other/a.md", watches)).toBe(false);
  });

  it("递归监听覆盖所有后代", () => {
    const watches = [{ path: "/notes", recursive: true }];
    expect(isWatchedPath("/notes/sub/deep/b.md", watches)).toBe(true);
    expect(isWatchedPath("/notes2/b.md", watches)).toBe(false);
  });

  it("没有监听任何目录时不触发", () => {
    expect(isWatchedPath("/notes/a.md", [])).toBe(false);
  });
});
