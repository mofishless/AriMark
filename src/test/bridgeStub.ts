import { vi, type Mock } from "vitest";
import type { PlatformBridge } from "../platform/bridge";
import { createBrowserBridge } from "../platform/browser/bridge";

/**
 * 测试用的平台替身：行为与浏览器实现一致（内存文件系统、保存后触发文件事件），
 * 同时每个 IO 方法都是 mock，可以控制调用次数、返回值与完成时机。
 */
export interface BridgeStub extends PlatformBridge {
  readDocument: Mock<PlatformBridge["readDocument"]>;
  writeDocument: Mock<PlatformBridge["writeDocument"]>;
  listWorkspace: Mock<PlatformBridge["listWorkspace"]>;
  inspectPath: Mock<PlatformBridge["inspectPath"]>;
  setWatches: Mock<PlatformBridge["setWatches"]>;
  onFileChange: Mock<PlatformBridge["onFileChange"]>;
  onOpenPaths: Mock<PlatformBridge["onOpenPaths"]>;
  onSystemOpen: Mock<PlatformBridge["onSystemOpen"]>;
  takeSystemOpenPath: Mock<PlatformBridge["takeSystemOpenPath"]>;
  pickDocument: Mock<PlatformBridge["pickDocument"]>;
  pickFolder: Mock<PlatformBridge["pickFolder"]>;
  openExternal: Mock<PlatformBridge["openExternal"]>;
  setTitle: Mock<PlatformBridge["setTitle"]>;
  onCloseRequested: Mock<PlatformBridge["onCloseRequested"]>;
  checkForUpdate: Mock<PlatformBridge["checkForUpdate"]>;
  downloadUpdate: Mock<PlatformBridge["downloadUpdate"]>;
  installUpdate: Mock<PlatformBridge["installUpdate"]>;
  relaunch: Mock<PlatformBridge["relaunch"]>;
  loadSettings: Mock<PlatformBridge["loadSettings"]>;
  saveSettings: Mock<PlatformBridge["saveSettings"]>;
  dispose(): void;
}

export function createBridgeStub(files: Record<string, string> = {}): BridgeStub {
  const base = createBrowserBridge({ files });
  return {
    ...base,
    readDocument: vi.fn(base.readDocument),
    writeDocument: vi.fn(base.writeDocument),
    listWorkspace: vi.fn(base.listWorkspace),
    inspectPath: vi.fn(base.inspectPath),
    setWatches: vi.fn(base.setWatches),
    onFileChange: vi.fn(base.onFileChange),
    onOpenPaths: vi.fn(base.onOpenPaths),
    onSystemOpen: vi.fn(base.onSystemOpen),
    takeSystemOpenPath: vi.fn(base.takeSystemOpenPath),
    pickDocument: vi.fn(base.pickDocument),
    pickFolder: vi.fn(base.pickFolder),
    // 不真正打开窗口，只记录调用
    openExternal: vi.fn<PlatformBridge["openExternal"]>().mockResolvedValue(undefined),
    setTitle: vi.fn(base.setTitle),
    onCloseRequested: vi.fn(base.onCloseRequested),
    checkForUpdate: vi.fn(base.checkForUpdate),
    downloadUpdate: vi.fn(base.downloadUpdate),
    installUpdate: vi.fn(base.installUpdate),
    relaunch: vi.fn(base.relaunch),
    loadSettings: vi.fn(base.loadSettings),
    saveSettings: vi.fn(base.saveSettings),
  };
}

/** 创建一个可以手动决定何时完成、以什么结果完成的 Promise。 */
export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: Deferred<T>["resolve"];
  let reject!: Deferred<T>["reject"];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
