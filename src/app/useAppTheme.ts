import { useEffect, useLayoutEffect, useState } from "react";
import type { ThemeMode } from "../settings/settingsSchema";

export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** 把用户选择的主题模式与系统偏好组合成实际使用的主题。 */
export function resolveTheme(mode: ThemeMode, systemPrefersDark: boolean): ResolvedTheme {
  if (mode === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return mode;
}

/** 循环切换的顺序：跟随系统 → 浅色 → 深色。 */
export function nextTheme(mode: ThemeMode): ThemeMode {
  if (mode === "system") {
    return "light";
  }
  return mode === "light" ? "dark" : "system";
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/** 根据设置解析出实际主题，并写到 `<html data-theme>` 上；系统主题变化时自动跟随。 */
export function useAppTheme(mode: ThemeMode): ResolvedTheme {
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }
    const query = window.matchMedia(DARK_QUERY);
    const onChange = (event: MediaQueryListEvent): void => setSystemDark(event.matches);
    setSystemDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const theme = resolveTheme(mode, systemDark);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return theme;
}
