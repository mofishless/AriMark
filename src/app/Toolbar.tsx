import type { JSX, ReactNode } from "react";
import type { ViewMode } from "../document/useDocumentStore";
import type { ThemeMode } from "../settings/settingsSchema";
import { IconButton } from "../shared/IconButton";
import {
  EyeIcon,
  FileIcon,
  FolderOpenIcon,
  OutlineIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  SaveIcon,
  SunIcon,
  UpdateIcon,
} from "../shared/icons";
import { shortcutLabel } from "../shared/platformInfo";

export interface ToolbarProps {
  /** 当前文件名；没有打开文件时为空字符串 */
  fileName: string;
  hasUnsavedChanges: boolean;
  mode: ViewMode;
  /** 文档已打开且有未保存的修改 */
  canSave: boolean;
  saving: boolean;
  theme: ThemeMode;
  outlineVisible: boolean;
  /** 「检查更新」按钮的名称；有新版本时带上版本号 */
  updateLabel: string;
  /** 有新版本等待处理时，在按钮上显示圆点 */
  updateAvailable: boolean;
  onSelectMode(mode: ViewMode): void;
  onOpenFile(): void;
  onOpenFolder(): void;
  onSave(): void;
  onToggleOutline(): void;
  onCycleTheme(): void;
  onCheckUpdates(): void;
}

const THEME_META: Record<ThemeMode, { label: string; Icon: typeof SunIcon }> = {
  system: { label: "主题：跟随系统", Icon: MonitorIcon },
  light: { label: "主题：浅色", Icon: SunIcon },
  dark: { label: "主题：深色", Icon: MoonIcon },
};

const MODE_SHORTCUT = shortcutLabel(["E"]);

/** 顶部工具栏：打开、模式切换、保存、大纲、主题与检查更新。 */
export function Toolbar({
  fileName,
  hasUnsavedChanges,
  mode,
  canSave,
  saving,
  theme,
  outlineVisible,
  updateLabel,
  updateAvailable,
  onSelectMode,
  onOpenFile,
  onOpenFolder,
  onSave,
  onToggleOutline,
  onCycleTheme,
  onCheckUpdates,
}: ToolbarProps): JSX.Element {
  const { label: themeLabel, Icon: ThemeIcon } = THEME_META[theme];
  const nameClass = hasUnsavedChanges ? "file-label-name is-dirty" : "file-label-name";
  const noDocument = fileName === "";

  return (
    <header className="toolbar">
      <div className="toolbar-group">
        <IconButton label="打开文件" shortcut={shortcutLabel(["O"])} onClick={onOpenFile}>
          <FileIcon size={20} />
        </IconButton>
        <IconButton
          label="打开文件夹"
          shortcut={shortcutLabel(["Shift", "O"])}
          onClick={onOpenFolder}
        >
          <FolderOpenIcon size={20} />
        </IconButton>
      </div>

      <div className="file-label">
        <span className={nameClass} data-testid="file-label">
          {noDocument ? "未打开文件" : fileName}
        </span>
      </div>

      <div className="toolbar-spacer" />

      <div className="toolbar-group">
        <div className="segmented" role="group" aria-label="模式">
          <ModeButton
            label="视图"
            value="view"
            current={mode}
            disabled={noDocument}
            onSelect={onSelectMode}
          >
            <EyeIcon size={17} />
            视图
          </ModeButton>
          <ModeButton
            label="编辑"
            value="edit"
            current={mode}
            disabled={noDocument}
            onSelect={onSelectMode}
          >
            <PencilIcon size={17} />
            编辑
          </ModeButton>
        </div>

        <div className="toolbar-separator" />

        <IconButton
          label={saving ? "正在保存" : "保存"}
          shortcut={shortcutLabel(["S"])}
          disabled={!canSave || saving}
          onClick={onSave}
        >
          <SaveIcon size={20} />
        </IconButton>
        <IconButton label="大纲" active={outlineVisible} onClick={onToggleOutline}>
          <OutlineIcon size={20} />
        </IconButton>
        <IconButton label={themeLabel} onClick={onCycleTheme}>
          <ThemeIcon size={20} />
        </IconButton>
        <IconButton label={updateLabel} onClick={onCheckUpdates}>
          <UpdateIcon size={20} />
          {updateAvailable && <span className="update-badge" aria-hidden="true" />}
        </IconButton>
      </div>
    </header>
  );
}

interface ModeButtonProps {
  label: string;
  value: ViewMode;
  current: ViewMode;
  disabled: boolean;
  onSelect(mode: ViewMode): void;
  children: ReactNode;
}

function ModeButton({
  label,
  value,
  current,
  disabled,
  onSelect,
  children,
}: ModeButtonProps): JSX.Element {
  const selected = current === value;
  return (
    <button
      type="button"
      className={selected ? "segmented-button is-selected" : "segmented-button"}
      aria-pressed={selected}
      title={`${label}模式（${MODE_SHORTCUT} 切换）`}
      disabled={disabled}
      onClick={() => onSelect(value)}
    >
      {children}
    </button>
  );
}
