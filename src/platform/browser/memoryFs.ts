import type { CommandError } from "../../shared/errors";
import { isMarkdownPath, isPathInside, isSamePath } from "../../shared/paths";
import type { FileEntry, PathInfo, WatchRequest } from "../bridge";

/** 种子文件的「修改时间」统一使用这个时间；被写入后更新为当前时间。 */
const SEED_MODIFIED_AT = 1765272000000;

export interface StoredFile {
  text: string;
  modifiedAt: number;
}

function fail(code: string, message: string): never {
  const error: CommandError = { code, message };
  throw error;
}

/** 规范化内存文件系统中的路径：必须是绝对路径，去掉结尾的斜杠。 */
function normalize(path: string): string {
  if (typeof path !== "string" || !path.startsWith("/")) {
    fail("invalidPath", "路径无效：必须是绝对路径");
  }
  return path.replace(/\/+$/, "") || "/";
}

/**
 * 浏览器环境下的内存文件系统，错误码与 Rust 侧的 `AppError` 保持一致。
 * 它的用途是让界面开发、单元测试和端到端测试在没有桌面外壳时也能跑通完整流程。
 */
export class MemoryFileSystem {
  private readonly files = new Map<string, StoredFile>();

  constructor(seed: Record<string, string> = {}) {
    for (const [path, text] of Object.entries(seed)) {
      this.files.set(normalize(path), { text, modifiedAt: SEED_MODIFIED_AT });
    }
  }

  read(path: string): { path: string; file: StoredFile } {
    const target = normalize(path);
    const file = this.files.get(target);
    if (file) {
      return { path: target, file };
    }
    if (this.isDirectory(target)) {
      fail("isDirectory", "期望的是文件，实际是目录");
    }
    fail("notFound", `文件不存在：${path}`);
  }

  write(path: string, text: string, expectedRevision?: string | null): { path: string; file: StoredFile } {
    const target = this.resolveWritable(path);
    const revision = this.files.get(target)?.text ?? null;
    if (expectedRevision !== undefined && expectedRevision !== revision) {
      fail("documentChanged", "磁盘上的文件已变动，未覆盖该文件");
    }
    const file: StoredFile = { text, modifiedAt: Date.now() };
    this.files.set(target, file);
    return { path: target, file };
  }

  delete(path: string): void {
    this.files.delete(normalize(path));
  }

  inspect(path: string): PathInfo {
    const target = normalize(path);
    if (this.files.has(target)) {
      return { kind: "file", isMarkdown: isMarkdownPath(target) };
    }
    return { kind: this.isDirectory(target) ? "directory" : "missing", isMarkdown: false };
  }

  list(root: string): FileEntry[] {
    const target = this.requireDirectory(root);
    const prefix = `${target === "/" ? "" : target}/`;
    const relativePaths = [...this.files.keys()]
      .filter((path) => path.startsWith(prefix))
      .map((path) => path.slice(prefix.length));
    return buildTree(target, relativePaths);
  }

  /** 当前所有文件路径，按字典序排列。 */
  snapshot(): string[] {
    return [...this.files.keys()].sort();
  }

  private resolveWritable(path: string): string {
    const target = normalize(path);
    if (this.isDirectory(target)) {
      fail("isDirectory", "期望的是文件，实际是目录");
    }
    if (!isMarkdownPath(target)) {
      fail("unsupportedType", "仅支持 Markdown 文件（.md / .markdown）");
    }
    return target;
  }

  private requireDirectory(root: string): string {
    const target = normalize(root);
    if (this.files.has(target)) {
      fail("notDirectory", "期望的是文件夹，实际是文件");
    }
    if (!this.isDirectory(target)) {
      fail("notFound", `文件夹不存在：${root}`);
    }
    return target;
  }

  private isDirectory(path: string): boolean {
    const prefix = path === "/" ? "/" : `${path}/`;
    return [...this.files.keys()].some((file) => file.startsWith(prefix));
  }
}

/** 给定监听集合下，`path` 处的变化是否会触发事件。 */
export function isWatchedPath(path: string, watches: readonly WatchRequest[]): boolean {
  return watches.some((watch) => {
    if (!isPathInside(path, watch.path) && !isSamePath(path, watch.path)) {
      return false;
    }
    return watch.recursive || isSamePath(parentDirectory(path), watch.path);
  });
}

function parentDirectory(path: string): string {
  const index = path.lastIndexOf("/");
  return index <= 0 ? "/" : path.slice(0, index);
}

interface DirectoryDraft {
  kind: "directory";
  name: string;
  path: string;
  children: DraftNode[];
}

type DraftNode = DirectoryDraft | { kind: "file"; name: string; path: string };

/** 以 `root` 为根，把一组相对于根的文件路径整理成嵌套的文件树（目录在前，不区分大小写排序）。 */
export function buildTree(root: string, relativePaths: readonly string[]): FileEntry[] {
  const rootNode: DirectoryDraft = { kind: "directory", name: "", path: root, children: [] };
  for (const relative of relativePaths) {
    insertPath(rootNode, relative.split("/").filter(Boolean));
  }
  return sortNodes(rootNode.children).map(toEntry);
}

function insertPath(directory: DirectoryDraft, segments: readonly string[]): void {
  const [head = "", ...tail] = segments;
  if (head === "") {
    return;
  }
  const path = joinPosix(directory.path, head);
  if (tail.length === 0) {
    directory.children.push({ kind: "file", name: head, path });
    return;
  }
  const existing = directory.children.find(
    (child): child is DirectoryDraft => child.kind === "directory" && child.name === head,
  );
  const target: DirectoryDraft =
    existing ?? { kind: "directory", name: head, path, children: [] };
  if (!existing) {
    directory.children.push(target);
  }
  insertPath(target, tail);
}

function toEntry(node: DraftNode): FileEntry {
  if (node.kind === "file") {
    return { name: node.name, path: node.path, kind: "file" };
  }
  return {
    name: node.name,
    path: node.path,
    kind: "directory",
    children: sortNodes(node.children).map(toEntry),
  };
}

/** 目录在前，同类按名称不区分大小写排序。 */
function sortNodes(nodes: readonly DraftNode[]): DraftNode[] {
  return [...nodes].sort(compareNodes);
}

function compareNodes(left: DraftNode, right: DraftNode): number {
  if (left.kind !== right.kind) {
    return left.kind === "directory" ? -1 : 1;
  }
  return compareNames(left.name, right.name);
}

function compareNames(left: string, right: string): number {
  const byCase = compareCodePoints(left.toLowerCase(), right.toLowerCase());
  return byCase !== 0 ? byCase : compareCodePoints(left, right);
}

/** 按码点比较，结果在任何系统区域设置下都一致。 */
function compareCodePoints(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function joinPosix(dir: string, name: string): string {
  return dir === "/" ? `/${name}` : `${dir}/${name}`;
}
