import type { JSX } from "react";
import type { ExternalChange } from "./documentSession";

export interface ConflictBannerProps {
  change: ExternalChange;
  /** 文件是只读的还是可以保存 */
  canSave: boolean;
  onReload(): void;
  onKeepMine(): void;
  onClose(): void;
}

/**
 * 磁盘上的文件与本地状态不一致时的提示条。
 * 有未保存修改且文件被外部改动时，由用户决定保留哪一边。
 */
export function ConflictBanner({
  change,
  canSave,
  onReload,
  onKeepMine,
  onClose,
}: ConflictBannerProps): JSX.Element {
  if (change === "deleted") {
    return (
      <div className="banner is-warn" role="alert" data-conflict="deleted">
        <span className="banner-message">
          文件已被移动或删除。继续保存会在原位置重新创建它。
        </span>
        <div className="banner-actions">
          <button type="button" className="banner-button" onClick={onClose}>
            关闭文件
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="banner is-warn" role="alert" data-conflict="modified">
      <span className="banner-message">
        文件已被其他程序修改，而你还有未保存的修改。重新加载会放弃你的修改；保留后再次保存会覆盖磁盘上的版本。
      </span>
      <div className="banner-actions">
        <button type="button" className="banner-button" onClick={onReload}>
          重新加载
        </button>
        {canSave && (
          <button type="button" className="banner-button is-primary" onClick={onKeepMine}>
            保留我的修改
          </button>
        )}
      </div>
    </div>
  );
}
