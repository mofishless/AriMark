import { useEffect, useLayoutEffect, useRef } from "react";
import { useDocumentStore } from "../document/useDocumentStore";
import { isMacPlatform } from "../shared/platformInfo";
import { useUpdateStore } from "../updater/useUpdateStore";

export type ShortcutAction = "save" | "openFile" | "openFolder" | "toggleMode";

export interface ShortcutActions {
  save(): void;
  openFile(): void;
  openFolder(): void;
  toggleMode(): void;
}

type KeyEvent = Pick<
  KeyboardEvent,
  "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey"
>;

/** 是否按下了本平台用来组合快捷键的修饰键：macOS 是 Cmd，其余是 Ctrl。 */
export function isShortcutModifier(event: KeyEvent, mac: boolean = isMacPlatform()): boolean {
  return mac
    ? event.metaKey && !event.ctrlKey && !event.altKey
    : event.ctrlKey && !event.metaKey && !event.altKey;
}

/** 判断按键事件对应的快捷键动作；不是快捷键时返回 null。 */
export function matchShortcut(event: KeyEvent, mac: boolean = isMacPlatform()): ShortcutAction | null {
  if (!isShortcutModifier(event, mac)) {
    return null;
  }
  switch (event.key.toLowerCase()) {
    case "s":
      return "save";
    case "o":
      return event.shiftKey ? "openFolder" : "openFile";
    case "e":
      return event.shiftKey ? null : "toggleMode";
    default:
      return null;
  }
}

/**
 * 注册全局快捷键。
 * 监听挂在 window 的捕获阶段，先于编辑器自己的按键处理；
 * 命中后调用 preventDefault，这样 WebView 自带的浏览器快捷键也不会生效。
 */
export function useAppShortcuts(actions: ShortcutActions): void {
  const actionsRef = useRef(actions);

  useLayoutEffect(() => {
    actionsRef.current = actions;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // 对话框打开期间不响应快捷键，避免在用户决定之前触发保存或切换
      if (
        useDocumentStore.getState().pendingDecision !== null ||
        useUpdateStore.getState().dialogOpen
      ) {
        return;
      }
      const action = matchShortcut(event);
      if (action === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      actionsRef.current[action]();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
}
