import type { JSX } from "react";
import { ResizablePanel } from "../shared/ResizablePanel";
import type { FileEntry } from "../platform/bridge";
import { baseName } from "../shared/paths";
import { FileTree } from "../workspace/FileTree";

export interface WorkspaceSidebarProps {
  root: string;
  tree: readonly FileEntry[];
  error: string | null;
  /** 当前打开的文档路径，用于高亮 */
  currentPath: string | null;
  onSelect(path: string): void;
}

/** 左侧边栏：工作区里的 Markdown 文件树。 */
export function WorkspaceSidebar({
  root,
  tree,
  error,
  currentPath,
  onSelect,
}: WorkspaceSidebarProps): JSX.Element {
  return (
    <ResizablePanel panel="sidebar" label="工作区文件">
      <div className="sidebar-title">{baseName(root)}</div>
      <SidebarTree
        root={root}
        tree={tree}
        error={error}
        currentPath={currentPath}
        onSelect={onSelect}
      />
    </ResizablePanel>
  );
}

function SidebarTree({ root, tree, error, currentPath, onSelect }: WorkspaceSidebarProps): JSX.Element {
  if (error !== null) {
    return <p className="sidebar-message">{error}</p>;
  }
  if (tree.length === 0) {
    return <p className="sidebar-message">这个文件夹里没有 Markdown 文件</p>;
  }
  // 以工作区路径作为 key：切换工作区时文件树重新挂载，恢复默认的展开状态
  return <FileTree key={root} tree={tree} currentPath={currentPath} onSelect={onSelect} />;
}
