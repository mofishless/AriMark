/** 是否运行在 macOS 上：决定快捷键用 Cmd 还是 Ctrl。 */
export function isMacPlatform(userAgent: string = navigator.userAgent): boolean {
  return /Mac|iPhone|iPad|iPod/i.test(userAgent);
}

/** 快捷键的文字说明，例如 ["S"] → "Ctrl + S" 或 "Cmd + S"。 */
export function shortcutLabel(keys: readonly string[], mac: boolean = isMacPlatform()): string {
  return [mac ? "Cmd" : "Ctrl", ...keys].join(" + ");
}
