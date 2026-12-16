import { useState, type JSX } from "react";
import type { FileEntry } from "../platform/bridge";
import { FileIcon, FolderIcon, FolderOpenIcon } from "../shared/icons";
import { isSamePath } from "../shared/paths";

export interface FileTreeProps {
  tree: readonly FileEntry[];
  /** 当前打开的文档路径，用于高亮 */
  currentPath: string | null;
  onSelect(path: string): void;
}

interface FileTreeItemProps {
  entry: FileEntry;
  currentPath: string | null;
  depth: number;
  collapsed: ReadonlySet<string>;
  onToggle(path: string): void;
  onSelect(path: string): void;
}

/**
 * 工作区的文件树。目录默认全部展开（树已经剪过枝，通常不大），
 * 只记录用户手动折叠的目录，所以刷新后新出现的目录默认也是展开的。
 */
export function FileTree({ tree, currentPath, onSelect }: FileTreeProps): JSX.Element {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());

  const toggle = (path: string): void => {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  return (
    <ul className="tree">
      {tree.map((entry) => (
        <FileTreeItem
          key={entry.path}
          entry={entry}
          currentPath={currentPath}
          depth={0}
          collapsed={collapsed}
          onToggle={toggle}
          onSelect={onSelect}
        />
      ))}
    </ul>
  );
}

function FileTreeItem({
  entry,
  currentPath,
  depth,
  collapsed,
  onToggle,
  onSelect,
}: FileTreeItemProps): JSX.Element {
  const indent = { paddingLeft: `min(${8 + depth * 16}px, 35%)` };

  if (entry.kind === "file") {
    const isCurrent = currentPath !== null && isSamePath(currentPath, entry.path);
    return (
      <li>
        <button
          type="button"
          className={isCurrent ? "tree-item is-current" : "tree-item"}
          aria-current={isCurrent ? "page" : undefined}
          style={indent}
          title={entry.name}
          onClick={() => onSelect(entry.path)}
        >
          <FileIcon />
          <span className="tree-item-label">{entry.name}</span>
        </button>
      </li>
    );
  }

  const isCollapsed = collapsed.has(entry.path);
  const children = entry.children ?? [];
  return (
    <li>
      <button
        type="button"
        className="tree-item"
        style={indent}
        title={entry.name}
        aria-expanded={!isCollapsed}
        onClick={() => onToggle(entry.path)}
      >
        {isCollapsed ? <FolderIcon /> : <FolderOpenIcon />}
        <span className="tree-item-label">{entry.name}</span>
      </button>
      {!isCollapsed && children.length > 0 && (
        <ul className="tree-children">
          {children.map((child) => (
            <FileTreeItem
              key={child.path}
              entry={child}
              currentPath={currentPath}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
