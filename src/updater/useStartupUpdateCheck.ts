import { useEffect } from "react";
import { reportError } from "../shared/report";
import { useSettingsStore } from "../settings/useSettingsStore";
import { useUpdateStore } from "./useUpdateStore";

/** 启动后等界面稳定下来再检查，避免和文档加载争用网络 */
export const STARTUP_CHECK_DELAY_MS = 2000;

/**
 * 启动后在后台检查并下载更新（可在设置中关闭）。
 * 下载完成后由提示条通知用户，安装与重启始终需要用户确认。
 */
export function useStartupUpdateCheck(): void {
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const run = async (): Promise<void> => {
        const settings = useSettingsStore.getState();
        if (!settings.loaded) {
          await settings.hydrate();
        }
        if (cancelled || !useSettingsStore.getState().autoCheckUpdates) {
          return;
        }
        const updates = useUpdateStore.getState();
        await updates.check({ automatic: true });
        if (!cancelled) {
          await updates.download();
        }
      };
      void run().catch((error: unknown) => reportError("自动检查更新失败", error));
    }, STARTUP_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);
}
