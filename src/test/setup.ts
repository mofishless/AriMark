import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// 测试中不启用 Vitest globals，因此 Testing Library 无法自动清理，需手动挂载。
afterEach(() => {
  cleanup();
});
