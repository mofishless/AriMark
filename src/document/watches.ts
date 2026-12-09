import type { WatchRequest } from "../platform/bridge";
import { isPathInside, parentDir } from "../shared/paths";

/**
 * 根据当前状态计算需要监听的目录。
 *
 * 文档监听的是它的**父目录**而不是文件本身：保存采用「写临时文件 + 重命名」，
 * 文件实体会被替换，针对文件本身的监听会失效。
 */
export function computeWatches(
  documentPath: string | null,
  workspaceRoot: string | null,
): WatchRequest[] {
  const watches: WatchRequest[] = [];
  if (workspaceRoot !== null) {
    watches.push({ path: workspaceRoot, recursive: true });
  }
  if (documentPath === null) {
    return watches;
  }
  const documentDir = parentDir(documentPath);
  const coveredByWorkspace =
    workspaceRoot !== null && isPathInside(documentPath, workspaceRoot);
  return coveredByWorkspace || documentDir === "" ? watches : [...watches, { path: documentDir, recursive: false }];
}
