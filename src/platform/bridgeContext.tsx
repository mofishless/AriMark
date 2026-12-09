import { createContext, useContext, type JSX, type ReactNode } from "react";
import type { PlatformBridge } from "./bridge";

/**
 * 把平台实现注入组件树。
 * 组件通过 context 取得桥接，而不是在渲染过程中读取模块级的全局变量：
 * 这样依赖是显式的，测试可以直接注入替身，清理阶段也不会出现「全局已被清空但组件还在渲染」的情况。
 */
const BridgeContext = createContext<PlatformBridge | null>(null);

export function BridgeProvider({
  bridge,
  children,
}: {
  bridge: PlatformBridge;
  children: ReactNode;
}): JSX.Element {
  return <BridgeContext.Provider value={bridge}>{children}</BridgeContext.Provider>;
}

/** 取得当前的平台实现；没有外层 BridgeProvider 时给出明确的错误。 */
export function useBridge(): PlatformBridge {
  const bridge = useContext(BridgeContext);
  if (bridge === null) {
    throw new Error("缺少 BridgeProvider：组件需要通过它取得平台实现");
  }
  return bridge;
}
