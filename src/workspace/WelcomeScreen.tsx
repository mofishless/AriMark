import type { JSX } from "react";
import type { RecentFile } from "../settings/settingsSchema";
import { TextButton } from "../shared/IconButton";
import { CloseIcon, FileIcon } from "../shared/icons";
import { parentDir } from "../shared/paths";

export interface WelcomeScreenProps {
  recentFiles: readonly RecentFile[];
  /** 浏览器预览模式下的示例入口 */
  demo?: { label: string; root: string } | null;
  onOpenFile(): void;
  onOpenFolder(): void;
  onOpenPath(path: string): void;
  onForgetPath(path: string): void;
}

/** 没有打开文档时显示的欢迎页：打开入口与最近文件。 */
export function WelcomeScreen({
  recentFiles,
  demo = null,
  onOpenFile,
  onOpenFolder,
  onOpenPath,
  onForgetPath,
}: WelcomeScreenProps): JSX.Element {
  return (
    <div className="pane-empty">
      <div className="welcome">
        <img className="welcome-logo" src="/logo.png" alt="" width={96} height={96} />
        <h1 className="welcome-title">AriMark</h1>
        <p className="welcome-subtitle">轻量的 Markdown 阅读器与编辑器</p>

        <div className="welcome-actions">
          <TextButton variant="primary" onClick={onOpenFile}>
            打开文件
          </TextButton>
          <TextButton onClick={onOpenFolder}>打开文件夹</TextButton>
        </div>

        {demo !== null && (
          <button type="button" className="recent-item-open" onClick={() => onOpenPath(demo.root)}>
            {demo.label}
          </button>
        )}

        {recentFiles.length > 0 && (
          <>
            <div className="welcome-section-title">最近打开</div>
            <ul className="recent-list">
              {recentFiles.map((file) => (
                <RecentItem
                  key={file.path}
                  file={file}
                  onOpen={onOpenPath}
                  onForget={onForgetPath}
                />
              ))}
            </ul>
          </>
        )}

        <p className="welcome-hint">也可以把文件或文件夹直接拖进窗口</p>
      </div>
    </div>
  );
}

interface RecentItemProps {
  file: RecentFile;
  onOpen(path: string): void;
  onForget(path: string): void;
}

function RecentItem({ file, onOpen, onForget }: RecentItemProps): JSX.Element {
  const directory = parentDir(file.path);
  return (
    <li className="recent-item">
      <button
        type="button"
        className="recent-item-open"
        title={file.path}
        onClick={() => onOpen(file.path)}
      >
        <FileIcon />
        <span className="recent-item-text">
          <span className="recent-item-name">{file.name}</span>
          <span className="recent-item-dir">{directory}</span>
        </span>
      </button>
      <button
        type="button"
        className="recent-item-remove"
        aria-label={`从最近列表中移除 ${file.name}`}
        onClick={() => onForget(file.path)}
      >
        <CloseIcon />
      </button>
    </li>
  );
}
