import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { BridgeProvider } from "./platform/bridgeContext";
import { selectBridge } from "./platform/runtime";
import "./styles/tokens.css";
import "./styles/base.css";
import "./app/app.css";
import "./viewer/viewer.css";
import "./updater/updates.css";

async function bootstrap(): Promise<void> {
  const root = document.getElementById("root");
  if (root === null) {
    throw new Error("页面上缺少 #root 元素");
  }
  // 根据运行环境选择平台实现：桌面应用用 Tauri，普通浏览器用内存替身
  const bridge = await selectBridge();
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <BridgeProvider bridge={bridge}>
          <App />
        </BridgeProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
}

bootstrap().catch((error: unknown) => {
  console.error("[AriMark] 启动失败", error);
  const root = document.getElementById("root");
  if (root !== null) {
    const message = error instanceof Error ? error.message : String(error);
    root.textContent = `AriMark 启动失败：${message}`;
  }
});
