import type { PlatformBridge } from "./bridge";
import { createBrowserBridge } from "./browser/bridge";
import { createTauriBridge, isTauriRuntime } from "./tauri/bridge";

let current: PlatformBridge | null = null;

/** 根据运行环境创建并注册对应的平台实现。 */
export async function selectBridge(): Promise<PlatformBridge> {
  const bridge = isTauriRuntime() ? await createTauriBridge() : createBrowserBridge();
  setBridge(bridge);
  return bridge;
}

/** 注册平台实现；应用启动时调用一次，测试中用于替换为替身。 */
export function setBridge(bridge: PlatformBridge | null): void {
  current = bridge;
}

export function getBridge(): PlatformBridge {
  if (!current) {
    throw new Error("平台适配层尚未初始化，请先调用 setBridge");
  }
  return current;
}
