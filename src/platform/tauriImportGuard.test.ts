import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 守卫测试：`@tauri-apps/*` 只能出现在 `src/platform/tauri/` 之内，并且只能动态 import。
 * 一旦有人在别处静态引入，纯浏览器构建（开发预览、端到端测试）就会直接崩溃。
 */

const SRC_DIR = join(import.meta.dirname, "..");
const TAURI_ADAPTER_DIR = join(SRC_DIR, "platform", "tauri");

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(path);
    }
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const STATIC_VALUE_IMPORT =
  /^\s*import\s+(?!type\b)(?:[^"']*?from\s*)?["']@tauri-apps\//m;
const STATIC_VALUE_REEXPORT = /^\s*export\s+(?!type\b)[^"']*?from\s*["']@tauri-apps\//m;
const ANY_MODULE_REFERENCE = /["']@tauri-apps\//;

describe("Tauri 模块的引入方式", () => {
  const sourceFiles = listSourceFiles(SRC_DIR);

  it("能够找到源码文件", () => {
    expect(sourceFiles.length).toBeGreaterThan(5);
  });

  it.each(sourceFiles.map((path) => [path.replace(SRC_DIR, ""), path] as const))(
    "%s 不静态引入 Tauri 模块",
    (_label, path) => {
      const source = readFileSync(path, "utf8");
      expect(source).not.toMatch(STATIC_VALUE_IMPORT);
      expect(source).not.toMatch(STATIC_VALUE_REEXPORT);
    },
  );

  it("平台适配层之外完全不引用 Tauri 模块", () => {
    const offenders = sourceFiles
      .filter((path) => !path.startsWith(TAURI_ADAPTER_DIR))
      .filter((path) => ANY_MODULE_REFERENCE.test(readFileSync(path, "utf8")))
      .map((path) => path.replace(SRC_DIR, ""));
    expect(offenders).toEqual([]);
  });
});
