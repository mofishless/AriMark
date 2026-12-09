import { Component, type ErrorInfo, type ReactNode } from "react";
import { TextButton } from "../shared/IconButton";
import { reportError } from "../shared/report";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** 兜住渲染过程中的异常：宁可显示一个可以恢复的错误页，也不要留下一片空白。 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    reportError(`界面渲染出错（${info.componentStack ?? "未知组件"}）`, error);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }
    return (
      <div className="crash-screen" role="alert">
        <h1>界面出了点问题</h1>
        <p>{error.message}</p>
        <TextButton variant="primary" onClick={() => window.location.reload()}>
          重新加载
        </TextButton>
      </div>
    );
  }
}
