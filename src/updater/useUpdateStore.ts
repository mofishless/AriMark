import { create } from "zustand";
import { useDocumentStore } from "../document/useDocumentStore";
import type { AvailableUpdate, DownloadProgress } from "../platform/bridge";
import { getBridge } from "../platform/runtime";
import { toUserMessage } from "../shared/errors";
import { reportError } from "../shared/report";
import { useSettingsStore } from "../settings/useSettingsStore";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "unsupported"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "failed";

/** 更新流程中出错的步骤；「重试」从这里继续 */
export type FailedStep = "check" | "download" | "install";

export interface UpdateSnapshot {
  status: UpdateStatus;
  /** 最近一次检查到的新版本；没有则为 null */
  update: AvailableUpdate | null;
  /** 当前运行的版本号；取不到时为 null */
  currentVersion: string | null;
  progress: DownloadProgress | null;
  /** 最近一次失败的原因 */
  error: string | null;
  failedStep: FailedStep | null;
  dialogOpen: boolean;
  /** 用户关掉过「更新已就绪」的提示条 */
  bannerDismissed: boolean;
}

export interface UpdateState extends UpdateSnapshot {
  /** 检查更新。automatic 为 true 表示启动后的后台检查：失败时保持安静 */
  check(options?: { automatic?: boolean }): Promise<void>;
  /** 下载检查到的更新 */
  download(): Promise<void>;
  /** 安装已下载的更新；文档有未保存的修改时先询问 */
  install(): Promise<void>;
  /** 从出错的步骤继续 */
  retry(): Promise<void>;
  openDialog(): void;
  closeDialog(): void;
  dismissBanner(): void;
  /** 仅供测试 */
  reset(): void;
}

/**
 * 可以重新发起检查的状态。
 * 正在下载、已下载或正在安装时重新检查，会丢掉已经下载好的安装包。
 */
const CAN_CHECK: ReadonlySet<UpdateStatus> = new Set([
  "idle",
  "up-to-date",
  "unsupported",
  "available",
  "failed",
]);

export function initialUpdateState(): UpdateSnapshot {
  return {
    status: "idle",
    update: null,
    currentVersion: null,
    progress: null,
    error: null,
    failedStep: null,
    dialogOpen: false,
    bannerDismissed: false,
  };
}

/** 下载进度换算成 0–100 的整数；总长度未知时返回 null */
export function percentOf(progress: DownloadProgress): number | null {
  if (progress.total === null || progress.total <= 0) {
    return null;
  }
  return Math.min(100, Math.floor((progress.downloaded / progress.total) * 100));
}

/** 工具栏「检查更新」按钮的名称 */
export function selectUpdateButtonLabel(status: UpdateStatus, version: string | null): string {
  switch (status) {
    case "checking":
      return "正在检查更新";
    case "installing":
      return "正在安装更新";
    case "available":
    case "downloading":
    case "downloaded":
      return version === null ? "查看可用更新" : `查看可用更新（新版本 ${version}）`;
    default:
      return "检查更新";
  }
}

/** 有新版本等待用户处理时，工具栏按钮上显示圆点 */
export function selectUpdatePending(status: UpdateStatus): boolean {
  return status === "available" || status === "downloading" || status === "downloaded";
}

/** 「更新已就绪」的提示条是否应当显示 */
export function selectBannerVisible(state: UpdateSnapshot): boolean {
  return state.status === "downloaded" && !state.bannerDismissed;
}

export function createUpdateStore() {
  /** 安装请求只允许一个在途：等待用户处理未保存修改期间，按钮可能被再次点击 */
  let installing = false;

  return create<UpdateState>()((set, get) => {
    const fail = (step: FailedStep, fallback: string, error: unknown): void => {
      reportError(fallback, error);
      set({
        status: "failed",
        failedStep: step,
        error: toUserMessage(error, fallback),
        progress: null,
      });
    };

    const check = async (automatic: boolean): Promise<void> => {
      if (!CAN_CHECK.has(get().status)) {
        return;
      }
      set({ status: "checking", error: null, failedStep: null });
      try {
        const result = await getBridge().checkForUpdate();
        if (result.kind === "available") {
          set({
            status: "available",
            update: result.update,
            currentVersion: result.currentVersion,
            bannerDismissed: false,
          });
          return;
        }
        set({
          status: result.kind,
          update: null,
          currentVersion: "currentVersion" in result ? result.currentVersion : null,
        });
      } catch (error) {
        if (automatic && !get().dialogOpen) {
          // 后台检查失败多半是暂时没有网络：保持安静，留到下次启动或手动检查
          reportError("检查更新失败", error);
          set({ status: "idle" });
          return;
        }
        fail("check", "无法获取更新信息", error);
      }
    };

    const download = async (): Promise<void> => {
      const { status, failedStep, update } = get();
      const retryingDownload = status === "failed" && failedStep === "download";
      if (update === null || (status !== "available" && !retryingDownload)) {
        return;
      }
      set({
        status: "downloading",
        progress: { downloaded: 0, total: null },
        error: null,
        failedStep: null,
      });
      try {
        await getBridge().downloadUpdate((progress) => set({ progress }));
        set({ status: "downloaded", progress: null, bannerDismissed: false });
      } catch (error) {
        fail("download", "下载更新失败", error);
      }
    };

    const install = async (): Promise<void> => {
      const { status } = get();
      const retryingInstall = status === "failed" && get().failedStep === "install";
      if (installing || (status !== "downloaded" && !retryingInstall)) {
        return;
      }
      installing = true;
      try {
        // 安装程序会结束当前进程：有未保存的修改时先让用户决定，避免丢失
        if (!(await useDocumentStore.getState().confirmClose())) {
          return;
        }
        set({ status: "installing", error: null, failedStep: null, progress: null, dialogOpen: true });
        try {
          // 设置平时延迟写入，退出前把还没写盘的改动写下去
          await useSettingsStore.getState().flush();
          await getBridge().installUpdate();
          // Windows 上不会走到这里：安装程序会结束当前进程并重新启动应用
          await getBridge().relaunch();
        } catch (error) {
          fail("install", "安装更新失败", error);
        }
      } finally {
        installing = false;
      }
    };

    const retry = async (): Promise<void> => {
      const { status, failedStep } = get();
      if (status !== "failed" || failedStep === null) {
        return;
      }
      if (failedStep === "check") {
        await check(false);
      } else if (failedStep === "download") {
        await download();
      } else {
        await install();
      }
    };

    return {
      ...initialUpdateState(),

      check: (options) => check(options?.automatic ?? false),
      download,
      install,
      retry,

      openDialog: () => {
        set({ dialogOpen: true });
        const status = get().status;
        if (status === "idle" || status === "up-to-date") {
          void check(false);
        }
      },
      closeDialog: () => set({ dialogOpen: false }),
      dismissBanner: () => set({ bannerDismissed: true }),
      reset: () => set(initialUpdateState()),
    };
  });
}

export const useUpdateStore = createUpdateStore();
