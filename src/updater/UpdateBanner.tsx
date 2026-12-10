import type { JSX } from "react";
import { selectBannerVisible, useUpdateStore } from "./useUpdateStore";

/** 新版本下载完成后的提示条：什么时候重启由用户决定。 */
export function UpdateBanner(): JSX.Element | null {
  const visible = useUpdateStore(selectBannerVisible);
  const version = useUpdateStore((state) => state.update?.version ?? "");

  if (!visible) {
    return null;
  }

  return (
    <div className="banner is-info" role="status">
      <span className="banner-message">
        新版本 {version} 已下载，安装后会自动重启。
      </span>
      <div className="banner-actions">
        <button
          type="button"
          className="banner-button is-primary"
          onClick={() => void useUpdateStore.getState().install()}
        >
          安装并重启
        </button>
        <button
          type="button"
          className="banner-button"
          onClick={useUpdateStore.getState().dismissBanner}
        >
          稍后
        </button>
      </div>
    </div>
  );
}
