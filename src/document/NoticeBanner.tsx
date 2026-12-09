import type { JSX } from "react";
import type { DocumentNotice } from "./documentSession";

export interface NoticeBannerProps {
  notice: DocumentNotice;
  onDismiss(): void;
  /** 读取失败时的「重试」 */
  onRetry?(): void;
}

const STYLES = {
  "load-failed": "warn",
  "save-failed": "danger",
  "read-failed": "warn",
  info: "info",
} as const;

/** 文档相关的提示条：打开失败、保存失败、读取失败或一般信息。 */
export function NoticeBanner({ notice, onDismiss, onRetry }: NoticeBannerProps): JSX.Element {
  const canRetry = onRetry !== undefined && notice.kind === "read-failed";
  return (
    <div className={`banner is-${STYLES[notice.kind]}`} role={notice.kind === "info" ? "status" : "alert"}>
      <span className="banner-message">{notice.message}</span>
      <div className="banner-actions">
        {canRetry && (
          <button type="button" className="banner-button" onClick={onRetry}>
            重试
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          style={{ width: 26, height: 26 }}
          aria-label="关闭提示"
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
    </div>
  );
}
