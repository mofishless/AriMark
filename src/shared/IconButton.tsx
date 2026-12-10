import type { JSX, ReactNode } from "react";

export interface IconButtonProps {
  label: string;
  /** 快捷键的文字说明，显示在悬停提示里 */
  shortcut?: string;
  disabled?: boolean;
  /** 开关类按钮：为 true 时显示为按下状态 */
  active?: boolean;
  onClick(): void;
  children: ReactNode;
}

export function IconButton({
  label,
  shortcut,
  disabled = false,
  active,
  onClick,
  children,
}: IconButtonProps): JSX.Element {
  const className = active === true ? "icon-button is-active" : "icon-button";
  const title = shortcut === undefined ? label : `${label}（${shortcut}）`;
  const pressed = active === undefined ? undefined : active;
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export interface TextButtonProps {
  children: ReactNode;
  variant?: "default" | "primary" | "danger";
  shortcut?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  type?: "button" | "submit";
  onClick(): void;
}

export function TextButton({
  children,
  variant = "default",
  shortcut,
  disabled = false,
  autoFocus,
  type = "button",
  onClick,
}: TextButtonProps): JSX.Element {
  const className =
    variant === "default" ? "text-button" : `text-button is-${variant === "primary" ? "primary" : "danger"}`;
  const title = shortcut === undefined ? undefined : `${typeof children === "string" ? children : ""}（${shortcut}）`;
  return (
    <button
      type={type}
      className={className}
      title={title}
      disabled={disabled}
      autoFocus={autoFocus}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
