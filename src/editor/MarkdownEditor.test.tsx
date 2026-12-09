import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarkdownEditor, type MarkdownEditorHandle } from "./MarkdownEditor";

function setup(value = "# 标题\n正文") {
  const onChange = vi.fn();
  const onCursorLineChange = vi.fn();
  const view = render(
    <MarkdownEditor
      value={value}
      onChange={onChange}
      onCursorLineChange={onCursorLineChange}
    />,
  );
  return { ...view, onChange, onCursorLineChange };
}

function rerenderWith(
  view: ReturnType<typeof setup>,
  value: string,
) {
  view.rerender(
    <MarkdownEditor
      value={value}
      onChange={view.onChange}
      onCursorLineChange={view.onCursorLineChange}
    />,
  );
}

function editorOf(container: HTMLElement): EditorView {
  const found = EditorView.findFromDOM(container.querySelector(".cm-editor") as HTMLElement);
  if (found === null) {
    throw new Error("编辑器没有挂载");
  }
  return found;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("MarkdownEditor", () => {
  it("挂载 CodeMirror 编辑器并显示内容", () => {
    const { container } = setup();
    expect(container.querySelector(".cm-content")).toHaveTextContent("标题");
    expect(container.querySelector(".cm-editor")).not.toBeNull();
  });

  it("输入内容后把整篇文本通知给上层", () => {
    const { container, onChange } = setup();
    act(() => {
      editorOf(container).dispatch({ changes: { from: 0, insert: "## 新标题\n" } });
    });
    expect(onChange).toHaveBeenLastCalledWith("## 新标题\n# 标题\n正文");
  });

  it("上层传入与编辑器一致的值时不改动编辑器内容与光标", () => {
    const view = setup("ab\ncd");
    const editor = editorOf(view.container);
    act(() => {
      editor.dispatch({ selection: { anchor: 4 }, scrollIntoView: false });
    });
    const changesSpy = vi.spyOn(editor, "dispatch");

    rerenderWith(view, "ab\ncd");

    expect(changesSpy).not.toHaveBeenCalled();
    expect(editor.state.selection.main.head).toBe(4);
  });

  it("上层替换整篇文本时同步到编辑器，且不会反过来通知上层", () => {
    const view = setup("旧内容");
    rerenderWith(view, "# 新内容\n第二行");

    expect(editorOf(view.container).state.doc.toString()).toBe("# 新内容\n第二行");
    expect(view.onChange).not.toHaveBeenCalled();
  });

  it("光标移动时通知所在的行号", () => {
    const { container, onCursorLineChange } = setup("a\nb\nc");
    act(() => {
      editorOf(container).dispatch({ selection: { anchor: 3 }, scrollIntoView: false });
    });
    expect(onCursorLineChange).toHaveBeenLastCalledWith(2);
  });

  it("通过 ref 滚动到指定的行时，光标也移到那一行", () => {
    const handleRef = createRef<MarkdownEditorHandle>();
    const callbacks = { onChange: vi.fn(), onCursorLineChange: vi.fn() };
    const { container } = render(
      <MarkdownEditor ref={handleRef} value={"a\nb\nc"} {...callbacks} />,
    );
    const editor = editorOf(container);

    act(() => {
      handleRef.current?.scrollToLine(3);
    });

    expect(editor.state.doc.lineAt(editor.state.selection.main.head).number).toBe(3);
    expect(callbacks.onCursorLineChange).toHaveBeenLastCalledWith(3);
    expect(callbacks.onChange).not.toHaveBeenCalled();
  });

  it("超出范围的行号被限制在文档的首尾之间", () => {
    const handleRef = createRef<MarkdownEditorHandle>();
    const { container } = render(
      <MarkdownEditor ref={handleRef} value={"a\nb"} onChange={vi.fn()} onCursorLineChange={vi.fn()} />,
    );
    act(() => {
      handleRef.current?.scrollToLine(99);
    });
    expect(editorOf(container).state.doc.lineAt(editorOf(container).state.selection.main.head).number).toBe(2);
  });

  it("卸载时销毁编辑器", () => {
    const { container, unmount } = setup();
    const editor = editorOf(container);
    unmount();
    expect(container.querySelector(".cm-editor")).toBeNull();
    expect(editor.dom.isConnected).toBe(false);
  });
});
