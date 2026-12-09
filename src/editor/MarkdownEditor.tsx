import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type JSX,
  type Ref,
} from "react";
import { createEditorExtensions, type EditorCallbacks } from "./extensions";
import { scrollToLine as scrollEditorToLine } from "./navigation";

/** 父组件可以通过 ref 让编辑器滚动到指定的行。 */
export interface MarkdownEditorHandle {
  scrollToLine(line: number): void;
}

export interface MarkdownEditorProps {
  ref?: Ref<MarkdownEditorHandle>;
  value: string;
  onChange(text: string): void;
  /** 光标所在的行（从 1 开始）发生变化时调用 */
  onCursorLineChange(line: number): void;
}

const noop = (): void => undefined;

/** 编辑模式：带 Markdown 语法高亮的纯文本编辑器。 */
export function MarkdownEditor({
  ref,
  value,
  onChange,
  onCursorLineChange,
}: MarkdownEditorProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  /** 编辑器自己产生、并且已经通知给上层的文本；用于避免把同一个值再写回编辑器 */
  const emittedRef = useRef<string | null>(null);
  /** 正在把上层传入的文本写进编辑器：由此触发的变更通知不应该再回报给上层 */
  const applyingExternalRef = useRef(false);
  /** 回调通过 ref 传给编辑器，这样上层每次渲染传入新的函数时不需要重建编辑器 */
  const callbacksRef = useRef<EditorCallbacks>({ onChange: noop, onCursorLineChange: noop });
  const mountValueRef = useRef(value);

  // 以下两个 effect 必须排在创建编辑器的 effect 之前：后者在挂载时会用到这里的回调与句柄
  useLayoutEffect(() => {
    callbacksRef.current = {
      onChange: (text) => {
        emittedRef.current = text;
        if (!applyingExternalRef.current) {
          onChange(text);
        }
      },
      onCursorLineChange,
    };
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollToLine: (line: number) => {
        const view = viewRef.current;
        if (view !== null) {
          scrollEditorToLine(view, line);
        }
      },
    }),
    [],
  );

  useLayoutEffect(() => {
    const parent = containerRef.current;
    if (parent === null) {
      return undefined;
    }
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: mountValueRef.current,
        extensions: createEditorExtensions(callbacksRef),
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // 上层把整篇文本换掉了（例如外部修改后重新加载）：同步到编辑器。
  // 编辑器自己输入产生的那次属性变化在上方回调里已经记录下来，直接跳过。
  useEffect(() => {
    const view = viewRef.current;
    if (view === null || value === emittedRef.current) {
      return;
    }
    emittedRef.current = null;
    if (view.state.doc.toString() !== value) {
      applyingExternalRef.current = true;
      try {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
      } finally {
        applyingExternalRef.current = false;
      }
    }
  }, [value]);

  return <div ref={containerRef} className="editor-host" />;
}
