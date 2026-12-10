import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentStore } from "../document/useDocumentStore";
import type { AvailableUpdate, DownloadProgress, UpdateCheckResult } from "../platform/bridge";
import { setBridge } from "../platform/runtime";
import { useSettingsStore } from "../settings/useSettingsStore";
import { createBridgeStub, createDeferred, type BridgeStub } from "../test/bridgeStub";
import {
  percentOf,
  selectBannerVisible,
  selectUpdateButtonLabel,
  selectUpdatePending,
  useUpdateStore,
} from "./useUpdateStore";

const NEW_VERSION: AvailableUpdate = {
  version: "0.3.0",
  notes: "## 更新内容\n\n- 修复了一些问题",
  date: "2026-12-10T00:00:00Z",
};
const AVAILABLE: UpdateCheckResult = {
  kind: "available",
  currentVersion: "0.2.0",
  update: NEW_VERSION,
};
const UP_TO_DATE: UpdateCheckResult = { kind: "up-to-date", currentVersion: "0.2.0" };
const UNSUPPORTED: UpdateCheckResult = { kind: "unsupported" };

let bridge: BridgeStub;

/** 让流程走到「新版本已下载」 */
async function reachDownloaded(): Promise<void> {
  bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
  bridge.downloadUpdate.mockResolvedValue(undefined);
  const updates = useUpdateStore.getState();
  await updates.check();
  await updates.download();
}

beforeEach(() => {
  bridge = createBridgeStub({ "/notes/a.md": "# 标题\n" });
  setBridge(bridge);
  useUpdateStore.getState().reset();
  useDocumentStore.getState().reset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  useDocumentStore.getState().reset();
  useSettingsStore.getState().reset();
  useUpdateStore.getState().reset();
  bridge.dispose();
  setBridge(null);
  vi.restoreAllMocks();
});

describe("检查更新", () => {
  it("有新版本时记下版本信息", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);

    await useUpdateStore.getState().check();

    expect(useUpdateStore.getState()).toMatchObject({
      status: "available",
      update: NEW_VERSION,
      currentVersion: "0.2.0",
      error: null,
    });
  });

  it("已是最新版本", async () => {
    bridge.checkForUpdate.mockResolvedValue(UP_TO_DATE);

    await useUpdateStore.getState().check();

    expect(useUpdateStore.getState()).toMatchObject({
      status: "up-to-date",
      update: null,
      currentVersion: "0.2.0",
    });
  });

  it("当前环境不支持自动更新", async () => {
    bridge.checkForUpdate.mockResolvedValue(UNSUPPORTED);

    await useUpdateStore.getState().check();

    expect(useUpdateStore.getState()).toMatchObject({ status: "unsupported", update: null });
  });

  it("手动检查失败时给出原因", async () => {
    bridge.checkForUpdate.mockRejectedValue(new Error("无法连接更新服务器"));

    await useUpdateStore.getState().check();

    expect(useUpdateStore.getState()).toMatchObject({
      status: "failed",
      failedStep: "check",
      error: "无法连接更新服务器",
    });
  });

  it("后台检查失败时保持安静", async () => {
    bridge.checkForUpdate.mockRejectedValue(new Error("无法连接更新服务器"));

    await useUpdateStore.getState().check({ automatic: true });

    expect(useUpdateStore.getState()).toMatchObject({ status: "idle", error: null, update: null });
  });

  it("后台检查失败后，打开对话框会重新检查", async () => {
    bridge.checkForUpdate.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(UP_TO_DATE);
    await useUpdateStore.getState().check({ automatic: true });

    useUpdateStore.getState().openDialog();

    await vi.waitFor(() => expect(useUpdateStore.getState().status).toBe("up-to-date"));
    expect(useUpdateStore.getState().dialogOpen).toBe(true);
  });

  it("正在下载或已下载时不重新检查，避免丢掉下载好的安装包", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    const pending = createDeferred<void>();
    bridge.downloadUpdate.mockReturnValue(pending.promise);
    const updates = useUpdateStore.getState();
    await updates.check();
    const downloading = updates.download();

    await updates.check();
    expect(bridge.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("downloading");

    pending.resolve();
    await downloading;
    await updates.check();
    expect(bridge.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("downloaded");
  });
});

describe("下载更新", () => {
  it("汇报进度，下载完成后显示提示条", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    bridge.downloadUpdate.mockImplementationOnce(async (onProgress) => {
      onProgress({ downloaded: 0, total: 200 });
      onProgress({ downloaded: 120, total: 200 });
    });
    const updates = useUpdateStore.getState();
    await updates.check();
    await updates.download();

    expect(bridge.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState()).toMatchObject({ status: "downloaded", progress: null });
    expect(selectBannerVisible(useUpdateStore.getState())).toBe(true);
  });

  it("用户关掉提示条后不再显示，版本信息保留以便稍后安装", async () => {
    await reachDownloaded();
    useUpdateStore.getState().dismissBanner();

    expect(selectBannerVisible(useUpdateStore.getState())).toBe(false);
    expect(useUpdateStore.getState()).toMatchObject({ status: "downloaded", update: NEW_VERSION });
  });

  it("下载失败时不显示提示条", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    bridge.downloadUpdate.mockRejectedValueOnce(new Error("网络中断"));
    await useUpdateStore.getState().check();
    await useUpdateStore.getState().download();

    expect(useUpdateStore.getState().status).toBe("failed");
    expect(selectBannerVisible(useUpdateStore.getState())).toBe(false);
  });

  it("没有检查到新版本时不下载", async () => {
    bridge.checkForUpdate.mockResolvedValue(UP_TO_DATE);
    await useUpdateStore.getState().check();

    await useUpdateStore.getState().download();

    expect(bridge.downloadUpdate).not.toHaveBeenCalled();
  });

  it("下载失败后从下载这一步重试", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    bridge.downloadUpdate
      .mockRejectedValueOnce(new Error("网络中断"))
      .mockResolvedValueOnce(undefined);
    const updates = useUpdateStore.getState();
    await updates.check();
    await updates.download();
    expect(useUpdateStore.getState()).toMatchObject({
      status: "failed",
      failedStep: "download",
      error: "网络中断",
    });

    await updates.retry();

    expect(bridge.downloadUpdate).toHaveBeenCalledTimes(2);
    expect(bridge.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("downloaded");
  });
});

describe("安装更新", () => {
  it("文档没有未保存的修改时直接安装，然后重启应用", async () => {
    bridge.installUpdate.mockResolvedValue(undefined);
    bridge.relaunch.mockResolvedValue(undefined);
    await reachDownloaded();
    // 还在等待延迟写入的设置，退出前要立即写盘
    useSettingsStore.getState().setAutoCheckUpdates(false);
    expect(bridge.saveSettings).not.toHaveBeenCalled();

    await useUpdateStore.getState().install();

    expect(bridge.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ autoCheckUpdates: false }),
    );
    expect(bridge.installUpdate).toHaveBeenCalledTimes(1);
    expect(bridge.relaunch).toHaveBeenCalledTimes(1);
    expect(useUpdateStore.getState().status).toBe("installing");
  });

  it("有未保存的修改时先询问；取消则不安装", async () => {
    await reachDownloaded();
    const documents = useDocumentStore.getState();
    await documents.openPath("/notes/a.md");
    useDocumentStore.getState().edit("还没保存的内容");

    const installing = useUpdateStore.getState().install();
    await vi.waitFor(() => expect(useDocumentStore.getState().pendingDecision).not.toBeNull());
    useDocumentStore.getState().resolveDecision("cancel");
    await installing;

    expect(bridge.installUpdate).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().status).toBe("downloaded");
    expect(useDocumentStore.getState().session.draftText).toBe("还没保存的内容");
  });

  it("选择保存后先写盘再安装", async () => {
    await reachDownloaded();
    await useDocumentStore.getState().openPath("/notes/a.md");
    useDocumentStore.getState().edit("要保存的内容");

    const installing = useUpdateStore.getState().install();
    await vi.waitFor(() => expect(useDocumentStore.getState().pendingDecision).not.toBeNull());
    useDocumentStore.getState().resolveDecision("save");
    await installing;

    expect(bridge.writeDocument).toHaveBeenCalledTimes(1);
    expect(bridge.installUpdate).toHaveBeenCalledTimes(1);
  });

  it("还没下载时不安装", async () => {
    bridge.checkForUpdate.mockResolvedValue(AVAILABLE);
    await useUpdateStore.getState().check();

    await useUpdateStore.getState().install();

    expect(bridge.installUpdate).not.toHaveBeenCalled();
  });

  it("安装失败后从安装这一步重试，不重新下载", async () => {
    bridge.installUpdate
      .mockRejectedValueOnce(new Error("安装程序无法启动"))
      .mockResolvedValueOnce(undefined);
    bridge.relaunch.mockResolvedValue(undefined);
    await reachDownloaded();
    await useUpdateStore.getState().install();
    expect(useUpdateStore.getState()).toMatchObject({
      status: "failed",
      failedStep: "install",
      error: "安装程序无法启动",
    });

    await useUpdateStore.getState().retry();

    expect(bridge.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(bridge.installUpdate).toHaveBeenCalledTimes(2);
    expect(bridge.relaunch).toHaveBeenCalledTimes(1);
  });
});

describe("界面用到的派生值", () => {
  it("下载进度换算成百分比，总长度未知时返回 null", () => {
    const progress = (downloaded: number, total: number | null): DownloadProgress => ({
      downloaded,
      total,
    });
    expect(percentOf(progress(0, 200))).toBe(0);
    expect(percentOf(progress(99, 200))).toBe(49);
    expect(percentOf(progress(300, 200))).toBe(100);
    expect(percentOf(progress(120, null))).toBeNull();
  });

  it("工具栏按钮：有新版本时带上版本号并显示圆点", () => {
    expect(selectUpdateButtonLabel("idle", null)).toBe("检查更新");
    expect(selectUpdatePending("idle")).toBe(false);
    expect(selectUpdateButtonLabel("up-to-date", "0.3.0")).toBe("检查更新");
    expect(selectUpdateButtonLabel("available", "0.3.0")).toBe("查看可用更新（新版本 0.3.0）");
    expect(selectUpdateButtonLabel("downloaded", null)).toBe("查看可用更新");
    expect(selectUpdatePending("downloading")).toBe(true);
    expect(selectUpdatePending("downloaded")).toBe(true);
    expect(selectUpdatePending("failed")).toBe(false);
  });
});
