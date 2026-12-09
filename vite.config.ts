import react from "@vitejs/plugin-react";
import process from "node:process";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],

  // 以下为 Tauri 开发所需的选项，仅在 `tauri dev` / `tauri build` 时有意义
  clearScreen: false,
  server: {
    // Tauri 要求固定端口，端口被占用时直接失败而不是换端口
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // Rust 侧的重新编译由 Tauri CLI 负责，不让 Vite 监听 src-tauri
      ignored: ["**/src-tauri/**"],
    },
  },
}));
